import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNavigationStore } from "../../../application/stores/navigation-store";
import { NavigationProvider } from "../../context/NavigationContext";
import { Breadcrumbs } from "./Breadcrumbs";

const BAR_WIDTH_PX = 300;
const CRUMB_WIDTH_PX = 50;
const LONG_PATH = "/a/b/c/d/e/f";

class ImmediateResizeObserver {
  constructor(private readonly callback: () => void) {}
  observe() {
    this.callback();
  }
  disconnect() {}
  unobserve() {}
}

function renderBreadcrumbs(currentPath: string) {
  const navigationStore = createNavigationStore({ openDirectory: vi.fn(async (path?: string) => path ?? null) });
  render(
    <NavigationProvider store={navigationStore}>
      <Breadcrumbs currentPath={currentPath} onStartEditing={vi.fn()} />
    </NavigationProvider>,
  );
}

describe("Breadcrumbs with a long path", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", ImmediateResizeObserver);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(BAR_WIDTH_PX);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function measure(this: HTMLElement) {
      return { width: this.tagName === "LI" ? CRUMB_WIDTH_PX : 0 } as DOMRect;
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("hides the first folders behind an ellipsis and keeps the end of the path", () => {
    renderBreadcrumbs(LONG_PATH);

    expect(screen.getByRole("button", { name: "Show the full path" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "a" })).toBeNull();
    expect(screen.getByRole("button", { name: "c" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "f" }).getAttribute("aria-current")).toBe("page");
  });

  it("shows every folder when the path fits", () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);

    renderBreadcrumbs(LONG_PATH);

    expect(screen.queryByRole("button", { name: "Show the full path" })).toBeNull();
    expect(screen.getByRole("button", { name: "a" })).toBeTruthy();
  });
});
