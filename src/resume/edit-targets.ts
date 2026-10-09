import { parse, NodeType, type HTMLElement } from "node-html-parser";
import type { PageMapNode, PageMapTarget } from "@reactive-resume/pdf/page-map";
import { getResumeSectionTitle } from "@reactive-resume/pdf/section-title";
import type { ResumeRecord } from "./repository";
import type { EditTarget } from "./edit-service";

type Content = Record<string, unknown>;
export function targetOwner(record: ResumeRecord, target: EditTarget): Content | undefined {
  let owner = (target.sectionId === "basics" ? record.data.basics : target.sectionId === "summary" ? record.data.summary
    : (record.data.sections as unknown as Content)[target.sectionId] ?? record.data.customSections.find((section) => section.id === target.sectionId)) as Content | undefined;
  if (target.itemId) owner = (owner?.[target.sectionId === "basics" ? "customFields" : "items"] as Content[] | undefined)?.find((item) => item.id === target.itemId);
  if (target.roleId) owner = (owner?.roles as Content[] | undefined)?.find((item) => item.id === target.roleId);
  return owner;
}
export function targetValue(record: ResumeRecord, target: EditTarget): unknown {
  const owner = targetOwner(record, target);
  if (!owner) return;
  if (target.bullet != null) return (owner.bullets as string[] | undefined)?.[target.bullet];
  const value = target.field ? owner[target.field] : owner;
  if (target.richPath && typeof value === "string") {
    let element: HTMLElement = parse(value);
    for (const index of target.richPath) {
      const child = element.childNodes.filter((node) => node.nodeType === NodeType.ELEMENT_NODE)[index];
      if (!child) return;
      element = child as HTMLElement;
    }
    return element.text;
  }
  return value;
}
export function pageTarget(record: ResumeRecord, node: PageMapTarget): EditTarget | undefined {
  const target: EditTarget = node.kind === "header" ? { sectionId: "basics" }
    : node.kind === "section" ? { sectionId: node.sectionId }
    : { sectionId: node.sectionId, itemId: node.itemId, roleId: node.roleId,
      ...(node.kind === "field" ? { field: node.field, richPath: node.richPath } : {}) };
  if (target.sectionId === "summary" && target.itemId === "content") {
    target.itemId = undefined;
    target.field ??= "content";
  }
  const owner = targetOwner(record, target);
  if (target.field === "description" && Array.isArray(owner?.bullets)) {
    if (target.richPath?.length === 2) { target.bullet = target.richPath[1]; target.field = undefined; target.richPath = undefined; }
    else { target.field = "bullets"; target.richPath = undefined; }
  }
  if (["period", "date"].includes(target.field ?? "") && owner?.dates) target.field = "dates";
  return targetValue(record, target) === undefined ? undefined : target;
}
export const targetKey = (target: EditTarget) => JSON.stringify([target.sectionId, target.itemId, target.roleId, target.field, target.bullet, target.richPath]);
export function targetLabel(record: ResumeRecord, target: EditTarget): string {
  const owner = targetOwner(record, target);
  const title = target.sectionId === "basics" ? "Contact & headline" : getResumeSectionTitle(record.data, target.sectionId);
  const entry = String(owner?.position || owner?.company || owner?.name || owner?.school || owner?.title || owner?.text || title);
  if (target.bullet != null) return `Bullet ${target.bullet + 1} · ${entry}`;
  if (target.richPath) return `Text · ${entry}`;
  if (target.field) return `${target.field === "dates" ? "Dates" : target.field.charAt(0).toUpperCase() + target.field.slice(1)} · ${entry}`;
  if (target.roleId) return `Role · ${entry}`;
  if (target.itemId) return `Entry · ${entry}`;
  return `${title} section`;
}
export function targetExcerpt(record: ResumeRecord, target: EditTarget): string {
  const value = targetValue(record, target);
  const flatten = (value: unknown): string => typeof value === "string" ? parse(value).text : Array.isArray(value)
    ? value.map(flatten).join(" · ") : value && typeof value === "object"
      ? Object.entries(value).filter(([key]) => !["id","hidden","icon","dates"].includes(key)).map(([,child]) => flatten(child)).join(" · ") : "";
  return flatten(value).slice(0, 220);
}
export function parentTargets(target: EditTarget): EditTarget[] {
  const parents = [target];
  if (target.field || target.bullet != null || target.richPath) parents.push({ sectionId: target.sectionId, itemId: target.itemId, roleId: target.roleId });
  if (target.roleId) parents.push({ sectionId: target.sectionId, itemId: target.itemId });
  if (target.itemId) parents.push({ sectionId: target.sectionId });
  return parents;
}
export function availableTargets(record: ResumeRecord, nodes: PageMapNode[]): EditTarget[] {
  const targets = new Map<string, EditTarget>();
  for (const node of nodes) {
    const target = pageTarget(record, node);
    if (target) targets.set(targetKey(target), target);
  }
  return [...targets.values()];
}
