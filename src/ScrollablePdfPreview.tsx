import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';

export type PdfPreviewSource = { url: string; blob: Blob };

export function ScrollablePdfPreview({ blob }: { blob: Blob }) {
  const pages = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = pages.current;
    if (!container) return;

    let active = true;
    let documentTask: PDFDocumentLoadingTask | undefined;
    let pageTask: RenderTask | undefined;
    setLoading(true);
    setFailed(false);

    async function renderPages(container: HTMLDivElement) {
      const [pdfjs, worker, data] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
        blob.arrayBuffer(),
      ]);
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
        if (number === 1) setLoading(false);
      }
    }

    void renderPages(container).catch(() => {
      if (active) {
        setLoading(false);
        setFailed(true);
      }
    });

    return () => {
      active = false;
      pageTask?.cancel();
      void documentTask?.destroy().catch(() => {});
      container.replaceChildren();
    };
  }, [blob]);

  return <div className="pdf-preview-scroll" role="region" aria-label="PDF pages" tabIndex={0}>
    {loading && <p className="offer-preview-progress" role="status"><span className="offer-preview-spinner" aria-hidden="true"/>Loading PDF preview</p>}
    <div className="pdf-preview-pages" ref={pages}/>
    {failed && <p className="error" role="alert">Some pages could not be displayed. Open the PDF in a new tab to view the full document.</p>}
  </div>;
}
