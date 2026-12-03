/**
 * Ollama Cloud connector (localization fork, 2026-12-04): the OpenAI-shaped
 * /v1/models availability list, the models.dev capability metadata, the
 * conservative fallbacks, and the runtime provider registration.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, beforeEach, describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-ollama-cloud-"));
process.env.LH_DATA_DIR = TMP_DATA;

const {
	buildOllamaCloudProvider,
	mapOllamaCloudModelIds,
	parseModelsDevCatalog,
	parseOllamaCloudModels,
	refreshOllamaCloudModels,
	resetOllamaCloudForTests,
	syncOllamaCloudProvider,
} = await import("../src/server/ollama-cloud.ts");
const { OLLAMA_CLOUD_PROVIDER } = await import("../src/core/auth-keys.ts");
type MutableModels = import("@earendil-works/pi-ai").MutableModels;

after(() => fs.rmSync(TMP_DATA, { recursive: true, force: true }));

const CATALOG = {
	"ollama-cloud": {
		models: {
			"gpt-oss:120b": {
				name: "GPT-OSS 120B",
				reasoning: true,
				attachment: false,
				modalities: { input: ["text"] },
				limit: { context: 131_072, output: 32_768 },
				cost: { input: 0, output: 0, cache_read: 0, cache_write: 0 },
			},
			"kimi-k2.6": {
				name: "Kimi K2.6",
				reasoning: true,
				attachment: true,
				modalities: { input: ["text", "image"] },
				limit: { context: 262_144, output: 262_144 },
				cost: { input: 0.95, output: 4, cache_read: 0.16 },
			},
		},
	},
};

function fakeModels() {
	const state = { set: [] as string[], deleted: [] as string[], provider: undefined as unknown };
	return {
		state,
		models: {
			setProvider(provider: { id: string }) {
				state.set.push(provider.id);
				state.provider = provider;
			},
			deleteProvider(id: string) {
				state.deleted.push(id);
			},
		} as unknown as MutableModels,
	};
}

describe("Ollama Cloud discovery", () => {
	beforeEach(() => {
		resetOllamaCloudForTests();
		delete process.env.OLLAMA_CLOUD_API_KEY;
	});

	it("parses the OpenAI /v1/models payload and drops junk rows", () => {
		assert.deepEqual(parseOllamaCloudModels({ data: [{ id: "a" }, { id: " b " }, {}, { id: 7 }, null] }), ["a", "b"]);
		assert.deepEqual(parseOllamaCloudModels(null), []);
		assert.deepEqual(parseOllamaCloudModels({ data: "nope" }), []);
	});

	it("reads models.dev capabilities: vision, reasoning, limits, cost", () => {
		const meta = parseModelsDevCatalog(CATALOG);
		const models = mapOllamaCloudModelIds(["kimi-k2.6", "gpt-oss:120b", "unknown:7b"], meta);
		assert.deepEqual(models.map((m) => m.id), ["gpt-oss:120b", "kimi-k2.6", "unknown:7b"]);
		const kimi = models.find((m) => m.id === "kimi-k2.6")!;
		assert.equal(kimi.name, "Kimi K2.6");
		assert.equal(kimi.reasoning, true);
		assert.deepEqual(kimi.input, ["text", "image"]);
		assert.equal(kimi.contextWindow, 262_144);
		assert.equal(kimi.maxTokens, 262_144);
		assert.equal(kimi.cost.input, 0.95);
		const gpt = models.find((m) => m.id === "gpt-oss:120b")!;
		assert.equal(gpt.reasoning, true);
		assert.deepEqual(gpt.input, ["text"]);
		assert.equal(gpt.contextWindow, 131_072);
		// Unknown ids never invent capabilities.
		const unknown = models.find((m) => m.id === "unknown:7b")!;
		assert.equal(unknown.reasoning, false);
		assert.deepEqual(unknown.input, ["text"]);
		assert.equal(unknown.contextWindow, 131_072);
		assert.equal(unknown.maxTokens, 8_192);
	});

	it("accepts the { providers } wrapper shape too", () => {
		const meta = parseModelsDevCatalog({ providers: CATALOG });
		assert.equal(meta.get("kimi-k2.6")?.image, true);
	});

	it("builds a provider on the documented base URL", () => {
		const models = mapOllamaCloudModelIds(["gpt-oss:120b"]);
		const provider = buildOllamaCloudProvider(models, "test-key-123456");
		assert.equal(provider.id, "ollama-cloud");
		assert.equal(provider.baseUrl, "https://ollama.com/v1");
		assert.equal(provider.getModels().length, 1);
	});

	it("refresh fetches availability + metadata; sync registers the provider", async () => {
		process.env.OLLAMA_CLOUD_API_KEY = "test-key-123456";
		const calls: string[] = [];
		const fetchFn = (async (input: RequestInfo | URL) => {
			const url = String(input);
			calls.push(url);
			if (url === `${OLLAMA_CLOUD_PROVIDER.baseUrl}/models`) {
				return Response.json({ data: [{ id: "kimi-k2.6" }, { id: "gpt-oss:120b" }] });
			}
			if (url === "https://models.dev/api.json") return Response.json(CATALOG);
			return new Response("not found", { status: 404 });
		}) as typeof fetch;

		assert.equal(await refreshOllamaCloudModels({ fetchFn, force: true, register: false }), true);
		assert.deepEqual(calls, [`${OLLAMA_CLOUD_PROVIDER.baseUrl}/models`, "https://models.dev/api.json"]);

		const { state, models } = fakeModels();
		syncOllamaCloudProvider(models);
		assert.deepEqual(state.set, ["ollama-cloud"]);
		const provider = state.provider as { getModels: () => Array<{ id: string; input: string[] }> };
		assert.deepEqual(provider.getModels().map((m) => m.id), ["gpt-oss:120b", "kimi-k2.6"]);
		assert.deepEqual(provider.getModels().find((m) => m.id === "kimi-k2.6")!.input, ["text", "image"]);

		delete process.env.OLLAMA_CLOUD_API_KEY;
		syncOllamaCloudProvider(models);
		assert.deepEqual(state.deleted, ["ollama-cloud"]);
	});

	it("a rejected key fails the refresh and keeps the picker empty", async () => {
		process.env.OLLAMA_CLOUD_API_KEY = "test-key-123456";
		const fetchFn = (async () => new Response("unauthorized", { status: 401 })) as typeof fetch;
		assert.equal(await refreshOllamaCloudModels({ fetchFn, force: true, register: false }), false);
		const { state, models } = fakeModels();
		syncOllamaCloudProvider(models);
		assert.deepEqual(state.set, []);
		assert.deepEqual(state.deleted, ["ollama-cloud"]);
	});

	it("a missing key clears the provider", async () => {
		assert.equal(await refreshOllamaCloudModels({ register: false }), false);
		const { state, models } = fakeModels();
		syncOllamaCloudProvider(models);
		assert.deepEqual(state.deleted, ["ollama-cloud"]);
	});
});
