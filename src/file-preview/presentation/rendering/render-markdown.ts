import DOMPurify from "dompurify";
import { marked } from "marked";

const FORBIDDEN_TAGS = [
  "form", "input", "button", "textarea", "select", "style", "iframe", "object", "embed",
  "video", "audio", "picture", "source", "track",
];
const FORBIDDEN_ATTRIBUTES = ["style", "srcset", "poster", "background"];
const EMBEDDED_IMAGE_PREFIX = "data:image/";

/**
 * The file is hostile content: it gets no style of its own and loads nothing. An image address could
 * read a file of this computer or contact a server, so only images embedded in the file are shown.
 */
export function renderMarkdown(source: string): string {
  const html = marked.parse(source, { async: false, gfm: true }) as string;
  const content = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_ATTR: FORBIDDEN_ATTRIBUTES,
    RETURN_DOM: true,
  });
  if (content === null) return "";
  for (const image of Array.from(content.querySelectorAll("img"))) {
    if (!image.getAttribute("src")?.startsWith(EMBEDDED_IMAGE_PREFIX)) image.replaceWith(image.alt);
  }
  return content.innerHTML;
}
