import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../../settings/domain/entities/app-settings";
import type { PreviewTarget } from "../entities/preview";
import { decideServerPreview, SERVER_IMAGE_LIMIT_BYTES } from "./decide-server-preview";

const MB = 1024 * 1024;
const preview = DEFAULT_SETTINGS.preview;

function target(name: string, sizeInBytes = 100, kind: "file" | "directory" = "file"): PreviewTarget {
  return { path: `remote://abc/var/www/${name}`, name, kind, sizeInBytes, modifiedAtMillis: null };
}

describe("decideServerPreview", () => {
  it.each(["index.html", "notes.txt", "README.md", "data.json", "table.csv", "script.py", "no-extension"])(
    "renders %s as text",
    (name) => {
      expect(decideServerPreview(target(name), preview).type).toBe("render");
    },
  );

  it("renders a small image", () => {
    expect(decideServerPreview(target("photo.png", 2 * MB), preview)).toEqual({ type: "render", kind: "image" });
  });

  it("refuses an image over the server limit without downloading it", () => {
    expect(decideServerPreview(target("big.png", SERVER_IMAGE_LIMIT_BYTES + 1), preview)).toEqual({
      type: "too-large",
      limitBytes: SERVER_IMAGE_LIMIT_BYTES,
    });
  });

  it("accepts an image exactly at the limit", () => {
    expect(decideServerPreview(target("edge.png", SERVER_IMAGE_LIMIT_BYTES), preview).type).toBe("render");
  });

  it.each(["clip.mp4", "song.mp3", "report.pdf", "archive.zip"])("only names %s and offers it to open", (name) => {
    expect(decideServerPreview(target(name), preview).type).toBe("details");
  });

  it("names a folder with no content", () => {
    expect(decideServerPreview(target("assets", 0, "directory"), preview)).toEqual({ type: "folder" });
  });

  it("reports a disabled text provider with its kind", () => {
    const settings = {
      ...preview,
      providers: { ...preview.providers, markdown: { ...preview.providers.markdown, enabled: false } },
    };

    expect(decideServerPreview(target("README.md"), settings)).toEqual({ type: "disabled", kind: "markdown" });
  });
});
