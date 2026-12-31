import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./render-markdown";

describe("renderMarkdown", () => {
  it("renders common Markdown", () => {
    const html = renderMarkdown("# Title\n\n- one\n- **two**\n\n`code`");

    expect(html).toContain("<h1");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<strong>two</strong>");
    expect(html).toContain("<code>code</code>");
  });

  it("renders tables from GitHub flavored Markdown", () => {
    expect(renderMarkdown("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("<table>");
  });

  it("removes scripts, inline handlers and javascript links", () => {
    const html = renderMarkdown(
      '<script>alert(1)</script>\n\n<img src="x" onerror="alert(2)">\n\n[click](javascript:alert(3))',
    );

    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
  });

  it("drops iframes and forms", () => {
    const html = renderMarkdown('<iframe src="https://evil.example"></iframe><form action="/x"><input></form>');

    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("<form");
  });

  it("drops inline styles, so a file cannot draw over the window", () => {
    expect(renderMarkdown('<div style="position:fixed;inset:0">x</div>')).not.toContain("style");
  });

  it("shows the alternative text instead of any image that is not embedded in the file", () => {
    const html = renderMarkdown(
      '![local](http://asset.localhost/etc/passwd) ![share](//host/a.png) <img src=" HTTPS://evil.example/a" alt="web"> <img alt="none">',
    );

    expect(html).not.toContain("<img");
    expect(html).toContain("local");
    expect(html).toContain("web");
  });

  it("keeps an embedded image but no other source for it", () => {
    const html = renderMarkdown('<img src="data:image/png;base64,AAAA" srcset="http://asset.localhost/x 2x">');

    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).not.toContain("asset.localhost");
  });

  it("drops every other element or attribute that loads a file", () => {
    const html = renderMarkdown(
      '<video src="http://asset.localhost/a" poster="http://asset.localhost/b"></video><audio src="http://asset.localhost/c"></audio><picture><source srcset="http://asset.localhost/d"></picture><table background="http://asset.localhost/e"><tr><td>x</td></tr></table>',
    );

    expect(html).not.toContain("asset.localhost");
  });
});
