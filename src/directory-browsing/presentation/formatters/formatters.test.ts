import { describe, expect, it } from "vitest";
import { formatFileSize, formatModifiedDate, formatSizeAndDate } from "./formatters";

describe("formatFileSize", () => {
  it.each([
    [0, "0 B"],
    [512, "512 B"],
    [1536, "1.5 KB"],
    [10 * 1024 * 1024, "10 MB"],
    [5 * 1024 ** 3, "5 GB"],
  ])("formats %d bytes as %s", (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });
});

describe("formatModifiedDate", () => {
  it("shows a dash when the date is unknown", () => {
    expect(formatModifiedDate(null)).toBe("—");
  });

  it("formats a known date", () => {
    expect(formatModifiedDate(Date.UTC(2026, 0, 15, 12, 0))).toContain("2026");
  });
});

describe("formatSizeAndDate", () => {
  const modifiedAtMillis = Date.UTC(2026, 11, 30, 12, 0);
  const modifiedDate = formatModifiedDate(modifiedAtMillis);

  it("joins the size and the date of a file", () => {
    expect(formatSizeAndDate({ kind: "file", sizeInBytes: 2 * 1024 ** 2, modifiedAtMillis })).toBe(
      `2 MB, ${modifiedDate}`,
    );
  });

  it("shows only the size of a file without a date", () => {
    expect(formatSizeAndDate({ kind: "file", sizeInBytes: 2 * 1024 ** 2, modifiedAtMillis: null })).toBe("2 MB");
  });

  it("shows only the date of a folder", () => {
    expect(formatSizeAndDate({ kind: "directory", sizeInBytes: 4096, modifiedAtMillis })).toBe(modifiedDate);
  });

  it("shows the placeholder for a folder without a date", () => {
    expect(formatSizeAndDate({ kind: "directory", sizeInBytes: 4096, modifiedAtMillis: null })).toBe("—");
  });
});
