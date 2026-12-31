import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHoverOpenTimer, HOVER_OPEN_DELAY_MS } from "./hover-open-timer";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup() {
  const open = vi.fn();
  const reevaluate = vi.fn();
  const timer = createHoverOpenTimer({ open, reevaluate });
  return { open, reevaluate, timer };
}

describe("hover open timer", () => {
  it("opens the tab after 600 ms", () => {
    const { open, timer } = setup();

    timer.hover("tab-2");
    vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS - 1);
    expect(open).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(open).toHaveBeenCalledWith("tab-2");
  });

  it("restarts the wait when the hovered tab changes", () => {
    const { open, timer } = setup();

    timer.hover("tab-2");
    vi.advanceTimersByTime(400);
    timer.hover("tab-3");
    vi.advanceTimersByTime(400);
    expect(open).not.toHaveBeenCalled();

    vi.advanceTimersByTime(200);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith("tab-3");
  });

  it("keeps the first wait while the pointer stays on the same tab", () => {
    const { open, timer } = setup();

    timer.hover("tab-2");
    vi.advanceTimersByTime(300);
    timer.hover("tab-2");
    vi.advanceTimersByTime(300);

    expect(open).toHaveBeenCalledWith("tab-2");
  });

  it("opens once per stay, even when the pointer keeps moving over the tab", () => {
    const { open, timer } = setup();

    timer.hover("tab-2");
    vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS);
    timer.hover("tab-2");
    vi.advanceTimersByTime(5000);

    expect(open).toHaveBeenCalledTimes(1);
  });

  it("starts a new wait after the pointer left the tab", () => {
    const { open, timer } = setup();

    timer.hover("tab-2");
    vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS);
    timer.hover(null);
    timer.hover("tab-2");
    vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS);

    expect(open).toHaveBeenCalledTimes(2);
  });

  it("cancels a pending open when the pointer leaves the tab", () => {
    const { open, timer } = setup();

    timer.hover("tab-2");
    timer.hover(null);
    vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS * 2);

    expect(open).not.toHaveBeenCalled();
  });

  it("cancels a pending open when the drag ends", () => {
    const { open, timer } = setup();

    timer.hover("tab-2");
    vi.advanceTimersByTime(300);
    timer.cancel();
    vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS * 2);

    expect(open).not.toHaveBeenCalled();
  });

  it("evaluates the target again right after the tab opened", () => {
    const { reevaluate, timer } = setup();

    timer.hover("tab-2");
    vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS);
    expect(reevaluate).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(reevaluate).toHaveBeenCalledTimes(1);
  });

  it("does not evaluate again when the drag ends right after the tab opened", () => {
    const { reevaluate, timer } = setup();

    timer.hover("tab-2");
    vi.advanceTimersByTime(HOVER_OPEN_DELAY_MS);
    timer.cancel();
    vi.advanceTimersByTime(1);

    expect(reevaluate).not.toHaveBeenCalled();
  });
});
