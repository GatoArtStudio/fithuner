import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { createDirectoryBrowsingStore, DirectoryBrowsingProvider } from "../directory-browsing";
import { createFileClipboardStore, FileClipboardProvider } from "../file-clipboard";
import { SettingsProvider, createSettingsStore } from "../settings";
import { ToastProvider } from "../shared/notifications/ToastContext";
import { createToastStore } from "../shared/notifications/toast-store";
import type { ContextMenuAction, ContextMenuItem } from "../shared/components/ContextMenu";
import { useEntryMenuItems } from "./useEntryMenuItems";

const CURRENT_FOLDER = "/home/ana";

async function setup(pinnedFolders: string[] = []) {
  const directoryBrowsingStore = createDirectoryBrowsingStore({
    listDirectory: vi.fn(async (path?: string) => ({ path: path ?? CURRENT_FOLDER, parentPath: null, entries: [] })),
  });
  await directoryBrowsingStore.getState().openDirectory(CURRENT_FOLDER);
  const settingsStore = createSettingsStore({
    gateway: { loadSettings: vi.fn(), saveSettings: vi.fn().mockImplementation(async (settings) => settings) },
    notifyError: vi.fn(),
  });
  void settingsStore.getState().update({ sidebar: { pinnedFolders } });
  const toastStore = createToastStore();
  const fileClipboardStore = createFileClipboardStore({
    gateway: { placeFiles: vi.fn(), readFiles: vi.fn(), clearCutMarker: vi.fn() },
    directory: {
      selectedPaths: () => [],
      currentDirectoryPath: () => CURRENT_FOLDER,
    },
    startTransfer: vi.fn(),
    notifyError: vi.fn(),
  });

  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <ToastProvider store={toastStore}>
        <SettingsProvider store={settingsStore}>
          <DirectoryBrowsingProvider store={directoryBrowsingStore}>
            <FileClipboardProvider store={fileClipboardStore}>{children}</FileClipboardProvider>
          </DirectoryBrowsingProvider>
        </SettingsProvider>
      </ToastProvider>
    );
  }

  const searchActions = { open: vi.fn(), showInFolder: vi.fn() };
  const { result } = renderHook(() => useEntryMenuItems(searchActions), { wrapper: Wrapper });
  return { renderItems: result, settingsStore, toastStore };
}

function labelsOf(items: ContextMenuItem[]) {
  return items.map((item) => (item === "separator" ? "separator" : item.label));
}

function actionNamed(items: ContextMenuItem[], label: string): ContextMenuAction {
  const item = items.find(
    (candidate): candidate is ContextMenuAction => candidate !== "separator" && candidate.label === label,
  );
  if (!item) throw new Error(`No menu item named ${label}`);
  return item;
}

describe("useEntryMenuItems", () => {
  it("offers to pin a directory after the clipboard items", async () => {
    const { renderItems } = await setup();

    const labels = labelsOf(renderItems.current({ path: "/home/ana/Projects", kind: "directory" }));

    expect(labels).toEqual(["Cut", "Copy", "Paste into folder", "separator", "Pin to sidebar"]);
  });

  it("offers to unpin a directory that is already pinned", async () => {
    const { renderItems } = await setup(["/home/ana/Projects"]);

    const labels = labelsOf(renderItems.current({ path: "/home/ana/Projects", kind: "directory" }));

    expect(labels[labels.length - 1]).toBe("Unpin from sidebar");
  });

  it("offers Cut, Copy and Paste for a file on a server, and no pin item", async () => {
    const { renderItems } = await setup();

    const labels = labelsOf(renderItems.current({ path: "remote://abc/var/www/index.html", kind: "file" }));

    expect(labels).toEqual(["Cut", "Copy", "Paste"]);
  });

  it("does not offer a pin item for a file", async () => {
    const { renderItems } = await setup();

    const labels = labelsOf(renderItems.current({ path: "/home/ana/notes.txt", kind: "file" }));

    expect(labels).not.toContain("Pin to sidebar");
    expect(labels).not.toContain("Unpin from sidebar");
  });

  it("pins the current folder from the blank area", async () => {
    const { renderItems, settingsStore } = await setup();

    const items = renderItems.current(null);
    act(() => {
      actionNamed(items, "Pin to sidebar").onSelect();
    });

    expect(labelsOf(items)).toEqual(["Paste", "separator", "Pin to sidebar"]);
    expect(settingsStore.getState().settings.sidebar.pinnedFolders).toEqual([CURRENT_FOLDER]);
  });

  it("unpins the current folder from the blank area when it is pinned", async () => {
    const { renderItems, settingsStore } = await setup([CURRENT_FOLDER]);

    const items = renderItems.current(null);
    act(() => {
      actionNamed(items, "Unpin from sidebar").onSelect();
    });

    expect(settingsStore.getState().settings.sidebar.pinnedFolders).toEqual([]);
  });

  it("shows a toast when the sidebar is full", async () => {
    const full = Array.from({ length: 50 }, (_, index) => `/folder-${index}`);
    const { renderItems, toastStore } = await setup(full);

    const items = renderItems.current({ path: "/home/ana/Projects", kind: "directory" });
    act(() => {
      actionNamed(items, "Pin to sidebar").onSelect();
    });

    expect(toastStore.getState().toasts.map((toast) => toast.message)).toEqual([
      "You can pin up to 50 folders",
    ]);
  });
});

describe("useEntryMenuItems for search results", () => {
  it("offers Open and Show in folder, then Cut and Copy, but no plain Paste for a file", async () => {
    const { renderItems } = await setup();

    const labels = labelsOf(renderItems.current({ path: "/home/ana/a.txt", kind: "file" }, "search"));

    expect(labels).toEqual(["Open", "Show in folder", "separator", "Cut", "Copy"]);
  });

  it("offers Paste into folder and the pin item for a folder result", async () => {
    const { renderItems } = await setup();

    const labels = labelsOf(renderItems.current({ path: "/home/ana/Projects", kind: "directory" }, "search"));

    expect(labels).toEqual([
      "Open",
      "Show in folder",
      "separator",
      "Cut",
      "Copy",
      "Paste into folder",
      "separator",
      "Pin to sidebar",
    ]);
  });
});
