import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, Sparkles, X } from "lucide-react";
import type { PageMap } from "@reactive-resume/pdf/page-map";
import { Button } from "@/components/ui/button";
import { readableError, type ResumeRecord } from "./repository";
import { isPending, jobLabel, type Connection, type EditJob, type EditService, type EditTarget } from "./edit-service";
import { availableTargets, pageTarget, parentTargets, targetExcerpt, targetKey, targetLabel } from "./edit-targets";

type Box = { target: EditTarget; key: string; x: number; y: number; width: number; height: number; depth: number };
export function TargetEditing({ record, pageMap, container, enabled, service, connection, jobs, onJobsChanged, viewport }: {
  record: ResumeRecord; pageMap: PageMap; container: RefObject<HTMLDivElement | null>; enabled: boolean;
  service: EditService; connection: Connection; jobs: EditJob[]; onJobsChanged: () => Promise<void>;
  viewport: (page: number) => { convertToViewportPoint: (x: number, y: number) => number[] } | undefined;
}) {
  const [hover, setHover] = useState<EditTarget | null>(null);
  const [selected, setSelected] = useState<EditTarget | null>(null);
  const [origin, setOrigin] = useState<EditTarget | null>(null);
  const [instruction, setInstruction] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [revision, setRevision] = useState(0);
  const [acceptedId, setAcceptedId] = useState<string | null>(null);
  const [popoverHeight, setPopoverHeight] = useState(355);
  const popover = useRef<HTMLFormElement>(null);
  const [consent, setConsent] = useState(() => localStorage.getItem("jobmutt.codex-consent.v1") === "yes");
  const input = useRef<HTMLTextAreaElement>(null);
  const chooser = useRef<HTMLSelectElement>(null);
  const operation = useRef<string | null>(null);
  const submittingRef = useRef(false);
  const restoredFocus = useRef<HTMLElement | null>(null);
  const hitTest = useRef<(x: number, y: number) => Box | undefined>(() => undefined);
  const chooseRef = useRef<(target: EditTarget) => void>(() => {});

  function choose(target: EditTarget) {
    restoredFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : chooser.current;
    setOrigin(target); setSelected(target); setInstruction(""); setError(""); setAcceptedId(null); operation.current = null;
  }
  chooseRef.current = choose;
  function dismiss() {
    setSelected(null); setOrigin(null); setError("");
    (restoredFocus.current?.isConnected ? restoredFocus.current : chooser.current)?.focus();
  }
  const boxes: Box[] = enabled ? pageMap.nodes.flatMap((node) => {
    const target = pageTarget(record, node);
    const page = container.current?.querySelector<HTMLElement>(`.page[data-page-number="${node.page + 1}"]`);
    const transform = viewport(node.page);
    if (!target || !page || !transform) return [];
    const pageHeight = pageMap.pages[node.page]?.height;
    if (!pageHeight) return [];
    const rectangle = [...transform.convertToViewportPoint(node.x, pageHeight - node.y),
      ...transform.convertToViewportPoint(node.x + node.width, pageHeight - node.y - node.height)];
    const pageBounds = page.getBoundingClientRect();
    return [{ target, key: targetKey(target), x: pageBounds.left + page.clientLeft + Math.min(rectangle[0], rectangle[2]),
      y: pageBounds.top + page.clientTop + Math.min(rectangle[1], rectangle[3]),
      width: Math.abs(rectangle[2] - rectangle[0]), height: Math.abs(rectangle[3] - rectangle[1]), depth: node.key.split("/").length }];
  }) : [];
  void revision;
  hitTest.current = (x, y) => boxes.filter((box) => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height)
    .sort((a,b) => b.depth - a.depth || a.width * a.height - b.width * b.height)[0];

  useEffect(() => {
    const element = container.current;
    if (!element || !enabled) return;
    let start: { x: number; y: number } | null = null;
    let frame = 0;
    const update = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setRevision((value) => value + 1)); };
    const move = (event: MouseEvent) => {
      const box = hitTest.current(event.clientX, event.clientY);
      setHover((old) => box ? old && targetKey(old) === box.key ? old : box.target : null);
    };
    const down = (event: MouseEvent) => { start = { x: event.clientX, y: event.clientY }; };
    const click = (event: MouseEvent) => {
      if (event.button !== 0 || !start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) return;
      if ((event.target as Element)?.closest("a,button,input,select,textarea")) return;
      if (window.getSelection()?.toString()) return;
      const box = hitTest.current(event.clientX, event.clientY);
      if (box) chooseRef.current(box.target);
    };
    const leave = () => setHover(null);
    element.addEventListener("mousemove", move); element.addEventListener("mousedown", down); element.addEventListener("click", click);
    element.addEventListener("mouseleave", leave); element.addEventListener("scroll", update, true);
    const resize = new ResizeObserver(update); resize.observe(element);
    const mutation = new MutationObserver(update); mutation.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
    window.addEventListener("resize", update); update();
    return () => {
      element.removeEventListener("mousemove", move); element.removeEventListener("mousedown", down); element.removeEventListener("click", click);
      element.removeEventListener("mouseleave", leave); element.removeEventListener("scroll", update, true);
      resize.disconnect(); mutation.disconnect(); window.removeEventListener("resize", update); cancelAnimationFrame(frame);
    };
  }, [container, enabled, pageMap]);
  useEffect(() => { if (selected) input.current?.focus(); }, [selected]);
  useEffect(() => {
    if (popover.current?.contains(document.activeElement)) chooser.current?.focus();
    setSelected(null); setOrigin(null); setHover(null);
  }, [record]);
  useEffect(() => {
    if (!selected || !popover.current) return;
    const update = () => setPopoverHeight(popover.current?.getBoundingClientRect().height ?? 355);
    const observer = new ResizeObserver(update); observer.observe(popover.current); update();
    return () => observer.disconnect();
  }, [selected]);

  const targets = availableTargets(record, pageMap.nodes);
  const highlighted = selected ?? hover;
  const fragments = highlighted ? boxes.filter((box) => box.key === targetKey(highlighted)) : [];
  const bounds = container.current?.getBoundingClientRect();
  const visibleFragments = bounds ? fragments.flatMap((box) => {
    const left = Math.max(box.x, bounds.left), top = Math.max(box.y, bounds.top);
    const right = Math.min(box.x + box.width, bounds.right), bottom = Math.min(box.y + box.height, bounds.bottom);
    return right > left && bottom > top ? [{ ...box, x: left, y: top, width: right - left, height: bottom - top }] : [];
  }) : [];
  const anchor = fragments.find((box) => box.y + box.height > 0 && box.y < window.innerHeight) ?? fragments[0];
  const left = Math.max(12, Math.min(anchor?.x ?? 24, window.innerWidth - Math.min(380, window.innerWidth - 24) - 12));
  const top = Math.max(12, Math.min((anchor?.y ?? 64) + Math.min(anchor?.height ?? 0, 70) + 10, window.innerHeight - popoverHeight - 12));
  const job = jobs.find((job) => job.id === acceptedId) ?? jobs.filter((job) => selected && targetKey(job.target) === targetKey(selected)).at(-1);

  async function submit() {
    if (!selected || !instruction.trim() || submittingRef.current || !consent || connection.status !== "ready") return;
    submittingRef.current = true; setSubmitting(true); setError("");
    operation.current ??= crypto.randomUUID();
    try {
      const accepted = await service.submit({ id: operation.current, previous: record, target: selected, instruction });
      setAcceptedId(accepted.id); await onJobsChanged();
    } catch (error) { setError(readableError(error, "This change could not be queued.")); }
    finally { submittingRef.current = false; setSubmitting(false); }
  }
  return <>
    <div className="target-toolbar">
      <Sparkles size={14} aria-hidden="true" /><span>Click a line or section to make a change</span>
      <label className="sr-only" htmlFor="edit-target-chooser">Choose content to edit</label>
      <select ref={chooser} id="edit-target-chooser" aria-label="Choose content to edit" value="" disabled={!enabled || !targets.length}
        onChange={(event) => { const target = targets[Number(event.target.value)]; if (target) choose(target); }}>
        <option value="">Choose content…</option>
        {targets.map((target,index) => <option key={targetKey(target)} value={index}>{targetLabel(record,target)}</option>)}
      </select>
    </div>
    {enabled && createPortal(<>
      {visibleFragments.map((box,index) => <div key={index} className={`target-outline ${selected ? "target-selected" : ""} ${job && isPending(job) ? "target-pending" : ""}`}
        aria-hidden="true" style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />)}
      {hover && !selected && anchor && <div className="target-tooltip" aria-hidden="true" style={{ left, top: Math.max(8, anchor.y - 30) }}>{targetLabel(record,hover)}</div>}
      {selected && origin && <form ref={popover} className="edit-popover" role="dialog" aria-label="Change selected content" style={{ left, top }}
        onSubmit={(event) => { event.preventDefault(); void submit(); }} onKeyDown={(event) => {
          if (event.key === "Escape") { event.stopPropagation(); dismiss(); }
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit(); }
        }}>
        <header><strong><Sparkles size={15} />Make a change</strong><Button type="button" size="icon" variant="ghost" aria-label="Close change input" onClick={dismiss}><X size={16} /></Button></header>
        <label className="scope-control">Selected content<select aria-label="Edit scope" value={targetKey(selected)} disabled={submitting || !!acceptedId}
          onChange={(event) => { const next = parentTargets(origin).find((target) => targetKey(target) === event.target.value); if (next) { setSelected(next); operation.current = null; } }}>
          {parentTargets(origin).map((target) => <option key={targetKey(target)} value={targetKey(target)}>{targetLabel(record,target)}</option>)}
        </select></label>
        <p className="target-excerpt">{targetExcerpt(record,selected)}</p>
        <label htmlFor="edit-instruction">What would you like to change?</label>
        <textarea ref={input} id="edit-instruction" value={instruction} maxLength={8000} rows={3} placeholder="Make this bullet shorter and more direct…"
          disabled={submitting || !!acceptedId} onChange={(event) => { setInstruction(event.target.value); operation.current = null; }} />
        {!consent && <label className="codex-consent"><input type="checkbox" checked={consent} onChange={(event) => {
          setConsent(event.target.checked); if (event.target.checked) localStorage.setItem("jobmutt.codex-consent.v1", "yes");
        }} />Send this selected resume text to Codex for the requested change.</label>}
        {connection.status !== "ready" && <p className="popover-note">{connection.message}</p>}
        {error && <p className="popover-error" role="alert">{error}</p>}
        {job && acceptedId ? <div className="popover-job" role="status">{isPending(job) && <LoaderCircle className="animate-spin" size={15} />}{jobLabel(job)}<span>You can leave this resume. Its state will be here when you return.</span></div>
          : <footer><span>Ctrl + Enter to apply</span><Button disabled={submitting || !instruction.trim() || !consent || connection.status !== "ready"} type="submit">
            {submitting ? <LoaderCircle className="animate-spin" /> : <Sparkles size={15} />}{submitting ? "Queuing change…" : "Apply change"}</Button></footer>}
      </form>}
    </>, document.body)}
  </>;
}
