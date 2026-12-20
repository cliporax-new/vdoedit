import { describe, expect, it } from "vitest";
import { findEditMatches } from "@/components/edit-search";

const edits = [
  { id: "country-1", original: "Indonesia", replacement: "USA" },
  { id: "percent", original: "18.7%", replacement: "35%" },
  { id: "country-2", original: "Indonesia", replacement: "UK" },
  { id: "source", original: "Search traffic", replacement: "Search traffic" },
];

describe("Replacement text search", () => {
  it("finds partial original text regardless of case and surrounding spaces", () => {
    expect(findEditMatches(edits, "  INDO  ").map(result => result.edit.id)).toEqual(["country-1", "country-2"]);
  });
  it("finds replacement text without changing or enabling any edit", () => {
    const before = JSON.stringify(edits);
    expect(findEditMatches(edits, "usa").map(result => result.edit.id)).toEqual(["country-1"]);
    expect(JSON.stringify(edits)).toBe(before);
  });
  it("preserves each duplicate's identity and original position for navigation", () => {
    expect(findEditMatches(edits, "Indonesia").map(({ edit, index }) => [edit.id, index])).toEqual([["country-1", 0], ["country-2", 2]]);
  });
  it("finds exact percentage punctuation", () => {
    expect(findEditMatches(edits, "18.7%").map(result => result.edit.id)).toEqual(["percent"]);
  });
  it("returns no suggestions for a blank or missing term", () => {
    expect(findEditMatches(edits, "  ")).toEqual([]);
    expect(findEditMatches(edits, "Brazil")).toEqual([]);
  });
});