import { parse, NodeType, type Node } from "node-html-parser";
import z from "zod";

export const bulletsSchema = z.array(
	z.string().trim().min(1).refine((text) => !/[\r\n]/.test(text) && !/<\/?[a-z][^>]*>/i.test(text),
		"Use one plain-text bullet per field, without HTML or line breaks."),
).describe("Responsibilities and achievements. Each entry is one plain-text bullet point; no HTML or paragraphs.");

const blocks = new Set(["P", "DIV", "LI", "UL", "OL", "BR", "H1", "H2", "H3", "H4", "BLOCKQUOTE", "TR"]);
const omitted = new Set(["SCRIPT", "STYLE", "TEMPLATE", "IFRAME", "OBJECT"]);

export function experienceEntries(input: unknown): Record<string, unknown>[] {
	if (!input || typeof input !== "object") return [];
	const data = input as Record<string, unknown>;
	const sections: unknown[] = [];
	if (data.sections && typeof data.sections === "object" && "experience" in data.sections) sections.push(data.sections.experience);
	if (Array.isArray(data.customSections)) sections.push(...data.customSections.filter((value) => value?.type === "experience"));
	const entries: Record<string, unknown>[] = [];
	for (const section of sections) {
		if (!section || typeof section !== "object" || !("items" in section) || !Array.isArray(section.items)) continue;
		for (const item of section.items) {
			if (!item || typeof item !== "object") continue;
			entries.push(item);
			if (Array.isArray(item.roles)) for (const role of item.roles) if (role && typeof role === "object") entries.push(role);
		}
	}
	return entries;
}

/** Keep list items and paragraph/line boundaries without rewriting the author's wording. */
export function descriptionToBullets(description: string): string[] {
	const result: string[] = [];
	let text = "";
	const flush = () => {
		const value = text.replace(/\s+/g, " ").replace(/^\s*(?:[•●▪◦]|[-*]\s|\d+[.)]\s)\s*/, "").trim();
		if (value) result.push(value);
		text = "";
	};
	const visit = (node: Node) => {
		if (node.nodeType === NodeType.TEXT_NODE) {
			const lines = node.text.split(/\r?\n/);
			lines.forEach((line, index) => { if (index) flush(); text += line; });
			return;
		}
		const tag = "tagName" in node ? String(node.tagName) : "";
		if (omitted.has(tag)) return;
		if (blocks.has(tag)) flush();
		for (const child of node.childNodes) visit(child);
		if (blocks.has(tag)) flush();
	};
	visit(parse(description));
	flush();
	return result;
}

/** Upgrade a cloned document, including hidden entries, nested roles and custom experience sections. */
export function upgradeExperienceBullets(input: unknown): unknown {
	const data = structuredClone(input);
	for (const entry of experienceEntries(data)) {
		if ("description" in entry && typeof entry.description !== "string") {
			throw new Error("A legacy position has an invalid description. Its original data was left intact.");
		}
		if (typeof entry.description === "string") {
			const legacy = descriptionToBullets(entry.description);
			if (entry.bullets === undefined) entry.bullets = legacy;
			else if (Array.isArray(entry.bullets)) entry.bullets = [...entry.bullets, ...legacy];
			else continue; // Preserve invalid input for validation to reject.
			delete entry.description;
		}
	}
	return data;
}

/** Derived presentation only. Saved experience content always stays an array of plain text. */
export function bulletsToHtml(bullets: readonly string[]): string {
	const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
	return bullets.length ? `<ul>${bullets.map((text) => `<li>${escape(text)}</li>`).join("")}</ul>` : "";
}
