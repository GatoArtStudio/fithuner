import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDebouncedValue } from "./useDebouncedValue";
import { usePreviewResource } from "./usePreviewResource";

describe("usePreviewResource", () => {
  it("is idle without a key", () => {
    const { result } = renderHook(() => usePreviewResource(null, vi.fn()));

    expect(result.current).toEqual({ status: "idle" });
  });

  it("loads the resource and exposes it", async () => {
    const { result } = renderHook(() => usePreviewResource("a", async () => "content"));

    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current).toEqual({ status: "ready", data: "content" }));
  });

  it("reports failures with their message", async () => {
    const { result } = renderHook(() =>
      usePreviewResource("a", () => Promise.reject({ kind: "notFound", message: "It vanished" })),
    );

    await waitFor(() => expect(result.current).toEqual({ status: "error", message: "It vanished" }));
  });

  it("ignores a slow response for a key that is no longer current", async () => {
    let resolveSlow: (value: string) => void = () => {};
    const loaders: Record<string, () => Promise<string>> = {
      slow: () => new Promise((resolve) => (resolveSlow = resolve)),
      fast: async () => "fast result",
    };
    const { result, rerender } = renderHook(({ key }) => usePreviewResource(key, loaders[key]), {
      initialProps: { key: "slow" },
    });

    rerender({ key: "fast" });
    await waitFor(() => expect(result.current).toEqual({ status: "ready", data: "fast result" }));
    await act(async () => resolveSlow("slow result"));

    expect(result.current).toEqual({ status: "ready", data: "fast result" });
  });
});

describe("useDebouncedValue", () => {
  it("only propagates the last value after the delay", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 150), {
      initialProps: { value: "a" },
    });

    rerender({ value: "b" });
    rerender({ value: "c" });
    expect(result.current).toBe("a");

    act(() => vi.advanceTimersByTime(150));
    expect(result.current).toBe("c");
    vi.useRealTimers();
  });
});

describe("usePreviewResource with a delay", () => {
  it("loads nothing for keys that change inside the delay, and loads only the one that stays", async () => {
    const load = vi.fn(async (key: string) => `content of ${key}`);
    const { result, rerender } = renderHook(
      ({ key }: { key: string }) => usePreviewResource(key, () => load(key), { delayMillis: 40 }),
      { initialProps: { key: "a" } },
    );

    rerender({ key: "b" });
    rerender({ key: "c" });

    await waitFor(() => expect(result.current).toEqual({ status: "ready", data: "content of c" }));
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith("c");
  });

  it("does not load at all when the component goes away inside the delay", async () => {
    const load = vi.fn(async () => "content");
    const { unmount } = renderHook(() => usePreviewResource("a", load, { delayMillis: 40 }));

    unmount();
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(load).not.toHaveBeenCalled();
  });
});

describe("usePreviewResource disposal", () => {
  it("disposes a value that arrives after its key has gone stale", async () => {
    let resolveSlow: (value: string) => void = () => {};
    const dispose = vi.fn();
    const { rerender } = renderHook(
      ({ key }: { key: string }) =>
        usePreviewResource(key, () => (key === "a" ? new Promise<string>((resolve) => (resolveSlow = resolve)) : Promise.resolve("b")), {
          dispose,
        }),
      { initialProps: { key: "a" } },
    );

    rerender({ key: "b" });
    await act(async () => resolveSlow("late a"));

    expect(dispose).toHaveBeenCalledWith("late a");
  });

  it("disposes the shown value when the key changes, and when the component goes away", async () => {
    const dispose = vi.fn();
    const { result, rerender, unmount } = renderHook(
      ({ key }: { key: string }) => usePreviewResource(key, async () => `value of ${key}`, { dispose }),
      { initialProps: { key: "a" } },
    );
    await waitFor(() => expect(result.current).toEqual({ status: "ready", data: "value of a" }));

    rerender({ key: "b" });
    expect(dispose).toHaveBeenCalledWith("value of a");

    await waitFor(() => expect(result.current).toEqual({ status: "ready", data: "value of b" }));
    unmount();
    expect(dispose).toHaveBeenLastCalledWith("value of b");
  });

  it("disposes nothing that was never shown", () => {
    const dispose = vi.fn();
    const { unmount } = renderHook(() => usePreviewResource("a", () => new Promise<string>(() => {}), { dispose }));

    unmount();

    expect(dispose).not.toHaveBeenCalled();
  });
});
