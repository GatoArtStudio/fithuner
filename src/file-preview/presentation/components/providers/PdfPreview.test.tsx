import { act, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PreviewTarget } from "../../../domain/entities/preview";
import { renderWithPreview } from "../test-support";

const pdfjs = vi.hoisted(() => ({ getDocument: vi.fn() }));

vi.mock("../../rendering/load-pdfjs", () => ({ loadPdfjs: () => Promise.resolve(pdfjs) }));

import PdfPreview from "./PdfPreview";

const target: PreviewTarget = { path: "/files/manual.pdf", name: "manual.pdf", kind: "file", sizeInBytes: 10, modifiedAtMillis: null };

function createLoadingTask() {
  let isDestroyed = false;
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 140 * scale }),
    render: vi.fn(() => ({ cancel: vi.fn(), promise: Promise.resolve() })),
  };
  const document = {
    numPages: 1,
    getPage: vi.fn(() => {
      if (isDestroyed) throw new TypeError("null is not an object (evaluating 'this.messageHandler.sendWithPromise')");
      return Promise.resolve(page);
    }),
  };
  const destroy = vi.fn(async () => {
    isDestroyed = true;
  });
  return { promise: Promise.resolve(document), destroy, page, document };
}

describe("PdfPreview document lifetime", () => {
  let tasks: ReturnType<typeof createLoadingTask>[];

  beforeEach(() => {
    tasks = [];
    pdfjs.getDocument.mockImplementation(() => {
      const task = createLoadingTask();
      tasks.push(task);
      return task;
    });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) })));
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(private readonly notify: (entries: { isIntersecting: boolean }[]) => void) {}
        observe() {
          queueMicrotask(() => act(() => this.notify([{ isIntersecting: true }])));
        }
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("never asks a destroyed document for a page when React remounts the preview", async () => {
    await renderWithPreview(
      <StrictMode>
        <PdfPreview target={target} variant="panel" onOpenExternally={vi.fn()} />
      </StrictMode>,
    );

    expect(await screen.findByLabelText("Page 1")).toBeTruthy();
    await waitFor(() => expect(tasks[tasks.length - 1].page.render).toHaveBeenCalled());
  });

  it("destroys the document when the preview goes away", async () => {
    const { unmount } = await renderWithPreview(<PdfPreview target={target} variant="panel" onOpenExternally={vi.fn()} />);
    await screen.findByLabelText("Page 1");

    unmount();

    expect(tasks).toHaveLength(1);
    expect(tasks[0].destroy).toHaveBeenCalledTimes(1);
  });
});
