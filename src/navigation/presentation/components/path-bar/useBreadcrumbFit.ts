import { useEffect, useState } from "react";
import { firstVisibleBreadcrumbIndex } from "../../../domain/services/breadcrumb-fit";

/** The empty area at the right of the path bar. Must match `.emptyArea` in Breadcrumbs.module.css. */
const MIN_EMPTY_AREA_PX = 32;

interface Measurement {
  key: string;
  widths: number[];
}

function horizontalPaddingOf(element: HTMLElement): number {
  const style = getComputedStyle(element);
  return (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
}

/**
 * Finds how many breadcrumbs at the start of the path must be hidden so the end of the path fits.
 * A hidden copy of the breadcrumbs is measured, so the visible row can change without re-measuring.
 */
export function useBreadcrumbFit(measureKey: string) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [measureRow, setMeasureRow] = useState<HTMLElement | null>(null);
  const [availableWidth, setAvailableWidth] = useState<number | null>(null);
  const [measurement, setMeasurement] = useState<Measurement>({ key: "", widths: [] });

  useEffect(() => {
    if (!bar || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      setAvailableWidth(bar.clientWidth - horizontalPaddingOf(bar) - MIN_EMPTY_AREA_PX);
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, [bar]);

  useEffect(() => {
    if (!measureRow || typeof ResizeObserver === "undefined") return;
    const items = Array.from(measureRow.children);
    const observer = new ResizeObserver(() => {
      setMeasurement({ key: measureKey, widths: items.map((item) => item.getBoundingClientRect().width) });
    });
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [measureRow, measureKey]);

  const widths = measurement.key === measureKey ? measurement.widths : [];
  const [ellipsisWidth = 0, ...breadcrumbWidths] = widths;
  const firstVisibleIndex =
    availableWidth === null ? 0 : firstVisibleBreadcrumbIndex(breadcrumbWidths, ellipsisWidth, availableWidth);

  return { setBar, setMeasureRow, firstVisibleIndex };
}
