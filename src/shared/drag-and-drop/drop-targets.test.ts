import { afterEach, describe, expect, it, vi } from "vitest";
import { findDropTargetAt, findTabIdAt, highlightDropTarget, isDropBlockedAt } from "./drop-targets";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("drop targets", () => {
  it("finds the closest ancestor that declares a drop path", () => {
    document.body.innerHTML = '<div data-drop-path="/docs"><span id="inner">x</span></div>';
    document.elementFromPoint = vi.fn(() => document.getElementById("inner"));

    expect(findDropTargetAt(10, 10)).toBe("/docs");
  });

  it("returns null over elements that are not drop targets", () => {
    document.body.innerHTML = '<div id="plain"></div>';
    document.elementFromPoint = vi.fn(() => document.getElementById("plain"));

    expect(findDropTargetAt(10, 10)).toBeNull();
  });

  it("reports a blocked area for the elements inside it and nothing else", () => {
    document.body.innerHTML = '<section data-drop-blocked="true"><span id="inner">x</span></section><div id="plain"></div>';
    document.elementFromPoint = vi.fn(() => document.getElementById("inner"));
    expect(isDropBlockedAt(10, 10)).toBe(true);

    document.elementFromPoint = vi.fn(() => document.getElementById("plain"));
    expect(isDropBlockedAt(10, 10)).toBe(false);
  });

  it("highlights only the targets for the given path and clears previous highlights", () => {
    document.body.innerHTML =
      '<div id="a" data-drop-path="/a"></div><div id="b" data-drop-path="/b"></div>';

    highlightDropTarget("/a");
    expect(document.getElementById("a")?.getAttribute("data-drop-hover")).toBe("true");

    highlightDropTarget("/b");
    expect(document.getElementById("a")?.hasAttribute("data-drop-hover")).toBe(false);
    expect(document.getElementById("b")?.getAttribute("data-drop-hover")).toBe("true");

    highlightDropTarget(null);
    expect(document.querySelectorAll("[data-drop-hover]").length).toBe(0);
  });
});

describe("nearest drop marker", () => {
  it("lets a tab inside a blocked area accept drops for its own folder", () => {
    document.body.innerHTML =
      '<section data-drop-blocked="true"><div data-tab-id="tab-2" data-drop-path="/docs"><span id="inner">x</span></div></section>';
    document.elementFromPoint = vi.fn(() => document.getElementById("inner"));

    expect(findDropTargetAt(10, 10)).toBe("/docs");
    expect(isDropBlockedAt(10, 10)).toBe(false);
  });

  it("refuses a blocked tab even inside a folder area, without falling back to that folder", () => {
    document.body.innerHTML =
      '<div data-drop-path="/current"><div data-tab-id="tab-2" data-drop-blocked="true"><span id="inner">x</span></div></div>';
    document.elementFromPoint = vi.fn(() => document.getElementById("inner"));

    expect(findDropTargetAt(10, 10)).toBeNull();
    expect(isDropBlockedAt(10, 10)).toBe(true);
  });

  it("finds the tab under a point", () => {
    document.body.innerHTML = '<div data-tab-id="tab-2"><span id="inner">x</span></div><div id="plain"></div>';
    document.elementFromPoint = vi.fn(() => document.getElementById("inner"));
    expect(findTabIdAt(10, 10)).toBe("tab-2");

    document.elementFromPoint = vi.fn(() => document.getElementById("plain"));
    expect(findTabIdAt(10, 10)).toBeNull();
  });
});
