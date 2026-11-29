import { parse, NodeType, type Node, type HTMLElement } from "node-html-parser";
import type { ResumeData, CustomSectionType } from "@reactive-resume/schema/resume/data";
import { getResumeSectionTitle } from "@reactive-resume/pdf/section-title";
import type { PageMapTarget } from "@reactive-resume/pdf/page-map";

export type TextRun = { text: string; bold?: boolean; italic?: boolean; link?: string };
export type TextBlock = { kind: "text"; tag: "H1" | "H2" | "H3" | "P"; runs: TextRun[]; target: PageMapTarget; keepNext?: boolean; gap?: number; newPage?: boolean };
export type ListBlock = { kind: "list"; ordered: boolean; items: Block[][]; target: PageMapTarget };
export type GroupBlock = { kind: "group"; layout: "contact" | "split" | "columns"; items: Block[][]; target: PageMapTarget; gap?: number; after?: number; keepNext?: boolean };
export type Block = TextBlock | ListBlock | GroupBlock;
type Owner = Record<string, unknown>;

export const safeLink = (value: unknown): string | undefined =>
  typeof value === "string" && /^(https?:\/\/|mailto:|tel:)/i.test(value.trim()) ? value.trim() : undefined;
const textValue = (value: unknown) => typeof value === "string" ? value.trim() : "";
const textBlock = (text: string, target: PageMapTarget, tag: TextBlock["tag"] = "P"): TextBlock =>
  ({ kind: "text", tag, runs: [{ text }], target });
const hasText = (block: Block): boolean => block.kind !== "text" ? block.items.some((item) => item.some(hasText)) : block.runs.some((run) => run.text.trim());

function richBlocks(html: string, target: PageMapTarget): Block[] {
  const root = parse(html);
  const allowed = new Set(["p", "div", "span", "strong", "b", "em", "i", "u", "a", "ul", "ol", "li", "br", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6"]);
  const inline = (node: Node, style: Omit<TextRun, "text"> = {}): TextRun[] => {
    if (node.nodeType === NodeType.TEXT_NODE) return [{ text: node.text.replace(/\s+/g, " "), ...style }];
    if (node.nodeType !== NodeType.ELEMENT_NODE) return [];
    const element = node as HTMLElement;
    const tag = element.rawTagName.toLowerCase();
    if (!allowed.has(tag)) throw new Error(`The resume contains unsupported rich content (${tag}). Edit that content to text before exporting.`);
    if (tag === "br") return [{ text: "\n", ...style }];
    const link = tag === "a" ? safeLink(element.getAttribute("href")) : style.link;
    const runs = element.childNodes.flatMap((child) => inline(child, { ...style, bold: style.bold || ["strong", "b"].includes(tag), italic: style.italic || ["em", "i"].includes(tag), link }));
    if (tag === "a" && link && !runs.map((run) => run.text).join("").includes(link)) runs.push({ text: ` (${link})`, ...style, link });
    return runs;
  };
  const visit = (nodes: Node[], path: number[] = []): Block[] => {
    const result: Block[] = [];
    let pending: TextRun[] = [];
    const flush = () => {
      if (pending.some((run) => run.text.trim())) result.push({ kind: "text", tag: "P", runs: pending, target });
      pending = [];
    };
    let elementIndex = 0;
    for (const node of nodes) {
      if (node.nodeType !== NodeType.ELEMENT_NODE) { pending.push(...inline(node)); continue; }
      const element = node as HTMLElement;
      const tag = element.rawTagName.toLowerCase();
      const childPath = [...path, elementIndex++];
      if (tag === "ul" || tag === "ol") {
        flush();
        const items = element.childNodes.filter((child) => child.nodeType === NodeType.ELEMENT_NODE).map((child, index) => visit((child as HTMLElement).childNodes, [...childPath, index]));
        result.push({ kind: "list", ordered: tag === "ol", items, target });
      } else if (["p", "div", "blockquote"].includes(tag) || /^h[1-6]$/.test(tag)) {
        flush();
        const nested = visit(element.childNodes, childPath);
        for (const block of nested) if (block.kind === "text" && block.target === target && target.kind === "field") block.target = { ...target, richPath: childPath };
        result.push(...nested);
      } else pending.push(...inline(node));
    }
    flush();
    return result.filter(hasText);
  };
  return visit(root.childNodes);
}

const headingFields: Record<CustomSectionType, string[]> = {
  experience: ["position", "company"], education: ["school"], projects: ["name"], profiles: ["network", "username"],
  skills: ["name"], languages: ["language"], interests: ["name"], awards: ["title"], certifications: ["title"],
  publications: ["title"], volunteer: ["organization"], references: ["name"], summary: [], "cover-letter": [],
};
const detailFields: Partial<Record<CustomSectionType, string[]>> = {
  experience: ["location", "period"], education: ["degree", "area", "grade", "location", "period"], projects: ["period"],
  skills: ["proficiency"], languages: ["fluency"], awards: ["awarder", "date"], certifications: ["issuer", "date"],
  publications: ["publisher", "date"], volunteer: ["location", "period"], references: ["position", "phone"],
};

function itemBlocks(type: CustomSectionType, item: Owner, sectionId: string, roleId?: string, classic = false, locale = "en-US"): Block[] {
  const itemId = String(item.id);
  const base = { sectionId, itemId, ...(roleId ? { roleId } : {}) };
  const field = (key: string): Extract<PageMapTarget, { kind: "field" }> => ({ kind: "field", ...base, field: key });
  const result: Block[] = [];
  const fieldText = (key: string) => classic && key === "period" && locale.startsWith("en") && !(item.dates as { raw?: string } | undefined)?.raw ? textValue(item[key]).replace(" – ", " to ") : textValue(item[key]);
  const paired = classic && ["experience", "education", "volunteer"].includes(type);
  if (paired) {
    const cell = (key: string, tag: TextBlock["tag"]) => fieldText(key) ? [textBlock(fieldText(key), field(key), tag)] : [];
    const items = [
      [...cell(type === "experience" ? "position" : type === "education" ? "school" : "organization", "H3"), ...cell(type === "experience" ? "company" : type === "education" ? "degree" : "", "P")],
      [...cell("location", "P"), ...cell("period", "P")],
    ];
    if (items.some((item) => item.length)) result.push({ kind: "group", layout: "split", items, target: { kind: "item", ...base }, gap: 7.65, after: 2.4, keepNext: true });
  } else {
    const heading = headingFields[type].map((key) => textValue(item[key])).filter(Boolean).join(" — ");
    if (heading) result.push({ ...textBlock(heading, { kind: "item", ...base }, "H3"), keepNext: true, gap: classic ? 8 : 6 });
  }
  for (const key of detailFields[type] ?? []) if (textValue(item[key]) && !(paired && ["location", "period", "degree"].includes(key))) {
    const block = textBlock(fieldText(key), field(key));
    if (key === "phone") block.runs[0].link = safeLink(`tel:${textValue(item[key])}`);
    result.push(block);
  }
  if (["skills", "languages"].includes(type) && !textValue(item[type === "skills" ? "proficiency" : "fluency"]) && Number(item.level) > 0)
    result.push(textBlock(`Level ${item.level} of 5`, field("level")));
  if (Array.isArray(item.keywords) && item.keywords.length) result.push(textBlock(item.keywords.join(", "), field("keywords")));
  const website = item.website as { url?: string; label?: string } | undefined;
  const link = safeLink(website?.url);
  if (link) result.push({ ...textBlock(website?.label && website.label !== link ? `${website.label} (${link})` : link, field("website")), runs: [{ text: website?.label && website.label !== link ? `${website.label} (${link})` : link, link }] });
  const richKey = type === "summary" ? "content" : "description";
  if (textValue(item[richKey])) result.push(...richBlocks(String(item[richKey]), field(richKey)));
  if (type === "experience") {
    if (Array.isArray(item.bullets) && item.bullets.length) result.push({ kind: "list", ordered: false, target: field("bullets"), items: item.bullets.map((bullet, index) => [textBlock(String(bullet), { ...field("description"), kind: "field", richPath: [0, index] })]) });
    if (!roleId && Array.isArray(item.roles)) for (const role of item.roles) {
      const child = itemBlocks("experience", { ...role, id: itemId, company: "", roles: [] }, sectionId, String(role.id), classic, locale);
      result.push(...child);
    }
  }
  if (result.length && result.at(-1)?.kind === "text") (result.at(-1) as TextBlock).keepNext = false;
  return result.filter(hasText);
}

/** Public resume content in its saved reading order; shared by creation, PDF, and its accessible mirror. */
export function resumeBlocks(data: ResumeData, classic = false): Block[] {
  const blocks: Block[] = [];
  const field = (key: string, itemId?: string): PageMapTarget => ({ kind: "field", sectionId: "basics", field: key, ...(itemId ? { itemId } : {}) });
  for (const key of ["name", "headline", "email", "phone", "location"] as const) if (data.basics[key].trim()) {
    const block = textBlock(data.basics[key], field(key), key === "name" ? "H1" : "P");
    if (key === "email" || key === "phone") block.runs[0].link = safeLink(`${key === "email" ? "mailto" : "tel"}:${data.basics[key].trim()}`);
    blocks.push(block);
  }
  const website = data.basics.website;
  if (safeLink(website.url)) blocks.push({ ...textBlock(website.label && website.label !== website.url ? `${website.label} (${website.url})` : website.url, field("website")), runs: [{ text: website.label && website.label !== website.url ? `${website.label} (${website.url})` : website.url, link: safeLink(website.url) }] });
  for (const custom of data.basics.customFields) {
    const link = safeLink(custom.link);
    const text = [custom.text, link && !custom.text.includes(link) ? `(${link})` : ""].filter(Boolean).join(" ");
    if (text.trim()) blocks.push({ ...textBlock(text, field("text", custom.id)), runs: [{ text, link }] });
  }
  if (classic) {
    const contacts = blocks.filter((block) => block.kind === "text" && block.target.kind === "field" && !["name", "headline"].includes(block.target.field));
    if (contacts.length) {
      blocks.splice(blocks.length - contacts.length, contacts.length, { kind: "group", layout: "contact", items: contacts.map((block) => [block]), target: { kind: "header" } });
    }
  }
  const ids = [...new Set(data.metadata.layout.pages.flatMap((page) => [...page.main, ...page.sidebar]))];
  for (const sectionId of ids) {
    if (sectionId === "notes") continue;
    const summary = sectionId === "summary";
    const custom = data.customSections.find((section) => section.id === sectionId);
    const section = summary ? data.summary : data.sections[sectionId as keyof ResumeData["sections"]] ?? custom;
    if (!section || section.hidden || custom?.type === "cover-letter") continue;
    const type = custom?.type ?? sectionId as CustomSectionType;
    const items = summary ? [] : ("items" in section ? section.items : []).filter((item) => !item.hidden).map((item) => itemBlocks(type, item as unknown as Owner, sectionId, undefined, classic, data.metadata.page.locale));
    const content = summary ? richBlocks(data.summary.content, { kind: "field", sectionId, field: "content" })
      : classic && type === "skills" ? items.filter((item) => item.length).reduce<Block[]>((rows, item, index) => {
        if (index % 3 === 0) rows.push({ kind: "group", layout: "columns", items: [], target: { kind: "section", sectionId }, gap: 8 });
        (rows.at(-1) as GroupBlock).items.push(item);
        return rows;
      }, []) : items.flat();
    if (!content.length) continue;
    if (section.showHeading) blocks.push({ ...textBlock(getResumeSectionTitle(data, sectionId), { kind: "field", sectionId, field: "title" }, "H2"), keepNext: true, gap: 12, newPage: section.startOnNewPage });
    blocks.push(...content);
  }
  return blocks;
}
