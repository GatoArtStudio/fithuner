import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import {
  isAssetStreamingUnsupported,
  isWebKitGtkUserAgent,
  markAssetStreamingUnsupported,
  resetAssetStreamingSupport,
} from "./media-streaming-support";

const WEBKITGTK_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/60.5 Safari/605.1.15";
const WINDOWS_WEBVIEW2_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0";
const MACOS_WKWEBVIEW_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_4) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const LINUX_CHROME_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const ANDROID_WEBVIEW_USER_AGENT =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36";

describe("isWebKitGtkUserAgent", () => {
  it("recognizes WebKitGTK on Linux", () => {
    expect(isWebKitGtkUserAgent(WEBKITGTK_USER_AGENT)).toBe(true);
  });

  it("does not match WebView2 or Chrome on Windows", () => {
    expect(isWebKitGtkUserAgent(WINDOWS_WEBVIEW2_USER_AGENT)).toBe(false);
  });

  it("does not match WKWebView on macOS", () => {
    expect(isWebKitGtkUserAgent(MACOS_WKWEBVIEW_USER_AGENT)).toBe(false);
  });

  it("does not match Chrome on Linux", () => {
    expect(isWebKitGtkUserAgent(LINUX_CHROME_USER_AGENT)).toBe(false);
  });

  it("does not match Android WebViews", () => {
    expect(isWebKitGtkUserAgent(ANDROID_WEBVIEW_USER_AGENT)).toBe(false);
  });
});

describe("isAssetStreamingUnsupported", () => {
  let userAgentSpy: MockInstance<() => string>;

  beforeEach(() => {
    resetAssetStreamingSupport();
    userAgentSpy = vi.spyOn(navigator, "userAgent", "get");
  });

  afterEach(() => userAgentSpy.mockRestore());

  it("is true from the start on WebKitGTK", () => {
    userAgentSpy.mockReturnValue(WEBKITGTK_USER_AGENT);

    expect(isAssetStreamingUnsupported()).toBe(true);
  });

  it("is false from the start on Windows, macOS and Android", () => {
    for (const userAgent of [WINDOWS_WEBVIEW2_USER_AGENT, MACOS_WKWEBVIEW_USER_AGENT, ANDROID_WEBVIEW_USER_AGENT]) {
      userAgentSpy.mockReturnValue(userAgent);

      expect(isAssetStreamingUnsupported()).toBe(false);
    }
  });

  it("becomes true once an engine failure is marked, and resets", () => {
    userAgentSpy.mockReturnValue(WINDOWS_WEBVIEW2_USER_AGENT);

    markAssetStreamingUnsupported();
    expect(isAssetStreamingUnsupported()).toBe(true);

    resetAssetStreamingSupport();
    expect(isAssetStreamingUnsupported()).toBe(false);
  });
});
