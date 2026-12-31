import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";
import type { SearchGateway } from "../../application/ports/search-gateway";
import { createSearchStore } from "../../application/stores/search-store";
import type { SearchMatch } from "../../domain/entities/search";
import { SearchProvider } from "../context/SearchContext";
import { DragAndDropProvider } from "../../../shared/drag-and-drop/DragAndDropContext";
import { createDragSessionStore } from "../../../shared/drag-and-drop/drag-session-store";

export function match(name: string, overrides: Partial<SearchMatch> = {}): SearchMatch {
  return {
    path: `/home/docs/${name}`,
    name,
    relativeFolder: "docs",
    kind: "file",
    sizeInBytes: 2048,
    modifiedAtMillis: null,
    ...overrides,
  };
}

export function renderWithSearch(
  ui: ReactElement,
  { matches = [] as SearchMatch[], text = "", selectedPaths = [] as string[] } = {},
) {
  const gateway: SearchGateway = {
    startSearch: vi.fn().mockResolvedValue("search-1"),
    cancelSearch: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn(),
  };
  const store = createSearchStore({ gateway, currentDirectoryPath: () => "/home", debounceMillis: 0 });
  store.setState({ isOpen: true, text, matches, selectedPaths, selectionAnchor: selectedPaths[0] ?? null });
  const dragStore = createDragSessionStore();
  const result = render(
    <DragAndDropProvider
      store={dragStore}
      canDrop={() => true}
      modeFor={() => "move"}
      describeLocation={(location) => location}
      onDrop={vi.fn()}
    >
      <SearchProvider store={store}>{ui}</SearchProvider>
    </DragAndDropProvider>,
  );
  return { ...result, store, gateway };
}
