/**
 * Index of the first breadcrumb to show when the ones before it sit behind an ellipsis button.
 * Each width includes the separator in front of its breadcrumb. The last breadcrumb is always shown.
 */
export function firstVisibleBreadcrumbIndex(
  breadcrumbWidths: number[],
  ellipsisWidth: number,
  availableWidth: number,
): number {
  const lastIndex = Math.max(0, breadcrumbWidths.length - 1);

  for (let start = 0; start < lastIndex; start++) {
    const visibleWidth = breadcrumbWidths.slice(start).reduce((sum, width) => sum + width, 0);
    const totalWidth = start === 0 ? visibleWidth : visibleWidth + ellipsisWidth;
    if (totalWidth <= availableWidth) return start;
  }
  return lastIndex;
}
