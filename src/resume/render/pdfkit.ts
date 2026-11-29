import PDFDocument from "pdfkit";
import type { RenderRequest } from "./renderer";
import type { PageMap, PageMapNode, PageMapTarget } from "@reactive-resume/pdf/page-map";
import manifest from "./font-manifest.json";
import { resumeBlocks, type Block, type GroupBlock, type TextBlock, type TextRun } from "./content";

const legacyFonts = {
  regular: manifest["Noto Sans"]["400"], bold: manifest["Noto Sans"]["700"],
  italic: manifest["Noto Sans"]["400italic"], boldItalic: manifest["Noto Sans"]["700italic"],
};
type Line = { runs: TextRun[]; width: number };
type LayoutBox = { x: number; width: number; blocks: Block[]; align?: "center" | "right"; expand?: boolean };

/** Native PDF primitives only. The browser bundle includes its own runtime; fonts are local assets. */
export async function renderPdfkit(record: RenderRequest, signal?: AbortSignal): Promise<{ file: Blob; pageMap: PageMap }> {
  signal?.throwIfAborted();
  const classic = record.presentation?.template === "classic-serif";
  const blocks = resumeBlocks(record.data, classic);
  const fonts = classic ? {
    regular: manifest["Libre Baskerville"]["400"], bold: manifest["Libre Baskerville"]["700"],
    italic: manifest["Libre Baskerville"]["400italic"], boldItalic: manifest["Libre Baskerville"]["700italic"],
    heading: "/fonts/local/georgia-bold.ttf",
  } : legacyFonts;
  const fontName = (run: TextRun, heading = false) => classic && heading ? "heading" : run.italic ? run.bold || heading ? "boldItalic" : "italic" : run.bold || heading ? "bold" : "regular";
  const detail = (block: TextBlock) => block.target.kind === "field" && ["company", "period", "location", "degree", "email", "phone", "website"].includes(block.target.field);
  const fontSize = (block: TextBlock) => classic
    ? block.tag === "H1" ? 20.25 : block.tag === "H2" ? 9.495 : block.tag === "H3" ? 9.9975 : detail(block) ? 8.4975 : 9
    : block.tag === "H1" ? 21 : block.tag === "H2" ? 12 : 10.5;
  const lineHeight = (block: TextBlock) => classic ? block.tag === "P" ? detail(block) ? 12 : 12.6 : block.tag === "H3" ? 14.4 : fontSize(block) * 1.2 : fontSize(block) * 1.4;
  const after = (block: TextBlock) => classic ? block.tag === "H1" ? 1.29 : block.tag === "H2" ? 0 : block.target.kind === "field" && block.target.sectionId === "basics" ? block.target.field === "headline" ? 5.89 : 0 : block.tag === "P" ? .9 : 0 : block.tag === "P" ? 3 : 4;
  const indentStep = classic ? 14 : 15;
  if (!blocks.length) throw new Error("This resume has no visible career information to render.");
  if (!["a4", "letter"].includes(record.data.metadata.page.format)) throw new Error("This resume template supports A4 and Letter pages. Choose a supported page format.");
  const fontBytes = await Promise.all(Object.entries(fonts).map(async ([name, url]) => {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(name === "heading" ? "The Georgia Bold resume font is missing. Restore the local font asset and retry the preview." : "A bundled resume font could not be loaded. Retry the preview.");
    return [name, new Uint8Array(await response.arrayBuffer())] as const;
  }));
  signal?.throwIfAborted();
  // Start without a built-in font: browser PDFKit intentionally ships no standard-font data.
  const doc = new PDFDocument({ font: "", autoFirstPage: false, tagged: true, pdfVersion: "1.7", displayTitle: true,
    lang: record.data.metadata.page.locale,
    info: { Title: record.name, Creator: "JobMutt", CreationDate: new Date(record.createdAt), ModDate: new Date(record.updatedAt) } });
  const chunks: Uint8Array[] = [];
  let rejectCompleted: (error: unknown) => void = () => {};
  const completed = new Promise<Blob>((resolve, reject) => {
    rejectCompleted = reject;
    doc.on("data", (chunk: Uint8Array) => chunks.push(new Uint8Array(chunk)));
    doc.on("end", () => resolve(new Blob(chunks as BlobPart[], { type: "application/pdf" })));
    doc.on("error", reject);
  });
  // Handle failures during layout as well as during asynchronous stream finalization.
  void completed.catch(() => {});
  const onAbort = () => rejectCompleted(new DOMException("Resume viewing was cancelled.", "AbortError"));
  signal?.addEventListener("abort", onAbort, { once: true });
  const map: PageMap = { pages: [], nodes: [] };
  const regions = new Map<string, PageMapNode>();
  const margin = { x: record.data.metadata.page.marginX, y: record.data.metadata.page.marginY };
  let y = margin.y;
  let page = -1;
  const nextPage = () => {
    const options = { size: record.data.metadata.page.format.toUpperCase(), margins: { top: margin.y, bottom: margin.y, left: margin.x, right: margin.x } };
    // continueOnNewPage carries marked content across page boundaries; addPage ends it.
    if (page < 0) doc.addPage(options);
    else doc.continueOnNewPage(options);
    map.pages.push({ width: doc.page.width, height: doc.page.height });
    page++; y = margin.y;
  };
  const ensure = (height: number) => { if (y > margin.y && y + height > doc.page.height - margin.y) nextPage(); };
  const region = (target: PageMapTarget, x: number, top: number, width: number, height: number) => {
    const key = JSON.stringify(target);
    const id = `${page}:${key}`;
    const current = regions.get(id);
    if (!current) regions.set(id, { ...target, key, page, x, y: top, width, height });
    else {
      const right = Math.max(current.x + current.width, x + width), bottom = Math.max(current.y + current.height, top + height);
      current.x = Math.min(current.x, x); current.y = Math.min(current.y, top);
      current.width = right - current.x; current.height = bottom - current.y;
    }
  };
  const addRegion = (target: PageMapTarget, x: number, top: number, width: number, height: number) => {
    region(target, x, top, width, height);
    if ("sectionId" in target) {
      if (target.sectionId === "basics") region({ kind: "header" }, x, top, width, height);
      else region({ kind: "section", sectionId: target.sectionId }, x, top, width, height);
      if ("itemId" in target && target.itemId) region({ kind: "item", sectionId: target.sectionId, itemId: target.itemId, ...("roleId" in target && target.roleId ? { roleId: target.roleId } : {}) }, x, top, width, height);
      if ("roleId" in target && target.roleId) region({ kind: "item", sectionId: target.sectionId, itemId: target.itemId! }, x, top, width, height);
    }
  };
  const validated = new Map<string, Set<number>>();
  function selectFont(run: TextRun, size: number, heading = false) {
    const name = fontName(run, heading);
    doc.font(name).fontSize(size);
    const checked = validated.get(name) ?? new Set<number>();
    // PDFKit exposes its active embedded font internally; use only Fontkit's glyph-coverage query.
    // Checking here prevents PDFKit's otherwise silent .notdef substitution before writing text.
    const embedded = (doc as unknown as { _font: { font: { hasGlyphForCodePoint(code: number): boolean } } })._font.font;
    for (const character of run.text) {
      const code = character.codePointAt(0)!;
      if (checked.has(code) || /[\n\r\t]/.test(character)) continue;
      if (!embedded.hasGlyphForCodePoint(code)) throw new Error(`The bundled resume font cannot render “${character}” (U+${code.toString(16).toUpperCase()}). Edit that character before exporting.`);
      checked.add(code);
    }
    validated.set(name, checked);
  }
  function linesFor(block: TextBlock, width: number): Line[] {
    const size = fontSize(block), heading = block.tag !== "P";
    const lines: Line[] = [];
    let line: Line = { runs: [], width: 0 };
    const flush = () => { if (line.runs.length) lines.push(line); line = { runs: [], width: 0 }; };
    const append = (run: TextRun) => {
      selectFont(run, size, heading);
      const measured = doc.widthOfString(run.text);
      line.runs.push(run); line.width += measured;
    };
    const words: TextRun[][] = [];
    let word: TextRun[] = [];
    for (const run of block.runs) {
      for (const token of run.text.replace(/\r\n?/g, "\n").split(/(\n|[\t ]+)/).filter(Boolean)) {
        if (/^\s+$/.test(token)) {
          if (word.length) words.push(word);
          word = []; words.push([{ ...run, text: token.replace(/\t/g, " ") }]);
        } else word.push({ ...run, text: token });
      }
    }
    if (word.length) words.push(word);
    for (const parts of words) {
      if (parts[0].text === "\n") { flush(); continue; }
      const measured = parts.reduce((width, run) => { selectFont(run, size, heading); return width + doc.widthOfString(run.text); }, 0);
      if (line.width + measured > width && line.runs.length) flush();
      if (parts.every((run) => /^ +$/.test(run.text)) && !line.runs.length) continue;
      if (measured <= width) parts.forEach(append);
      else {
        for (const run of parts) {
          for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(run.text)) {
            selectFont(run, size, heading);
            const w = doc.widthOfString(segment);
            if (w > width) throw new Error("The resume text cannot fit the selected page margins.");
            if (line.width + w > width && line.runs.length) flush();
            append({ ...run, text: segment });
          }
        }
      }
    }
    flush();
    return lines;
  }
  const heightOf = (block: Block, indent: number): number => {
    if (block.kind === "list") return block.items[0]?.[0] ? heightOf(block.items[0][0], indent + indentStep) : 0;
    if (block.kind === "group") return groupHeight(block, indent);
    const width = doc.page.width - margin.x * 2 - indent;
    const lineCount = linesFor(block, width).length, leading = lineHeight(block);
    const height = lineCount * leading;
    // Reserve the first few body lines, allowing a large first paragraph to share a page with its headings.
    return block.tag === "P" || height > doc.page.height - margin.y * 2 ? Math.min(3, lineCount) * leading : height;
  };
  const root = doc.struct("Document"); doc.addStructure(root);
  function drawText(block: TextBlock, parent: PDFKit.PDFStructureElement, indent: number, box?: { x: number; width: number; align?: "center" | "right" }) {
    const x = box?.x ?? margin.x + indent, width = box?.width ?? doc.page.width - margin.x - x;
    if (width < 24) throw new Error("The resume margins or nested lists leave too little room for text.");
    const size = fontSize(block), leading = lineHeight(block), lines = linesFor(block, width);
    ensure(heightOf(block, indent));
    const paragraph = doc.struct(block.tag); parent.add(paragraph);
    paragraph.add(doc.markStructureContent(block.tag));
    for (const [lineIndex, line] of lines.entries()) {
      ensure(lineIndex === lines.length - 2 ? leading * 2 : leading);
      const align = box?.align ?? (classic && (block.tag === "H2" || block.target.kind === "field" && block.target.sectionId === "basics") ? "center" : undefined);
      const left = x + (align === "center" ? (width - line.width) / 2 : align === "right" ? width - line.width : 0);
      let cursor = left;
      for (const [index, run] of line.runs.entries()) {
        selectFont(run, size, block.tag !== "P");
        const text = run.text + (index === line.runs.length - 1 && !/\s$/.test(run.text) ? " " : "");
        doc.fillColor(classic ? "#111111" : "#171d22").text(text, cursor, y, { lineBreak: false, link: run.link, underline: !classic && Boolean(run.link) });
        cursor += doc.widthOfString(run.text);
      }
      addRegion(block.target, left, y, Math.max(1, line.width), leading);
      y += leading;
    }
    doc.endMarkedContent(); paragraph.end();
    y += after(block);
  }
  function groupBoxes(block: GroupBlock, indent: number) {
    const width = doc.page.width - margin.x * 2 - indent;
    if (block.layout === "contact") {
      const gap = 14;
      const cells = block.items.flat().filter((cell): cell is TextBlock => cell.kind === "text");
      const rows: { block: TextBlock; width: number }[][] = [[]];
      let used = 0;
      for (const cell of cells) {
        const measured = Math.min(width, Math.max(24, linesFor(cell, Number.MAX_SAFE_INTEGER)[0]?.width ?? 0));
        if (used && used + gap + measured > width) { rows.push([]); used = 0; }
        rows.at(-1)!.push({ block: cell, width: measured }); used += measured + (used ? gap : 0);
      }
      return rows.map((row) => {
        let x = margin.x + indent + (width - row.reduce((n, cell) => n + cell.width, 0) - gap * (row.length - 1)) / 2;
        return row.map((cell) => { const box = { x, width: Math.max(24, cell.width), blocks: [cell.block], align: undefined }; x += cell.width + gap; return box; });
      });
    }
    const gap = block.layout === "split" ? 12 : 10;
    const rightWidth = block.layout === "split" ? Math.min(width * .52, Math.max(0, ...(block.items[1] ?? []).map((cell) => cell.kind === "text" ? linesFor(cell, Number.MAX_SAFE_INTEGER)[0]?.width ?? 0 : 0))) : 0;
    const widths = block.layout === "split" ? [width - gap - rightWidth, Math.max(24, rightWidth)] : block.items.map(() => width / block.items.length);
    let x = margin.x + indent;
    const row: LayoutBox[] = block.items.map((blocks, index) => { const box = { x, width: widths[index], blocks, align: block.layout === "columns" ? "center" as const : index === 1 ? "right" as const : undefined, expand: block.layout === "columns" }; x += block.layout === "columns" ? widths[index] - 15 : widths[index] + gap; return box; });
    if (block.layout === "columns") {
      // Keep the reference's natural-width keyword lines when they fit. Longer
      // skill lists wrap inside equal columns instead of overlapping neighbors.
      const bounds = row.map((box) => box.blocks.filter((cell): cell is TextBlock => cell.kind === "text").map((cell) => {
        const area = cellBox(block, cell, box);
        const ink = Math.max(0, ...linesFor(cell, area.width).map((line) => line.width));
        return { x: area.x + (area.width - ink) / 2, width: ink };
      }));
      const overlaps = bounds.some((cells, index) => index > 0 && Math.min(...cells.map((cell) => cell.x)) < Math.max(...bounds[index - 1].map((cell) => cell.x + cell.width)) + 4);
      if (overlaps) {
        const column = (width - 10 * (row.length - 1)) / row.length;
        return [row.map((box, index) => ({ ...box, x: margin.x + indent + index * (column + 10), width: column, expand: false }))];
      }
    }
    return [row];
  }
  function cellBox(block: GroupBlock, cell: TextBlock, box: { x: number; width: number; align?: "center" | "right"; expand?: boolean }) {
    if (block.layout !== "columns" || !box.expand || cell.tag !== "P") return box;
    const natural = linesFor(cell, Number.MAX_SAFE_INTEGER)[0]?.width ?? 0;
    const width = Math.min(doc.page.width - margin.x * 2, Math.max(box.width, natural));
    const x = Math.max(margin.x, Math.min(doc.page.width - margin.x - width, box.x + (box.width - width) / 2 + 6.25));
    return { ...box, x, width };
  }
  function boxHeight(blocks: Block[], width: number): number {
    return blocks.reduce((height, cell) => height + (cell.kind === "text" ? linesFor(cell, width).length * lineHeight(cell) + after(cell) : heightOf(cell, 0)), 0);
  }
  function groupHeight(block: GroupBlock, indent: number): number {
    return groupBoxes(block, indent).reduce((height, row) => height + Math.max(0, ...row.map((box) => box.blocks.reduce((n, cell) => n + (cell.kind === "text" ? boxHeight([cell], cellBox(block, cell, box).width) : heightOf(cell, indent)), 0))), 0) + (block.after ?? 0);
  }
  function drawGroup(block: GroupBlock, parent: PDFKit.PDFStructureElement, indent: number) {
    for (const row of groupBoxes(block, indent)) {
      const height = Math.max(0, ...row.map((box) => box.blocks.reduce((n, cell) => n + (cell.kind === "text" ? boxHeight([cell], cellBox(block, cell, box).width) : heightOf(cell, indent)), 0)));
      // Unusually long skill descriptions use the normal flowing layout so they can continue across pages.
      if (height > doc.page.height - margin.y * 2 || row.some((box) => box.blocks.some((cell) => cell.kind !== "text"))) { for (const box of row) draw(box.blocks, parent, indent); continue; }
      ensure(height);
      const top = y;
      for (const [index, box] of row.entries()) {
        y = top - (block.layout === "split" && index === 1 ? 1.32 : 0);
        for (const cell of box.blocks) if (cell.kind === "text") drawText(cell, parent, indent, cellBox(block, cell, box));
        if (block.layout === "contact" && index < row.length - 1) {
          doc.markContent("Artifact");
          doc.font("regular").fontSize(8.4975).text("•", box.x + box.width + 5, top, { lineBreak: false });
          doc.endMarkedContent();
        }
      }
      y = top + height;
    }
    y += block.after ?? 0;
  }
  let headerFinished = false;
  const isHeader = (block: Block) => block.target.kind === "header" || "sectionId" in block.target && block.target.sectionId === "basics";
  function draw(blocks: Block[], parent: PDFKit.PDFStructureElement, indent = 0) {
    for (const [index, block] of blocks.entries()) {
      signal?.throwIfAborted();
      if (classic && !headerFinished && !isHeader(block) && parent === root) {
        headerFinished = true;
        if (y > margin.y) {
          ensure(48); y += 15;
          doc.markContent("Artifact");
          doc.lineWidth(.75).strokeColor("#444444").moveTo(margin.x, y).lineTo(doc.page.width - margin.x, y).stroke();
          doc.endMarkedContent(); y += 10.04;
        }
      }
      if (block.kind !== "list") {
        if (block.kind === "text" && block.newPage && y > margin.y) nextPage();
        let required = (block.gap ?? 0) + heightOf(block, indent);
        for (let next = index; next < blocks.length - 1 && blocks[next].kind !== "list" && (blocks[next] as TextBlock | GroupBlock).keepNext; next++)
          required += heightOf(blocks[next + 1], indent) + (classic ? 0 : 4) + (blocks[next + 1].kind !== "list" ? (blocks[next + 1] as TextBlock | GroupBlock).gap ?? 0 : 0);
        ensure(required);
        const gap = classic && block.kind === "text" && block.tag === "H2" ? index === 0 || isHeader(blocks[index - 1]) ? 0 : 14 : block.gap ?? 0;
        if (y > margin.y) y += gap;
        if (block.kind === "group") drawGroup(block, parent, indent);
        else drawText(block, parent, indent);
      } else {
        const list = doc.struct("L"); parent.add(list);
        for (const [itemIndex, item] of block.items.entries()) {
          if (!item.length) continue;
          ensure(heightOf(item[0], indent + indentStep));
          const li = doc.struct("LI"); list.add(li);
          const label = doc.struct("Lbl"); li.add(label);
          label.add(doc.markStructureContent("Lbl"));
          doc.fillColor(classic ? "#111111" : "#171d22").font("regular").fontSize(classic ? 9 : 10.5).text(block.ordered ? `${itemIndex + 1}. ` : "• ", margin.x + indent + (classic ? 2.5 : 0), y, { lineBreak: false });
          doc.endMarkedContent(); label.end();
          const body = doc.struct("LBody"); li.add(body);
          draw(item, body, indent + indentStep);
          body.end(); li.end();
        }
        list.end();
      }
    }
  }
  try {
    for (const [name, bytes] of fontBytes) doc.registerFont(name, bytes);
    nextPage(); draw(blocks, root); root.end();
    map.nodes = [...regions.values()];
    doc.end();
    const file = await completed;
    signal?.throwIfAborted();
    return { file, pageMap: map };
  } catch (error) { rejectCompleted(error); throw error; }
  finally { signal?.removeEventListener("abort", onAbort); }
}
