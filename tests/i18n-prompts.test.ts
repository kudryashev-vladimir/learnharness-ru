/**
 * The language directive (localization fork, 2026-12-04): a Russian app
 * composes ONE extra appendix that makes the agents teach in Russian, while
 * the English composition stays byte-identical to the pre-i18n prompts (the
 * doctrine sources are English and are NOT duplicated). Data-dir isolation
 * mirrors prompt-overrides.test.ts: the agent modules load config.ts, which
 * evaluates LH_DATA_DIR at module load.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";

const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "lh-i18n-prompts-"));
process.env.LH_DATA_DIR = TMP_DATA;

const { composeInstructions } = await import("../src/agent/teacher-agent.ts");
const { composeSideChatInstructions } = await import("../src/agent/side-chat.ts");
const { languageDirective } = await import("../src/agent/prompt-language.ts");

describe("the agent language directive", () => {
	it("is empty for English — the composed prompts are unchanged", () => {
		assert.equal(languageDirective("en"), "");
		for (const kind of ["prober", "teacher", "practice"] as const) {
			assert.equal(composeInstructions(kind, {}, "en"), composeInstructions(kind));
			assert.ok(!composeInstructions(kind, {}, "en").includes("Язык обучения"));
		}
	});

	it("appends a Russian instruction without touching the doctrine", () => {
		const english = composeInstructions("teacher");
		const russian = composeInstructions("teacher", {}, "ru");
		assert.ok(russian.includes("Язык обучения"), "the directive does not name the language");
		assert.ok(russian.endsWith(languageDirective("ru").trim()), "the directive is not the appendix");
		// The doctrine stayed English and intact: dropping the appendix yields
		// exactly the English composition.
		const withoutDirective = russian.slice(0, russian.length - languageDirective("ru").trim().length).replace(/\n\n---\n\n$/, "");
		assert.equal(withoutDirective, english);
	});

	it("keeps tool names, identifiers and math delimiters verbatim", () => {
		const russian = composeInstructions("prober", {}, "ru");
		for (const identifier of ["probe_done", "plan_init", "$...$"]) {
			if (!composeInstructions("prober").includes(identifier)) continue;
			assert.ok(russian.includes(identifier), "identifier lost: " + identifier);
		}
	});

	it("applies to side questions too", () => {
		assert.ok(!composeSideChatInstructions({}).includes("Язык обучения"));
		assert.ok(composeSideChatInstructions({}, "ru").includes("Язык обучения"));
	});
});
