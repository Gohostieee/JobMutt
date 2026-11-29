import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  LoaderCircle,
  Minus,
  Plus,
  RefreshCw,
} from "lucide-react";
import {
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentLoadingTask,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  EventBus,
  PDFLinkService,
  PDFViewer,
} from "pdfjs-dist/legacy/web/pdf_viewer.mjs";
import "pdfjs-dist/web/pdf_viewer.css";
import { Button } from "@/components/ui/button";
import { readableError, type ResumeRecord } from "./repository";
import { createResumePdf } from "./render/pdf";
import { ResumeAccessibleText } from "@/resume/AccessibleText";
import type { PageMap } from "@reactive-resume/pdf/page-map";
import { TargetEditing } from "./TargetEditing";
import { createDefaultEditService, type EditService, type EditJob, type Connection } from "./edit-service";

GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

export default function ResumeViewer({ record, editService, connection, jobs = [], onJobsChanged = async () => {} }: {
  record: ResumeRecord; editService?: EditService; connection?: Connection; jobs?: EditJob[]; onJobsChanged?: () => Promise<void>;
}) {
  const [fallbackService] = useState(createDefaultEditService);
  const [pageMap, setPageMap] = useState<PageMap>({ pages: [], nodes: [] });
  const container = useRef<HTMLDivElement>(null),
    pages = useRef<HTMLDivElement>(null);
  const viewer = useRef<PDFViewer | null>(null);
  const [pageCount, setPageCount] = useState(0),
    [page, setPage] = useState(1);
  const [scale, setScale] = useState(87),
    [fit, setFit] = useState(false);
  const fitting = useRef(false);
  const [ready, setReady] = useState(false),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const parent = container.current,
      target = pages.current;
    if (!parent || !target) return;
    const cancellation = new AbortController();
    let loading: PDFDocumentLoadingTask | undefined,
      resize: ResizeObserver | undefined;
    let frame = 0;
    const eventBus = new EventBus();
    const links = new PDFLinkService({
      eventBus,
      externalLinkTarget: 2,
      externalLinkRel: "noreferrer noopener",
    });
    // PDF.js 6 supports abortSignal at runtime; its published options declaration omits it.
    const options = {
      container: parent,
      viewer: target,
      eventBus,
      linkService: links,
      textLayerMode: 1,
      annotationMode: AnnotationMode.ENABLE,
      abortSignal: cancellation.signal,
    };
    const readingViewer = new PDFViewer(options);
    links.setViewer(readingViewer);
    viewer.current = readingViewer;
    setReady(false);
    setPageMap({ pages: [], nodes: [] });
    setError("");
    setPageCount(0);
    setPage(1);
    setScale(87);
    setFit(false);
    fitting.current = false;
    const failed = (cause: unknown) => {
      if (!cancellation.signal.aborted)
        setError(
          readableError(
            cause,
            "The document could not be displayed. Please try again.",
          ),
        );
    };
    eventBus.on("pagesinit", () => {
      readingViewer.currentScale = 0.87;
    });
    eventBus.on("pagerendered", ({ error: cause }: { error?: unknown }) => {
      if (cause) failed(cause);
      else if (!cancellation.signal.aborted) setReady(true);
    });
    eventBus.on(
      "textlayerrendered",
      ({ error: cause }: { error?: unknown }) => {
        if (cause) failed(cause);
      },
    );
    eventBus.on("pagechanging", ({ pageNumber }: { pageNumber: number }) => {
      if (!cancellation.signal.aborted) setPage(pageNumber);
    });
    eventBus.on("scalechanging", ({ scale: next }: { scale: number }) => {
      if (!cancellation.signal.aborted) setScale(Math.round(next * 100));
    });
    void createResumePdf(record, cancellation.signal)
      .then(async ({ file, pageMap }) => {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (cancellation.signal.aborted) return;
        loading = getDocument({
          data: bytes,
        });
        const pdf = await loading.promise;
        if (cancellation.signal.aborted) {
          await loading.destroy();
          return;
        }
        setPageCount(pdf.numPages);
        setPageMap(pageMap);
        readingViewer.setDocument(pdf);
        // PDF.js rejects this separately when page initialization fails internally.
        void readingViewer.pagesPromise?.catch(failed);
        links.setDocument(pdf);
        resize = new ResizeObserver(() => {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => {
            if (!cancellation.signal.aborted && fitting.current)
              readingViewer.currentScaleValue = "page-width";
          });
        });
        resize.observe(parent);
      })
      .catch(failed);
    return () => {
      cancellation.abort();
      resize?.disconnect();
      cancelAnimationFrame(frame);
      readingViewer.setDocument(null!);
      links.setDocument(null!);
      viewer.current = null;
      void loading?.destroy();
      target.replaceChildren();
    };
  }, [record, attempt]);
  function zoom(direction: number) {
    if (!viewer.current || !ready || error) return;
    fitting.current = false;
    setFit(false);
    viewer.current.currentScale = Math.max(
      0.25,
      Math.min(4, viewer.current.currentScale + direction * 0.25),
    );
  }
  return (
    <section className="resume-viewer" aria-label="Resume viewer">
      <TargetEditing record={record} pageMap={pageMap} container={container} enabled={ready && !error}
        service={editService ?? fallbackService} connection={connection ?? { status: "preview", model: null, message: "Open the desktop app to use Codex." }}
        jobs={jobs} onJobsChanged={onJobsChanged} viewport={(index) => viewer.current?.getPageView?.(index)?.viewport} />
      <div className="viewer-stage">
        <div
          ref={container}
          className="viewer-scroll"
          aria-label="Document pages"
        >
          <div ref={pages} className="pdfViewer" />
        </div>
        <div className="viewer-toolbar" role="group" aria-label="Preview controls">
          {pageCount > 1 && (
            <>
              <div className="page-controls">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Previous page"
                  title="Previous page"
                  disabled={!ready || page <= 1 || !!error}
                  onClick={() => {
                    if (viewer.current) viewer.current.currentPageNumber--;
                  }}
                >
                  <ChevronUp />
                </Button>
                <span aria-label={`Page ${page} of ${pageCount}`}>
                  {page} / {pageCount}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Next page"
                  title="Next page"
                  disabled={!ready || page >= pageCount || !!error}
                  onClick={() => {
                    if (viewer.current) viewer.current.currentPageNumber++;
                  }}
                >
                  <ChevronDown />
                </Button>
              </div>
              <span className="toolbar-divider" aria-hidden="true" />
            </>
          )}
          <div className="zoom-controls">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom out"
              title="Zoom out"
              disabled={!ready || scale <= 25 || !!error}
              onClick={() => zoom(-1)}
            >
              <Minus />
            </Button>
            <output aria-label="Zoom level">{scale}%</output>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Zoom in"
              title="Zoom in"
              disabled={!ready || scale >= 400 || !!error}
              onClick={() => zoom(1)}
            >
              <Plus />
            </Button>
            <span className="toolbar-divider" aria-hidden="true" />
            <Button
              variant="ghost"
              className="fit-button"
              aria-label="Fit width"
              title="Fit width"
              aria-pressed={fit}
              disabled={!ready || !!error}
              onClick={() => {
                fitting.current = true;
                setFit(true);
                if (viewer.current)
                  viewer.current.currentScaleValue = "page-width";
              }}
            >
              <Columns2 /> <span>Fit width</span>
            </Button>
          </div>
        </div>
        {error ? (
          <div className="viewer-overlay" role="alert">
            <h2>The preview couldn’t be displayed</h2>
            <p>{error}</p>
            <p className="safe-note">Your saved resume is safe.</p>
            <Button
              variant="outline"
              onClick={() => setAttempt((value) => value + 1)}
            >
              <RefreshCw /> Try again
            </Button>
          </div>
        ) : (
          !ready && (
            <div className="viewer-overlay" role="status">
              <LoaderCircle className="animate-spin" />
              <p>Preparing your resume…</p>
            </div>
          )
        )}
      </div>
      <ResumeAccessibleText data={record.data} presentation={record.presentation} />
    </section>
  );
}
