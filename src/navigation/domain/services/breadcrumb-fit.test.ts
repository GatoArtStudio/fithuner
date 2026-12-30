import { describe, expect, it } from "vitest";
import { firstVisibleBreadcrumbIndex } from "./breadcrumb-fit";

const ELLIPSIS_WIDTH = 20;

describe("firstVisibleBreadcrumbIndex", () => {
  it("shows every breadcrumb when they fit", () => {
    expect(firstVisibleBreadcrumbIndex([50, 40, 40], ELLIPSIS_WIDTH, 130)).toBe(0);
  });

  it("hides the first breadcrumbs behind the ellipsis when they do not fit", () => {
    // Showing all needs 130; showing from index 1 needs 20 + 80 = 100; from index 2 needs 20 + 40 = 60.
    expect(firstVisibleBreadcrumbIndex([50, 40, 40], ELLIPSIS_WIDTH, 120)).toBe(1);
    expect(firstVisibleBreadcrumbIndex([50, 40, 40], ELLIPSIS_WIDTH, 70)).toBe(2);
  });

  it("always keeps the last breadcrumb, even when it alone does not fit", () => {
    expect(firstVisibleBreadcrumbIndex([50, 40, 400], ELLIPSIS_WIDTH, 30)).toBe(2);
  });

  it("does not count the ellipsis when nothing is hidden", () => {
    expect(firstVisibleBreadcrumbIndex([50, 40], ELLIPSIS_WIDTH, 90)).toBe(0);
  });

  it("returns 0 when nothing has been measured yet", () => {
    expect(firstVisibleBreadcrumbIndex([], ELLIPSIS_WIDTH, 0)).toBe(0);
  });
});
