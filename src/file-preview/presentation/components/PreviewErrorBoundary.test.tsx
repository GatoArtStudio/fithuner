import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreviewErrorBoundary } from "./PreviewErrorBoundary";

function BrokenPreview(): never {
  throw new Error("broken preview");
}

afterEach(() => vi.restoreAllMocks());

describe("PreviewErrorBoundary", () => {
  it("keeps the rest of the window alive when a preview fails", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <>
        <p>File list</p>
        <PreviewErrorBoundary fallback={<p>Fallback</p>}>
          <BrokenPreview />
        </PreviewErrorBoundary>
      </>,
    );

    expect(screen.getByText("File list")).toBeTruthy();
    expect(screen.getByText("Fallback")).toBeTruthy();
  });

  it("shows the preview when nothing fails", () => {
    render(<PreviewErrorBoundary fallback={<p>Fallback</p>}>Preview</PreviewErrorBoundary>);

    expect(screen.getByText("Preview")).toBeTruthy();
    expect(screen.queryByText("Fallback")).toBeNull();
  });
});
