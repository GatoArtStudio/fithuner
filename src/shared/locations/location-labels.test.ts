import { describe, expect, it } from "vitest";
import { describeLocation, describeLocationsIn, describePath } from "./location-labels";

const names: Record<string, string> = { abc: "Production" };
const nameOf = (connectionId: string) => names[connectionId] ?? "Unknown server";

describe("describeLocation", () => {
  it("shows a server folder as the connection name and its path", () => {
    expect(describeLocation("remote://abc/var/www", nameOf)).toBe("Production/var/www");
  });

  it("shows the root of a server with a trailing slash", () => {
    expect(describeLocation("remote://abc/", nameOf)).toBe("Production/");
    expect(describeLocation("remote://abc", nameOf)).toBe("Production/");
  });

  it("shows a local folder by its name, as before", () => {
    expect(describeLocation("/home/ana/Projects", nameOf)).toBe("Projects");
  });
});

describe("describePath", () => {
  it("shows the full path of a local folder and the named path of a server folder", () => {
    expect(describePath("/home/ana/Projects", nameOf)).toBe("/home/ana/Projects");
    expect(describePath("remote://abc/var/www", nameOf)).toBe("Production/var/www");
    expect(describePath("remote://abc/", nameOf)).toBe("Production/");
  });
});

describe("describeLocationsIn", () => {
  it("replaces every internal server location in a message", () => {
    expect(describeLocationsIn('Could not copy "remote://abc/var/a.txt" to remote://abc/', nameOf)).toBe(
      'Could not copy "Production/var/a.txt" to Production/',
    );
  });

  it("uses the unknown server name for a connection that is gone", () => {
    expect(describeLocationsIn("remote://zzz/data is gone", nameOf)).toBe("Unknown server/data is gone");
  });

  it("leaves text without server locations alone", () => {
    expect(describeLocationsIn("Copied 2 file(s)", nameOf)).toBe("Copied 2 file(s)");
  });
});
