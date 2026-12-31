import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TextPreviewResult } from "../../application/ports/preview-gateway";
import type { PreviewTarget } from "../../domain/entities/preview";
import { PreviewBody } from "./PreviewBody";
import { createFakeGateway, renderWithPreview } from "./test-support";

const MB = 1024 * 1024;
const SERVER_FOLDER = "remote://abc/var/www";

function serverFile(name: string, sizeInBytes = 100): PreviewTarget {
  return { path: `${SERVER_FOLDER}/${name}`, name, kind: "file", sizeInBytes, modifiedAtMillis: null };
}

function text(content: string): TextPreviewResult {
  return { content, isTruncated: false, totalBytes: content.length };
}

function deferred<Value>() {
  let resolve: (value: Value) => void = () => undefined;
  const promise = new Promise<Value>((resolver) => {
    resolve = resolver;
  });
  return { promise, resolve };
}

/** Moves through the given server files one button press at a time, like the arrow keys do. */
function Browser({ names, onOpen = vi.fn() }: { names: string[]; onOpen?: (path: string) => void }) {
  const [index, setIndex] = useState(0);
  const name = names[index] ?? names[0] ?? "";
  return (
    <>
      <button type="button" onClick={() => setIndex((current) => Math.min(current + 1, names.length - 1))}>
        Next file
      </button>
      <PreviewBody target={serverFile(name)} variant="panel" onOpenExternally={onOpen} />
    </>
  );
}

let urlCount = 0;
const createObjectURL = vi.fn<(blob: Blob) => string>(() => `blob:server-${++urlCount}`);
const revokeObjectURL = vi.fn();

beforeEach(() => {
  urlCount = 0;
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
});

afterEach(() => {
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
});

describe("previews of text on a server", () => {
  it("shows the content read from the server", async () => {
    const gateway = createFakeGateway({ readText: vi.fn().mockResolvedValue(text("<h1>Hello</h1>")) });
    await renderWithPreview(<Browser names={["index.html"]} />, { gateway });

    expect(await screen.findByText("<h1>Hello</h1>")).toBeTruthy();
    expect(gateway.readText).toHaveBeenCalledWith(`${SERVER_FOLDER}/index.html`, expect.any(Number));
  });

  it("drops a late answer for a file that is no longer selected", async () => {
    const slow = deferred<TextPreviewResult | null>();
    const gateway = createFakeGateway({
      readText: vi.fn((path: string) => (path.endsWith("a.txt") ? slow.promise : Promise.resolve(text("B content")))),
    });
    await renderWithPreview(<Browser names={["a.txt", "b.txt"]} />, { gateway });

    await waitFor(() => expect(gateway.readText).toHaveBeenCalledWith(`${SERVER_FOLDER}/a.txt`, expect.any(Number)));
    fireEvent.click(screen.getByRole("button", { name: "Next file" }));
    expect(await screen.findByText("B content")).toBeTruthy();

    await act(async () => slow.resolve(text("A content")));

    expect(screen.queryByText("A content")).toBeNull();
    expect(screen.getByText("B content")).toBeTruthy();
  });

  it("does not start a download for each file passed with the arrow keys", async () => {
    const gateway = createFakeGateway({ readText: vi.fn().mockResolvedValue(text("last")) });
    await renderWithPreview(<Browser names={["a.txt", "b.txt", "c.txt", "d.txt"]} />, { gateway });

    fireEvent.click(screen.getByRole("button", { name: "Next file" }));
    fireEvent.click(screen.getByRole("button", { name: "Next file" }));
    fireEvent.click(screen.getByRole("button", { name: "Next file" }));

    expect(await screen.findByText("last")).toBeTruthy();
    expect(gateway.readText).toHaveBeenCalledTimes(1);
    expect(gateway.readText).toHaveBeenCalledWith(`${SERVER_FOLDER}/d.txt`, expect.any(Number));
  });

  it("says that a file is empty when the server returns nothing", async () => {
    const gateway = createFakeGateway({ readText: vi.fn().mockResolvedValue(text("")) });
    await renderWithPreview(<Browser names={["empty.txt"]} />, { gateway });

    expect(await screen.findByText("This file is empty.")).toBeTruthy();
  });

  it("names a type whose provider is turned off, and offers Open", async () => {
    const gateway = createFakeGateway();
    const onOpen = vi.fn();
    await renderWithPreview(<Browser names={["README.md"]} onOpen={onOpen} />, {
      gateway,
      settings: { preview: { providers: { markdown: { enabled: false } } } },
    });

    expect(screen.getByText("Preview is turned off for Markdown files")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(`${SERVER_FOLDER}/README.md`);
    expect(gateway.readText).not.toHaveBeenCalled();
  });
});

describe("previews of images on a server", () => {
  it("shows the image from a blob URL, never from the asset protocol", async () => {
    const gateway = createFakeGateway({ readImage: vi.fn().mockResolvedValue(new ArrayBuffer(8)) });
    await renderWithPreview(<Browser names={["photo.png"]} />, { gateway });

    const image = await screen.findByRole("img", { name: "photo.png" });
    expect(image.getAttribute("src")).toBe("blob:server-1");
    expect(image.getAttribute("src")).not.toContain("asset");
    expect(gateway.readImage).toHaveBeenCalledWith(`${SERVER_FOLDER}/photo.png`);
    expect(createObjectURL.mock.calls[0]?.[0].type).toBe("image/png");
  });

  it("revokes the blob URL when another file is selected", async () => {
    const gateway = createFakeGateway({ readImage: vi.fn().mockResolvedValue(new ArrayBuffer(8)) });
    await renderWithPreview(<Browser names={["one.png", "two.gif"]} />, { gateway });
    await screen.findByRole("img", { name: "one.png" });

    fireEvent.click(screen.getByRole("button", { name: "Next file" }));

    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:server-1"));
    expect(await screen.findByRole("img", { name: "two.gif" })).toBeTruthy();
  });

  it("does not download an image over the server limit, and offers Open", async () => {
    const gateway = createFakeGateway();
    const onOpen = vi.fn();
    await renderWithPreview(
      <PreviewBody target={{ ...serverFile("huge.png"), sizeInBytes: 21 * MB }} variant="panel" onOpenExternally={onOpen} />,
      { gateway },
    );

    expect(screen.getByText("This image is too large to preview")).toBeTruthy();
    expect(gateway.readImage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith(`${SERVER_FOLDER}/huge.png`);
  });

  it("says when an image cannot be read from the server", async () => {
    const gateway = createFakeGateway({
      readImage: vi.fn().mockRejectedValue({ kind: "permissionDenied", message: "Permission denied" }),
    });
    await renderWithPreview(<Browser names={["locked.png"]} />, { gateway });

    expect(await screen.findByText("This image cannot be previewed")).toBeTruthy();
    expect(screen.getByText("Permission denied")).toBeTruthy();
  });
});

describe("files on a server that are only named", () => {
  it.each([
    ["clip.mp4", "No preview for video files on a server"],
    ["song.mp3", "No preview for audio files on a server"],
    ["report.pdf", "No preview for PDF files on a server"],
    ["archive.zip", "No preview for this type of file on a server"],
  ])("does not download %s", async (name, title) => {
    const gateway = createFakeGateway();
    await renderWithPreview(<Browser names={[name]} />, { gateway });

    expect(screen.getByText(title)).toBeTruthy();
    expect(gateway.readText).not.toHaveBeenCalled();
    expect(gateway.readImage).not.toHaveBeenCalled();
    expect(gateway.summarizeFolder).not.toHaveBeenCalled();
  });

  it("never says that previews are unavailable on servers", async () => {
    await renderWithPreview(<Browser names={["clip.mp4"]} />);

    expect(screen.queryByText(/not available on servers/)).toBeNull();
  });

  it("shows nothing but the header for a folder on a server", async () => {
    const gateway = createFakeGateway();
    await renderWithPreview(
      <PreviewBody
        target={{ path: `${SERVER_FOLDER}/assets`, name: "assets", kind: "directory", sizeInBytes: 0, modifiedAtMillis: null }}
        variant="panel"
        onOpenExternally={vi.fn()}
      />,
      { gateway },
    );

    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
    expect(gateway.summarizeFolder).not.toHaveBeenCalled();
    expect(gateway.readText).not.toHaveBeenCalled();
  });
});
