/**
 * THE APP-LANGUAGE DIRECTIVE (localization fork, 2026-12-04): the ONE extra
 * instruction that makes the agents teach in the app language.
 *
 * Why a directive and not translated prompt files (owner-approved scope):
 * the teaching doctrine is tuned English prose. Re-translating 22 doctrine
 * fragments risks silent behavior drift and makes every doctrine edit twice
 * the work. The doctrine stays ONE source; this directive sets the language
 * the learner SEES. User prompt overrides still win — they compose after
 * the source fragment they replace, and a user is free to write their own.
 *
 * English needs no directive (the sources are English): the function returns
 * "" so composition is byte-identical to the pre-i18n prompts.
 */

import type { AppLanguage } from "../core/i18n.ts";

export function languageDirective(language: AppLanguage): string {
	if (language === "en") return "";
	return `# Язык обучения

Пиши все слова, обращённые к учащемуся, по-русски. Это касается объяснений,
вопросов, вариантов ответа, подсказок, планов, вердиктов, обратной связи и любого
текста, который учащийся должен прочитать.

Оставляй без перевода: код, LaTeX, пути к файлам, имена и аргументы инструментов,
названия моделей и провайдеров, а также цитируемый исходный материал (цитата,
которую ты разбираешь, — это свидетельство, а не твоя речь). При первом
употреблении английского термина давай русский эквивалент в скобках, например
«spacing effect (эффект интервалов)», и дальше придерживайся одного термина.

Учащийся может писать на другом языке. Продолжай отвечать по-русски, если он
явно не попросит другой язык.
`;
}
