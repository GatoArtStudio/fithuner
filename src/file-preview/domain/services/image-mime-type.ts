const MIME_TYPES = new Map<string, string>([
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["svg", "image/svg+xml"],
  ["bmp", "image/bmp"],
  ["ico", "image/x-icon"],
  ["avif", "image/avif"],
]);

const FALLBACK_MIME_TYPE = "application/octet-stream";

/** The type a downloaded image is given, so the browser shows it and does not sniff other content. */
export function imageMimeTypeOf(fileName: string): string {
  const dotIndex = fileName.lastIndexOf(".");
  const extension = dotIndex > 0 ? fileName.slice(dotIndex + 1).toLowerCase() : "";
  return MIME_TYPES.get(extension) ?? FALLBACK_MIME_TYPE;
}
