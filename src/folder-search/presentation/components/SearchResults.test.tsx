import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { match, renderWithSearch } from "./test-support";
import { SearchResults } from "./SearchResults";

vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 38,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, start: index * 38 })),
    scrollToIndex: vi.fn(),
  }),
}));

const matches = [
  match("Report 2024.pdf"),
  match("report-final.docx", { relativeFolder: "docs/q1" }),
  match("photos", { kind: "directory" }),
];

function renderResults({ selectedPaths = [] as string[], text = "report" } = {}) {
  const handlers = {
    onOpenMatch: vi.fn(),
    onShowInFolder: vi.fn(),
    onQuickLook: vi.fn(),
    onContextMenu: vi.fn(),
  };
  const rendered = renderWithSearch(<SearchResults {...handlers} />, { matches, text, selectedPaths });
  return { ...rendered, ...handlers, list: screen.getByRole("listbox", { name: "Search results" }) };
}

function rows() {
  return screen.getAllByRole("option");
}

describe("SearchResults", () => {
  it("lists the matches with their folder and highlights what matched", () => {
    renderResults();

    expect(rows()).toHaveLength(3);
    expect(screen.getByText("docs/q1")).toBeTruthy();
    expect(screen.getAllByText("Report", { selector: "mark" }).length).toBeGreaterThan(0);
  });

  it("selects nothing by default and marks the first row only as a suggestion", () => {
    const { store } = renderResults();

    expect(store.getState().selectedPaths).toEqual([]);
    expect(rows()[0].getAttribute("aria-selected")).toBe("false");
    expect(rows()[0].className).toContain("suggested");
  });

  it("selects one row on click and adds rows with Ctrl+click", () => {
    const { store } = renderResults();

    fireEvent.click(rows()[1]);
    fireEvent.click(rows()[2], { ctrlKey: true });

    expect(store.getState().selectedPaths).toEqual([matches[1].path, matches[2].path]);
    expect(rows()[1].getAttribute("aria-selected")).toBe("true");
  });

  it("selects the range from the anchor with Shift+click", () => {
    const { store } = renderResults({ selectedPaths: [matches[0].path] });

    fireEvent.click(rows()[2], { shiftKey: true });

    expect(store.getState().selectedPaths).toEqual([matches[0].path, matches[1].path, matches[2].path]);
  });

  it("selects the row on right click when it is not selected yet, and opens the menu for it", () => {
    const { store, onContextMenu } = renderResults({ selectedPaths: [matches[0].path] });

    fireEvent.contextMenu(rows()[1], { clientX: 5, clientY: 6 });

    expect(store.getState().selectedPaths).toEqual([matches[1].path]);
    expect(onContextMenu).toHaveBeenCalledWith(matches[1], { x: 5, y: 6 });
  });

  it("keeps a selection that already holds the right-clicked row", () => {
    const { store, onContextMenu } = renderResults({ selectedPaths: [matches[0].path, matches[1].path] });

    fireEvent.contextMenu(rows()[0], { clientX: 1, clientY: 1 });

    expect(store.getState().selectedPaths).toEqual([matches[0].path, matches[1].path]);
    expect(onContextMenu).toHaveBeenCalledOnce();
  });

  it("opens the menu for the cursor with the context menu key, and not for an empty area", () => {
    const { onContextMenu, list } = renderResults({ selectedPaths: [matches[2].path] });

    fireEvent.keyDown(list, { key: "ContextMenu" });
    fireEvent.contextMenu(list);

    expect(onContextMenu).toHaveBeenCalledTimes(1);
    expect(onContextMenu.mock.calls[0][0]).toEqual(matches[2]);
  });

  it("opens a result with double click and the cursor with Enter", () => {
    const { onOpenMatch, list } = renderResults({ selectedPaths: [matches[1].path] });

    fireEvent.doubleClick(rows()[2]);
    fireEvent.keyDown(list, { key: "Enter" });

    expect(onOpenMatch).toHaveBeenNthCalledWith(1, matches[2]);
    expect(onOpenMatch).toHaveBeenNthCalledWith(2, matches[1]);
  });

  it("does nothing with Enter when nothing is selected", () => {
    const { onOpenMatch, list } = renderResults();

    fireEvent.keyDown(list, { key: "Enter" });

    expect(onOpenMatch).not.toHaveBeenCalled();
  });

  it("shows the cursor's result in its folder with Ctrl+Enter", () => {
    const { onShowInFolder, list } = renderResults({ selectedPaths: [matches[0].path] });

    fireEvent.keyDown(list, { key: "Enter", ctrlKey: true });

    expect(onShowInFolder).toHaveBeenCalledWith(matches[0]);
  });

  it("moves the selection with the arrow keys, Home and End, and extends it with Shift", () => {
    const { store, list } = renderResults();

    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(store.getState().selectedPaths).toEqual([matches[0].path]);
    fireEvent.keyDown(list, { key: "End" });
    expect(store.getState().selectedPaths).toEqual([matches[2].path]);
    fireEvent.keyDown(list, { key: "Home", shiftKey: true });
    expect(store.getState().selectedPaths).toHaveLength(3);
  });

  it("clears the selection with Escape before it closes the search", () => {
    const { store, list } = renderResults({ selectedPaths: [matches[0].path] });

    fireEvent.keyDown(list, { key: "Escape" });
    expect(store.getState().selectedPaths).toEqual([]);
    expect(store.getState().isOpen).toBe(true);

    fireEvent.keyDown(list, { key: "Escape" });
    expect(store.getState().isOpen).toBe(false);
  });

  it("opens Quick Look for the cursor with Space", () => {
    const { onQuickLook, list } = renderResults({ selectedPaths: [matches[0].path] });

    fireEvent.keyDown(list, { key: " " });

    expect(onQuickLook).toHaveBeenCalledWith(matches[0]);
  });

  it("shows the name editor of a row that is being renamed", () => {
    renderWithSearch(
      <SearchResults
        onOpenMatch={vi.fn()}
        onShowInFolder={vi.fn()}
        onContextMenu={vi.fn()}
        renderNameEditor={(found) => (found.path === matches[0].path ? <input aria-label="New name" /> : null)}
      />,
      { matches },
    );

    expect(screen.getByLabelText("New name")).toBeTruthy();
  });

  it("says when nothing was found", () => {
    renderWithSearch(<SearchResults onOpenMatch={vi.fn()} onShowInFolder={vi.fn()} onContextMenu={vi.fn()} />, { text: "zzz" });

    expect(screen.getByText("Nothing found")).toBeTruthy();
  });
});
