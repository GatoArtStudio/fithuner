import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useState } from "react";
import { loadPdfjs } from "../rendering/load-pdfjs";

type PdfDocumentState =
  | { status: "loading" }
  | { status: "ready"; document: PDFDocumentProxy }
  | { status: "error"; message: string };

const LOADING: PdfDocumentState = { status: "loading" };

/** Loads and destroys the document in the same effect, so a remounted preview never gets a destroyed one. */
export function usePdfDocument(url: string): PdfDocumentState {
  const [state, setState] = useState<PdfDocumentState>(LOADING);

  useEffect(() => {
    let isStale = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;

    async function load() {
      const [pdfjs, response] = await Promise.all([loadPdfjs(), fetch(url)]);
      if (!response.ok) throw new Error("The PDF could not be read");
      const data = new Uint8Array(await response.arrayBuffer());
      if (isStale) return;
      loadingTask = pdfjs.getDocument({ data });
      const document = await loadingTask.promise;
      if (!isStale) setState({ status: "ready", document });
    }

    load().catch((failure: unknown) => {
      if (isStale) return;
      setState({ status: "error", message: failure instanceof Error ? failure.message : "Could not load the preview" });
    });

    return () => {
      isStale = true;
      void loadingTask?.destroy();
      setState(LOADING);
    };
  }, [url]);

  return state;
}
