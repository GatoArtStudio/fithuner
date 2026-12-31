import { describe, expect, it, vi } from "vitest";
import type { FileOperationsGateway } from "./ports/file-operations-gateway";
import { SERVER_TRASH_UNSUPPORTED_MESSAGE, withoutServerTrash } from "./without-server-trash";

function fakeGateway(): FileOperationsGateway & { trashEntries: ReturnType<typeof vi.fn> } {
  return {
    openEntry: vi.fn(),
    createEntry: vi.fn(),
    renameEntry: vi.fn(),
    trashEntries: vi.fn(async (paths: string[]) => ({ succeeded: paths, failed: [] })),
    deleteEntriesPermanently: vi.fn(),
    moveEntries: vi.fn(),
    restoreEntries: vi.fn(),
    prepareOpeningFolder: vi.fn(),
    openDownloadedCopy: vi.fn(),
  };
}

describe("withoutServerTrash", () => {
  it("never passes a server path to the trash", async () => {
    const inner = fakeGateway();
    const gateway = withoutServerTrash(inner);

    await expect(gateway.trashEntries(["remote://abc/var/www/index.html"])).rejects.toMatchObject({
      kind: "unsupported",
      message: SERVER_TRASH_UNSUPPORTED_MESSAGE,
    });
    await expect(gateway.trashEntries(["/home/ana/a.txt", "remote://abc/var/b.txt"])).rejects.toMatchObject({
      kind: "unsupported",
    });
    expect(inner.trashEntries).not.toHaveBeenCalled();
  });

  it("still trashes local files", async () => {
    const inner = fakeGateway();
    const gateway = withoutServerTrash(inner);

    await gateway.trashEntries(["/home/ana/a.txt"]);

    expect(inner.trashEntries).toHaveBeenCalledWith(["/home/ana/a.txt"]);
  });

  it("keeps the other commands as they are", async () => {
    const inner = fakeGateway();
    const gateway = withoutServerTrash(inner);

    await gateway.deleteEntriesPermanently(["remote://abc/var/www/index.html"]);

    expect(inner.deleteEntriesPermanently).toHaveBeenCalledWith(["remote://abc/var/www/index.html"]);
  });
});
