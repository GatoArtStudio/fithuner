import type { PreviewSettings } from "../../../settings";
import type { PreviewKind, PreviewTarget } from "../entities/preview";
import { detectPreviewKind } from "./detect-preview-kind";

const BYTES_PER_MEGABYTE = 1024 * 1024;

/** How long a server file must stay selected before its content is requested, so arrow keys do not start a download per file. */
export const SERVER_PREVIEW_DELAY_MS = 200;

/** Images larger than this are not downloaded for a preview. */
export const SERVER_IMAGE_LIMIT_BYTES = 20 * BYTES_PER_MEGABYTE;

export type ServerRenderableKind = "image" | "text" | "markdown" | "json" | "csv";

const SERVER_RENDERABLE_KINDS: PreviewKind[] = ["image", "text", "markdown", "json", "csv"];

export type ServerPreviewDecision =
  | { type: "folder" }
  | { type: "details"; kind: PreviewKind }
  | { type: "disabled"; kind: ServerRenderableKind }
  | { type: "too-large"; limitBytes: number }
  | { type: "render"; kind: ServerRenderableKind };

function isServerRenderable(kind: PreviewKind): kind is ServerRenderableKind {
  return SERVER_RENDERABLE_KINDS.includes(kind);
}

/** What a preview of a file on a server shows. Only images and text are read; everything else is named and can be opened. */
export function decideServerPreview(target: PreviewTarget, preview: PreviewSettings): ServerPreviewDecision {
  if (target.kind === "directory") return { type: "folder" };
  const kind = detectPreviewKind(target);
  if (!isServerRenderable(kind)) return { type: "details", kind };
  if (!preview.providers[kind].enabled) return { type: "disabled", kind };
  if (kind === "image" && target.sizeInBytes > SERVER_IMAGE_LIMIT_BYTES) {
    return { type: "too-large", limitBytes: SERVER_IMAGE_LIMIT_BYTES };
  }
  return { type: "render", kind };
}
