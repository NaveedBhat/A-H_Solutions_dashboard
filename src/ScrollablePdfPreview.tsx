import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';
import { LoadingIndicator } from './LoadingIndicator';

export type PdfPreviewSource = { url: string; blob: Blob };

function loadRenderer() {
  return Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
}

export function EmbeddedPdfPreview({ src, title }: { src?: string; title: string }) {
  const [loadedSrc, setLoadedSrc] = useState<string>();
  const loading = !src || loadedSrc !== src;
  return <div className="embedded-pdf-preview">
    {src && <iframe key={src} src={src} title={title} hidden={loading} onLoad={() => setLoadedSrc(src)}/>}
    {loading && <LoadingIndicator className="pdf-loading" label="Loading PDF preview"/>}
  </div>;
}

const narrowViewerQuery = '(max-width: 700px)';

function subscribeToNarrowViewer(change: () => void) {
  const media = window.matchMedia(narrowViewerQuery);
  media.addEventListener('change', change);
  return () => media.removeEventListener('change', change);
}

export function useNarrowPdfLayout() {
  return useSyncExternalStore(subscribeToNarrowViewer, () => window.matchMedia(narrowViewerQuery).matches);
}

export function DocumentPdfPreview({ pdf, title, previewOnly, fitWidth = false }: {
  pdf: PdfPreviewSource | null; title: string; previewOnly: boolean; fitWidth?: boolean;
}) {
  const narrow = useNarrowPdfLayout();
  return previewOnly || narrow
    ? <ScrollablePdfPreview blob={pdf?.blob} title={title}/>
    : <EmbeddedPdfPreview src={pdf ? pdf.url + (fitWidth ? '#view=FitH' : '') : undefined} title={title}/>;
}

export function ScrollablePdfPreview({ blob, title }: { blob?: Blob; title?: string }) {
  const pages = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ blob: Blob; failed: boolean }>();
  const loading = !blob || result?.blob !== blob;
  const failed = !loading && result.failed;

  useEffect(() => {
    const container = pages.current;
    const renderer = loadRenderer();
    if (!container || !blob) {
      // Warm the PDF renderer while the viewer is still fetching or building the file.
      void renderer.catch(() => {});
      return;
    }

    let active = true;
    let documentTask: PDFDocumentLoadingTask | undefined;
    let pageTask: RenderTask | undefined;
    async function renderPages(container: HTMLDivElement, blob: Blob) {
      const [[pdfjs, worker], data] = await Promise.all([renderer, blob.arrayBuffer()]);
      if (!active) return;
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      documentTask = pdfjs.getDocument({ data, useWasm: false });
      const pdf = await documentTask.promise;

      for (let number = 1; active && number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        if (!active) return;
        const width = Math.min(container.clientWidth * Math.min(window.devicePixelRatio, 2), 1200);
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.setAttribute('aria-hidden', 'true');
        pageTask = page.render({ canvas, viewport });
        await pageTask.promise;
        if (!active) return;
        page.cleanup();

        const figure = document.createElement('figure');
        const caption = document.createElement('figcaption');
        caption.textContent = `Page ${number} of ${pdf.numPages}`;
        figure.appendChild(canvas);
        figure.appendChild(caption);
        container.appendChild(figure);
        if (number === 1) setResult({ blob, failed: false });
      }
    }

    void renderPages(container, blob).catch(() => {
      if (active) setResult({ blob, failed: true });
    });

    return () => {
      active = false;
      pageTask?.cancel();
      void documentTask?.destroy().catch(() => {});
      container.replaceChildren();
    };
  }, [blob]);

  return <div className="pdf-preview" title={title}>
    <div className="pdf-preview-scroll" role="region" aria-label="PDF pages" aria-busy={loading} tabIndex={0}>
      <div className="pdf-preview-pages" ref={pages}/>
      {failed && <p className="error" role="alert">Some pages could not be displayed. Open the PDF in a new tab to view the full document.</p>}
    </div>
    {loading && <LoadingIndicator className="pdf-loading" label="Loading PDF preview"/>}
  </div>;
}
