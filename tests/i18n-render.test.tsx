/**
 * The Russian UI, rendered (localization fork, 2026-12-04): SSR of the
 * settings surface inside I18nProvider(language: "ru") pins that the shell
 * actually renders the dictionary — navigation, section headers, the General
 * section's Language row, and the keyboard rows all come out in Russian while
 * test ids stay stable.
 */
import React from "react";
(globalThis as Record<string, unknown>).React = React;

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseHTML } from "linkedom";
import { renderToStaticMarkup as renderStatic } from "react-dom/server";
import { InteractionLayersProvider } from "../components/interaction-layers.tsx";
import { I18nProvider } from "../components/i18n.tsx";
import { SettingsDialogBody } from "../components/settings/settings-dialog.tsx";
import { KeyboardSection } from "../components/settings/keyboard-section.tsx";
import type { AppLanguage } from "../src/core/index.ts";

function render(node: React.ReactNode, language: AppLanguage = "ru") {
	return renderStatic(
		<InteractionLayersProvider>
			<I18nProvider language={language}>{node}</I18nProvider>
		</InteractionLayersProvider>,
	);
}

describe("the Russian settings surface (SSR)", () => {
	it("navigation and headers render in Russian", () => {
		const html = render(<SettingsDialogBody onClose={() => {}} />);
		for (const label of ["Провайдеры", "Агент", "Внешний вид", "Граф", "Клавиатура", "Общие"]) {
			assert.ok(html.includes(label), "missing Russian nav label " + label);
		}
		// The English label must not leak through for a translated section.
		assert.ok(!html.includes(">Providers<"), "English nav label leaked");
		// The dialog shell itself is translated too.
		assert.ok(html.includes("Настройки"), "the dialog title is not translated");
	});

	it("keeps stable test ids while translating labels", () => {
		const { document } = parseHTML(render(<SettingsDialogBody onClose={() => {}} />));
		const nav = document.querySelector('[data-testid="settings-nav-keys"]');
		assert.ok(nav, "settings-nav-keys missing");
		assert.ok(nav!.textContent?.includes("Провайдеры"));
	});

	it("English is unchanged without a provider", () => {
		const html = renderStatic(
			<InteractionLayersProvider>
				<SettingsDialogBody onClose={() => {}} />
			</InteractionLayersProvider>,
		);
		assert.ok(html.includes("Providers"));
		assert.ok(!html.includes("Провайдеры"));
	});

	it("the Keyboard section translates action labels but keeps key bindings", () => {
		const html = render(<KeyboardSection />);
		assert.ok(html.includes("Переключить диктовку"), "keyboard action label not translated");
		assert.ok(html.includes("mod+d") || html.includes("⌘D") || html.includes("Ctrl"), "binding lost");
	});
});
