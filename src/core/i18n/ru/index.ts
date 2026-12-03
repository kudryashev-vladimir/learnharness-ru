/**
 * THE RUSSIAN DICTIONARY (localization fork, 2026-12-04).
 *
 * One flat map — English source string → Russian — assembled from
 * per-surface modules so each file stays reviewable. Order does not matter:
 * tests/i18n.test.ts rejects a key that appears in two modules, because two
 * translations for one English string is always a mistake.
 *
 * STYLE (the glossary reviewers should hold us to):
 * - Neutral address («вы»), plain and warm; no exclamation marks.
 * - Sentence case, Russian punctuation (—, «», …).
 * - Product nouns stay as they are: LearnHarness, model/provider names, tool
 *   names, thinking-level values, keys such as mod+, and anything backticked.
 * - Actions are verbs (Удалить, Копировать, Повторить); states are
 *   participles/adjectives (Сохранено, выполняется).
 * - Keep placeholders ({name}) byte-identical to the English source.
 */

import { ARTIFACTS } from "./artifacts.ts";
import { CHAT } from "./chat.ts";
import { COMMON } from "./common.ts";
import { DIALOGS } from "./dialogs.ts";
import { GRAPH } from "./graph.ts";
import { PLUGINS } from "./plugins.ts";
import { QUESTION } from "./question.ts";
import { SETTINGS } from "./settings.ts";
import { SIDEBAR } from "./sidebar.ts";

export const RU: Readonly<Record<string, string>> = Object.freeze({
	...COMMON,
	...SIDEBAR,
	...CHAT,
	...QUESTION,
	...GRAPH,
	...SETTINGS,
	...DIALOGS,
	...ARTIFACTS,
	...PLUGINS,
});
