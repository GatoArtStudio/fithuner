import { StrictMode, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMediaMemoryCopy } from "./useMediaMemoryCopy";

const SOURCE_URL = "asset:///files/clip.mp4";
const OTHER_SOURCE_URL = "asset:///files/other.mp4";

interface PendingRequest {
  url: string;
  signal: AbortSignal;
  respond: (response: { ok: boolean; status: number; blob: () => Promise<Blob> }) => void;
}

/** A fetch that honors its signal like the browser does, and lets the test decide when each response arrives. */
function controlledFetch() {
  const requests: PendingRequest[] = [];
  const fetchMock = vi.fn(
    (url: string, init: { signal: AbortSignal }) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        requests.push({ url, signal: init.signal, respond: resolve });
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, requests };
}

function okResponse(content: string) {
  return { ok: true, status: 200, blob: async () => new Blob([content]) };
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:memory-copy");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => vi.unstubAllGlobals());

describe("useMediaMemoryCopy", () => {
  it("is idle without a source", () => {
    controlledFetch();

    const { result } = renderHook(() => useMediaMemoryCopy(null));

    expect(result.current).toEqual({ status: "idle" });
  });

  it("copies the media and exposes the object url", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okResponse("data")));

    const { result } = renderHook(() => useMediaMemoryCopy(SOURCE_URL));

    expect(result.current).toEqual({ status: "loading" });
    await waitFor(() => expect(result.current).toEqual({ status: "ready", url: "blob:memory-copy" }));
  });

  it("reports a file that cannot be read with its HTTP status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));

    const { result } = renderHook(() => useMediaMemoryCopy(SOURCE_URL));

    await waitFor(() =>
      expect(result.current).toEqual({ status: "error", message: "The file could not be read (HTTP 403)" }),
    );
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("aborts the request on unmount without reporting an error", async () => {
    const { fetchMock, requests } = controlledFetch();
    const { unmount } = renderHook(() => useMediaMemoryCopy(SOURCE_URL));

    unmount();

    expect(fetchMock).toHaveBeenCalledWith(SOURCE_URL, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(requests[0].signal.aborted).toBe(true);
  });

  it("creates no object url when the response arrives after unmount", async () => {
    const { requests } = controlledFetch();
    const { unmount } = renderHook(() => useMediaMemoryCopy(SOURCE_URL));

    unmount();
    await act(async () => requests[0].respond(okResponse("late")));

    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("revokes the object url on unmount", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okResponse("data")));
    const { result, unmount } = renderHook(() => useMediaMemoryCopy(SOURCE_URL));
    await waitFor(() => expect(result.current.status).toBe("ready"));

    unmount();

    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:memory-copy");
  });

  it("never exposes the previous file's url after the source changes", async () => {
    const { requests } = controlledFetch();
    const { result, rerender } = renderHook(({ sourceUrl }) => useMediaMemoryCopy(sourceUrl), {
      initialProps: { sourceUrl: SOURCE_URL },
    });
    await act(async () => requests[0].respond(okResponse("first")));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    vi.mocked(URL.createObjectURL).mockReturnValue("blob:other-copy");

    rerender({ sourceUrl: OTHER_SOURCE_URL });

    expect(result.current).toEqual({ status: "loading" });
    await act(async () => requests[1].respond(okResponse("second")));
    await waitFor(() => expect(result.current).toEqual({ status: "ready", url: "blob:other-copy" }));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:memory-copy");
  });

  it("does not report the aborted request of a previous source as an error", async () => {
    const { requests } = controlledFetch();
    const { result, rerender } = renderHook(({ sourceUrl }) => useMediaMemoryCopy(sourceUrl), {
      initialProps: { sourceUrl: SOURCE_URL },
    });

    rerender({ sourceUrl: OTHER_SOURCE_URL });

    expect(requests[0].signal.aborted).toBe(true);
    expect(result.current).toEqual({ status: "loading" });
  });

  it("copies the media once under StrictMode double effects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(okResponse("data")));
    const strictWrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;

    const { result } = renderHook(() => useMediaMemoryCopy(SOURCE_URL), { wrapper: strictWrapper });

    await waitFor(() => expect(result.current).toEqual({ status: "ready", url: "blob:memory-copy" }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });
});
