/**
 * OLLAMA CLOUD (localization fork, 2026-12-04): a first-class connector for
 * ollama.com's hosted models.
 *
 * WHY THIS SHAPE: Ollama's cloud API is OpenAI-compatible — base
 * `https://ollama.com/v1`, bearer `OLLAMA_CLOUD_API_KEY`, `GET /v1/models`
 * lists the account's cloud models and `/v1/chat/completions` is the wire
 * pi-ai's openai-completions transport already speaks. So this module only
 * discovers models and registers them as a pi-ai Provider at runtime, the
 * same seam the custom endpoint uses. It is NOT a pi-ai built-in.
 *
 * CAPABILITIES: `/v1/models` returns ids only. The model metadata (vision,
 * reasoning, context/output limits, pricing) comes from models.dev's
 * `ollama-cloud` provider — the same catalog OpenCode reads — with a 24h
 * on-disk cache. Availability always wins: the account's `/v1/models` ids are
 * intersected with that metadata, and unknown ids fall back to conservative
 * defaults. A catalog fetch failure never empties the picker.
 *
 * STATE IS GLOBAL (Symbol.for key): Next route handlers can get separate
 * module instances, so a module-local cache would let one instance fetch the
 * catalog while another registers fallback-only models. Sharing the state on
 * globalThis is the established repo pattern for exactly this hazard.
 */

import fs from "node:fs";
import path from "node:path";
import {
	createProvider,
	type Api,
	type Model,
	type MutableModels,
	type Provider,
} from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { PATHS } from "../../config.ts";
import { OLLAMA_CLOUD_PROVIDER } from "../core/auth-keys.ts";
import { piModels } from "../agent/models.ts";

const MODELS_DEV_URL = "https://models.dev/api.json";
const META_TTL_MS = 24 * 60 * 60 * 1000;
const REFRESH_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
const META_FILE = path.join(/* turbopackIgnore: true */ PATHS.data, "ollama-cloud-meta.json");

/** Conservative fallbacks when models.dev has no row for an id. */
const FALLBACK_CONTEXT = 131_072;
const FALLBACK_MAX_TOKENS = 8_192;

type FetchLike = typeof fetch;

/** One model's metadata, normalized from models.dev. */
interface ModelMeta {
	name?: string;
	reasoning: boolean;
	image: boolean;
	context?: number;
	maxTokens?: number;
	cost?: { input: number; output: number; cacheRead: number; cacheWrite: number };
}

interface OllamaCloudState {
	models: readonly Model<Api>[];
	lastRefresh: number;
	lastKey?: string;
	inflight?: Promise<boolean>;
	/** models.dev catalog cache (memory; the disk copy is the second tier). */
	meta?: { at: number; models: Map<string, ModelMeta> };
}

const STATE_KEY = Symbol.for("lh.ollama-cloud");
const stateGlobal = globalThis as typeof globalThis & { [STATE_KEY]?: OllamaCloudState };

function state(): OllamaCloudState {
	return (stateGlobal[STATE_KEY] ??= { models: [], lastRefresh: 0 });
}

/** The live key: env-first, exactly what pi-ai reads at request time (the
 *  auth store reflects file keys into process.env at boot). */
export function ollamaCloudApiKey(): string | undefined {
	const value = process.env[OLLAMA_CLOUD_PROVIDER.envVar]?.trim();
	return value ? value : undefined;
}

function positiveInt(value: unknown): number | undefined {
	return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function metaFromRow(row: unknown): ModelMeta | undefined {
	if (!row || typeof row !== "object") return undefined;
	const r = row as Record<string, unknown>;
	const modalities = r.modalities as { input?: unknown } | undefined;
	const inputList = Array.isArray(modalities?.input) ? modalities.input : [];
	const limit = r.limit as { context?: unknown; output?: unknown } | undefined;
	const cost = r.cost as Record<string, unknown> | undefined;
	const hasCost = cost && typeof cost === "object";
	return {
		name: typeof r.name === "string" && r.name ? r.name : undefined,
		reasoning: r.reasoning === true,
		image: r.attachment === true || inputList.includes("image"),
		context: positiveInt(limit?.context),
		maxTokens: positiveInt(limit?.output),
		cost: hasCost
			? {
				input: typeof cost.input === "number" ? cost.input : 0,
				output: typeof cost.output === "number" ? cost.output : 0,
				cacheRead: typeof cost.cache_read === "number" ? cost.cache_read : 0,
				cacheWrite: typeof cost.cache_write === "number" ? cost.cache_write : 0,
			}
			: undefined,
	};
}

/** Parse the `ollama-cloud` section of models.dev's api.json. Tolerant of
 *  both the flat top-level shape and a `{ providers: { … } }` wrapper. */
export function parseModelsDevCatalog(payload: unknown): Map<string, ModelMeta> {
	const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
	const wrapped = root.providers && typeof root.providers === "object" ? (root.providers as Record<string, unknown>) : root;
	const provider = wrapped[OLLAMA_CLOUD_PROVIDER.id];
	const models = provider && typeof provider === "object" ? (provider as { models?: unknown }).models : undefined;
	const out = new Map<string, ModelMeta>();
	if (!models || typeof models !== "object") return out;
	for (const [id, row] of Object.entries(models as Record<string, unknown>)) {
		const meta = metaFromRow(row);
		if (meta) out.set(id, meta);
	}
	return out;
}

function readMetaCacheFile(): { at: number; models: Map<string, ModelMeta> } | undefined {
	try {
		const raw = JSON.parse(fs.readFileSync(META_FILE, "utf8")) as { at?: unknown; models?: unknown };
		if (typeof raw.at !== "number" || !raw.models || typeof raw.models !== "object") return undefined;
		const models = new Map<string, ModelMeta>();
		for (const [id, row] of Object.entries(raw.models as Record<string, unknown>)) {
			const meta = metaFromRow(row);
			if (meta) models.set(id, meta);
		}
		return { at: raw.at, models };
	} catch {
		return undefined;
	}
}

function writeMetaCacheFile(at: number, models: Map<string, ModelMeta>): void {
	try {
		fs.mkdirSync(path.dirname(META_FILE), { recursive: true });
		fs.writeFileSync(META_FILE, JSON.stringify({ at, models: Object.fromEntries(models) }));
	} catch {
		/* cache is best-effort; the next refresh retries */
	}
}

async function catalogMeta(fetchFn: FetchLike, force: boolean): Promise<Map<string, ModelMeta>> {
	const current = state();
	const now = Date.now();
	if (!force && current.meta && now - current.meta.at < META_TTL_MS) return current.meta.models;
	if (!force) {
		const disk = readMetaCacheFile();
		if (disk && now - disk.at < META_TTL_MS) {
			current.meta = disk;
			return disk.models;
		}
	}
	try {
		const response = await fetchFn(MODELS_DEV_URL, {
			headers: { Accept: "application/json" },
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
		if (!response.ok) throw new Error(`models.dev ${response.status}`);
		const models = parseModelsDevCatalog(await response.json());
		current.meta = { at: now, models };
		writeMetaCacheFile(now, models);
		return models;
	} catch {
		// Keep the last good metadata (memory, then disk), else fall back to
		// the conservative defaults — never invent capabilities.
		if (current.meta) return current.meta.models;
		const disk = readMetaCacheFile();
		if (disk) {
			current.meta = disk;
			return disk.models;
		}
		return new Map();
	}
}

/** OpenAI /v1/models payload → model ids. Junk rows are dropped. */
export function parseOllamaCloudModels(payload: unknown): string[] {
	if (!payload || typeof payload !== "object") return [];
	const data = (payload as { data?: unknown }).data;
	if (!Array.isArray(data)) return [];
	return data
		.map((row) => (row && typeof row === "object" && typeof (row as { id?: unknown }).id === "string" ? (row as { id: string }).id : ""))
		.map((id) => id.trim())
		.filter(Boolean);
}

/** Map discovered ids + models.dev metadata to pi-ai chat models. */
export function mapOllamaCloudModelIds(ids: readonly string[], meta: ReadonlyMap<string, ModelMeta> = new Map()): Model<Api>[] {
	const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
	return unique.map((id) => {
		const m = meta.get(id);
		const contextWindow = m?.context ?? FALLBACK_CONTEXT;
		const maxTokens = Math.min(m?.maxTokens ?? FALLBACK_MAX_TOKENS, contextWindow);
		return {
			id,
			name: m?.name ?? id,
			api: "openai-completions",
			provider: OLLAMA_CLOUD_PROVIDER.id,
			baseUrl: OLLAMA_CLOUD_PROVIDER.baseUrl,
			reasoning: m?.reasoning ?? false,
			input: m?.image ? ["text", "image"] : ["text"],
			cost: m?.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			contextWindow,
			maxTokens,
			type: "chat",
		};
	});
}

/** Build the runtime provider. `apiKey` is captured for this publication;
 *  a key change triggers a fresh sync. */
export function buildOllamaCloudProvider(models: readonly Model<Api>[], apiKey: string): Provider<Api> {
	return createProvider<Api>({
		id: OLLAMA_CLOUD_PROVIDER.id,
		name: OLLAMA_CLOUD_PROVIDER.label,
		baseUrl: OLLAMA_CLOUD_PROVIDER.baseUrl,
		auth: {
			apiKey: {
				name: `${OLLAMA_CLOUD_PROVIDER.label} API key`,
				resolve: async () => ({
					auth: { apiKey },
					source: OLLAMA_CLOUD_PROVIDER.envVar,
				}),
			},
		},
		models,
		api: openAICompletionsApi(),
	});
}

/** Re-register (or remove) the provider from the cached discovery. Called
 *  by the single provider source on every `piModels()` sync. */
export function syncOllamaCloudProvider(models: MutableModels): void {
	const key = ollamaCloudApiKey();
	const current = state();
	if (!key || current.models.length === 0) {
		models.deleteProvider(OLLAMA_CLOUD_PROVIDER.id);
		return;
	}
	models.setProvider(buildOllamaCloudProvider(current.models, key));
}

export function ollamaCloudAvailable(): boolean {
	return piModels().getProvider(OLLAMA_CLOUD_PROVIDER.id) !== undefined;
}

/**
 * Fetch the account's `/v1/models` (availability) plus models.dev metadata
 * (capabilities), then refresh the registered provider. TTL-cached and
 * in-flight deduped; a failure keeps the last successful list. Never throws.
 */
export async function refreshOllamaCloudModels(
	options: { force?: boolean; fetchFn?: FetchLike; register?: boolean } = {},
): Promise<boolean> {
	const key = ollamaCloudApiKey();
	const current = state();
	if (!key) {
		current.models = [];
		current.lastKey = undefined;
		current.lastRefresh = 0;
		if (options.register !== false) piModels();
		return false;
	}
	if (!options.force && current.inflight) return current.inflight;
	if (!options.force && key === current.lastKey && Date.now() - current.lastRefresh < REFRESH_TTL_MS) return true;

	const run = (async () => {
		const fetchFn = options.fetchFn ?? fetch;
		try {
			const response = await fetchFn(`${OLLAMA_CLOUD_PROVIDER.baseUrl}/models`, {
				headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
				signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			});
			if (!response.ok) return false;
			const ids = parseOllamaCloudModels(await response.json());
			const meta = await catalogMeta(fetchFn, Boolean(options.force));
			const fresh = mapOllamaCloudModelIds(ids, meta);
			const live = state();
			live.models = fresh;
			live.lastKey = key;
			live.lastRefresh = Date.now();
			if (options.register !== false) piModels();
			return true;
		} catch {
			return false;
		}
	})();
	current.inflight = run;
	try {
		return await run;
	} finally {
		state().inflight = undefined;
	}
}

/** Test seam: forget the discovery and catalog caches. */
export function resetOllamaCloudForTests(): void {
	const current = state();
	current.models = [];
	current.lastRefresh = 0;
	current.lastKey = undefined;
	current.inflight = undefined;
	current.meta = undefined;
}
