import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { PreviewTarget } from "../../../domain/entities/preview";
import { resetAssetStreamingSupport } from "../../rendering/media-streaming-support";
import { MEDIA_MEMORY_FALLBACK_LIMIT_BYTES, MediaPreview } from "./MediaPreview";
import { renderWithPreview } from "../test-support";

const clip: PreviewTarget = { path: "/files/clip.mp4", name: "clip.mp4", kind: "file", sizeInBytes: 1024, modifiedAtMillis: null };
const CLIP_ASSET_URL = "asset:///files/clip.mp4";
const CHROME_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const WEBKITGTK_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/60.5 Safari/605.1.15";

let userAgentSpy: MockInstance<() => string>;

function renderMedia(media: "audio" | "video", { target = clip, onOpenExternally = vi.fn() } = {}) {
  return renderWithPreview(
    <MediaPreview target={target} variant="panel" media={media} onOpenExternally={onOpenExternally} />,
  );
}

function player(media: "audio" | "video" = "video") {
  return document.querySelector(media) as HTMLMediaElement | null;
}

beforeEach(() => {
  resetAssetStreamingSupport();
  userAgentSpy = vi.spyOn(navigator, "userAgent", "get").mockReturnValue(CHROME_USER_AGENT);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, blob: async () => new Blob(["data"]) }));
  URL.createObjectURL = vi.fn(() => "blob:memory-copy");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  userAgentSpy.mockRestore();
  vi.unstubAllGlobals();
});

describe("MediaPreview", () => {
  it("does not create a media element until the user asks to play", async () => {
    await renderMedia("video");

    expect(player()).toBeNull();
    expect(screen.getByRole("button", { name: "Play video" })).toBeTruthy();
  });

  it("first tries to stream from the asset url with CORS", async () => {
    await renderMedia("video");

    fireEvent.click(screen.getByRole("button", { name: "Play video" }));

    expect(player()?.getAttribute("src")).toBe(CLIP_ASSET_URL);
    expect(player()?.getAttribute("crossorigin")).toBe("anonymous");
  });

  it("uses an audio element for audio files", async () => {
    await renderMedia("audio");

    fireEvent.click(screen.getByRole("button", { name: "Play audio" }));

    expect(player("audio")).not.toBeNull();
  });

  it("falls back to an in-memory copy when the engine cannot stream the asset url", async () => {
    await renderMedia("video");
    fireEvent.click(screen.getByRole("button", { name: "Play video" }));

    fireEvent.error(player() as HTMLMediaElement);

    await waitFor(() => expect(player()?.getAttribute("src")).toBe("blob:memory-copy"));
    expect(fetch).toHaveBeenCalledWith(CLIP_ASSET_URL, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("goes straight to the in-memory copy once streaming is known to fail", async () => {
    const first = await renderMedia("video");
    fireEvent.click(screen.getByRole("button", { name: "Play video" }));
    fireEvent.error(player() as HTMLMediaElement);
    await waitFor(() => expect(player()?.getAttribute("src")).toBe("blob:memory-copy"));
    first.unmount();

    await renderMedia("video");
    fireEvent.click(screen.getByRole("button", { name: "Play video" }));

    await waitFor(() => expect(player()?.getAttribute("src")).toBe("blob:memory-copy"));
    expect(player()?.hasAttribute("crossorigin")).toBe(false);
  });

  it("releases the in-memory copy when the preview goes away", async () => {
    const { unmount } = await renderMedia("video");
    fireEvent.click(screen.getByRole("button", { name: "Play video" }));
    fireEvent.error(player() as HTMLMediaElement);
    await waitFor(() => expect(player()?.getAttribute("src")).toBe("blob:memory-copy"));

    unmount();

    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:memory-copy");
  });

  it("retries a failing in-memory player once before explaining the failure", async () => {
    const onOpenExternally = vi.fn();
    await renderMedia("video", { onOpenExternally });
    fireEvent.click(screen.getByRole("button", { name: "Play video" }));
    fireEvent.error(player() as HTMLMediaElement);
    await waitFor(() => expect(player()?.getAttribute("src")).toBe("blob:memory-copy"));

    fireEvent.error(player() as HTMLMediaElement);
    await waitFor(() => expect(player()?.getAttribute("src")).toBe("blob:memory-copy"));
    expect(screen.queryByText(/GStreamer plugin/)).toBeNull();

    fireEvent.error(player() as HTMLMediaElement);
    fireEvent.click(await screen.findByRole("button", { name: "Open with default app" }));

    expect(screen.getByText(/GStreamer plugin/)).toBeTruthy();
    expect(onOpenExternally).toHaveBeenCalledWith("/files/clip.mp4");
  });

  it("reports a file that cannot be read for the in-memory copy", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));
    await renderMedia("video");
    fireEvent.click(screen.getByRole("button", { name: "Play video" }));

    fireEvent.error(player() as HTMLMediaElement);

    expect(await screen.findByText(/HTTP 403/)).toBeTruthy();
  });

  it("does not try to load huge files in memory", async () => {
    const hugeTarget = { ...clip, sizeInBytes: MEDIA_MEMORY_FALLBACK_LIMIT_BYTES + 1 };
    await renderMedia("video", { target: hugeTarget });
    fireEvent.click(screen.getByRole("button", { name: "Play video" }));

    fireEvent.error(player() as HTMLMediaElement);

    expect(await screen.findByText(/too large/)).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("MediaPreview on WebKitGTK", () => {
  beforeEach(() => {
    userAgentSpy.mockReturnValue(WEBKITGTK_USER_AGENT);
  });

  it("does not fetch the in-memory copy before the user presses Play", async () => {
    await renderMedia("video");

    expect(fetch).not.toHaveBeenCalled();
  });

  it("plays the in-memory copy from the first player and never the asset url", async () => {
    await renderMedia("video");

    fireEvent.click(screen.getByRole("button", { name: "Play video" }));

    await waitFor(() => expect(player()?.getAttribute("src")).toBe("blob:memory-copy"));
    expect(player()?.hasAttribute("crossorigin")).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(CLIP_ASSET_URL, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("replaces one spurious player error with a fresh element and shows no message", async () => {
    await renderMedia("video");
    fireEvent.click(screen.getByRole("button", { name: "Play video" }));
    await waitFor(() => expect(player()?.getAttribute("src")).toBe("blob:memory-copy"));
    const failingPlayer = player();

    fireEvent.error(failingPlayer as HTMLMediaElement);

    await waitFor(() => expect(player()).not.toBe(failingPlayer));
    expect(player()?.getAttribute("src")).toBe("blob:memory-copy");
    expect(screen.queryByText(/cannot be played here/)).toBeNull();
  });

  it("streams a file over the memory limit from the asset url without fetching it", async () => {
    const hugeTarget = { ...clip, sizeInBytes: MEDIA_MEMORY_FALLBACK_LIMIT_BYTES + 1 };
    await renderMedia("video", { target: hugeTarget });

    fireEvent.click(screen.getByRole("button", { name: "Play video" }));

    expect(player()?.getAttribute("src")).toBe(CLIP_ASSET_URL);
    expect(fetch).not.toHaveBeenCalled();
  });
});
