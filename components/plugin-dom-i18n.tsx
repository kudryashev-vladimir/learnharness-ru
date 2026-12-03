"use client";
/**
 * Plugin DOM translation (localization fork, 2026-12-04).
 *
 * Core plugins are plain-DOM bundles: their text nodes are created directly,
 * not through host primitives. This scoped translator walks a plugin-owned
 * subtree and replaces text/attribute values ONLY when they exactly match a
 * host dictionary key. User data (deck names, propositions, code) never
 * matches an English UI phrase and is left untouched; code/pre/textarea are
 * skipped entirely. A MutationObserver keeps dynamic plugin renders covered,
 * and the originals are kept so switching the app language back to English
 * restores the authored text.
 */
import { useEffect, useRef } from "react";
import { pluginLanguage, pluginT } from "./plugin-i18n";

const SKIP_TAGS = new Set(["CODE", "PRE", "TEXTAREA", "SCRIPT", "STYLE"]);
const ATTRS = ["placeholder", "title", "aria-label", "alt"];
const textOriginals = new WeakMap<Text, string>();
const attrOriginals = new WeakMap<Element, Map<string, string>>();

function translateText(node: Text): void {
	const value = node.nodeValue;
	if (!value) return;
	const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(value);
	if (!match) return;
	const [, lead, core, trail] = match;
	if (!core) return;
	if (pluginLanguage() === "en") {
		const original = textOriginals.get(node);
		if (original !== undefined) node.nodeValue = lead + original + trail;
		return;
	}
	const translated = pluginT(core);
	if (translated === core) return;
	if (!textOriginals.has(node)) textOriginals.set(node, core);
	node.nodeValue = lead + translated + trail;
}

function translateAttrs(element: Element): void {
	let stored = attrOriginals.get(element);
	for (const attr of ATTRS) {
		const value = element.getAttribute(attr);
		if (!value) continue;
		if (pluginLanguage() === "en") {
			const original = stored?.get(attr);
			if (original !== undefined) element.setAttribute(attr, original);
			continue;
		}
		const translated = pluginT(value);
		if (translated === value) continue;
		if (!stored) {
			stored = new Map();
			attrOriginals.set(element, stored);
		}
		if (!stored.has(attr)) stored.set(attr, value);
		element.setAttribute(attr, translated);
	}
}

function walk(root: Node): void {
	if (root.nodeType === Node.TEXT_NODE) {
		const parent = root.parentElement;
		if (parent && !SKIP_TAGS.has(parent.tagName)) translateText(root as Text);
		return;
	}
	if (!(root instanceof Element) || SKIP_TAGS.has(root.tagName)) return;
	translateAttrs(root);
	for (const child of root.childNodes) walk(child);
}

/** Observe one plugin-owned subtree. Returns the disconnect cleanup. */
export function observePluginDom(root: HTMLElement): () => void {
	walk(root);
	const observer = new MutationObserver((records) => {
		for (const record of records) {
			if (record.type === "characterData") {
				const parent = (record.target as Text).parentElement;
				if (parent && !SKIP_TAGS.has(parent.tagName)) translateText(record.target as Text);
			} else if (record.type === "attributes") {
				translateAttrs(record.target as Element);
			} else {
				for (const node of record.addedNodes) walk(node);
			}
		}
	});
	observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
	const rootEl = document.documentElement;
	const langObserver = new MutationObserver(() => walk(root));
	langObserver.observe(rootEl, { attributes: true, attributeFilter: ["lang"] });
	return () => {
		observer.disconnect();
		langObserver.disconnect();
	};
}

/** Wrapper for host-rendered plugin content (dialogs/surfaces). */
export function PluginDomScope({ children, className }: { children: React.ReactNode; className?: string }) {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!ref.current) return;
		return observePluginDom(ref.current);
	}, []);
	return <div ref={ref} className={className ?? "contents"}>{children}</div>;
}
