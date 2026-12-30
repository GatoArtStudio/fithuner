/** Some web engines (WebKitGTK) cannot stream media from the asset protocol; once seen, later players skip that attempt. */
let assetStreamingUnsupported = false;

/** WebKitGTK identifies as Linux + AppleWebKit; Chrome, Edge and Android WebViews also match those, so they are excluded. */
export function isWebKitGtkUserAgent(userAgent: string): boolean {
  return (
    userAgent.includes("Linux") &&
    userAgent.includes("AppleWebKit") &&
    !userAgent.includes("Android") &&
    !userAgent.includes("Chrome")
  );
}

export function isAssetStreamingUnsupported(): boolean {
  return assetStreamingUnsupported || isWebKitGtkUserAgent(navigator.userAgent);
}

export function markAssetStreamingUnsupported(): void {
  assetStreamingUnsupported = true;
}

export function resetAssetStreamingSupport(): void {
  assetStreamingUnsupported = false;
}
