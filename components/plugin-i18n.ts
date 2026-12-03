"use client";
/**
 * Host-side translation for plugin-supplied labels (localization fork,
 * 2026-12-04). Plugins are separate bundles with no React-i18n dependency;
 * the host translates the strings they hand to host primitives (buttons,
 * settings rows, menu items, dialog titles, placed action names) through the
 * same English-keyed dictionary, falling back to the authored text.
 */
import { resolveAppLanguage, translate } from "@/src/core";

export function pluginLanguage() {
	return typeof document === "undefined" ? "en" : resolveAppLanguage(document.documentElement.lang);
}

export function pluginT(text: string, vars?: Record<string, string | number>): string {
	return translate(pluginLanguage(), text, vars);
}
