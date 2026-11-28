import { describe, expect, it } from "vitest";
import { buildSearchQuery } from "@/lib/normalize";

describe("buildSearchQuery", () => {
  it("matches each word in title or artist, with the last word as a prefix", () => {
    const q = buildSearchQuery("Bohemian Rhapsody qu");
    expect(q).toContain('recording:"bohemian rhapsody qu"^4');
    expect(q).toContain("(recording:bohemian OR artist:bohemian) AND (recording:rhapsody OR artist:rhapsody) AND (recording:(qu OR qu*) OR artist:(qu OR qu*))");
  });

  it("adds an explicit title/artist split for 'X by Y'", () => {
    const q = buildSearchQuery("hello by adele");
    expect(q).toContain("(recording:hello AND artist:(adele OR adele*))^3");
    // still searchable as a plain title, e.g. "Stand by Me"
    expect(buildSearchQuery("stand by me")).toContain('recording:"stand by me"^4');
  });

  it("escapes Lucene syntax and drops symbol-only tokens", () => {
    const q = buildSearchQuery('AC/DC - "Thunder" & more');
    expect(q).toContain("recording:ac\\/dc");
    expect(q).toContain('\\"thunder\\"');
    expect(q).not.toMatch(/recording:-|recording:\\&/);
  });

  it("does not let upper-case words become Lucene operators", () => {
    expect(buildSearchQuery("rock AND roll")).toContain("recording:and");
  });

  it("returns an empty string when there is nothing to search", () => {
    expect(buildSearchQuery(" - & ")).toBe("");
  });

  it("caps very long input", () => {
    expect(buildSearchQuery("a".repeat(500)).length).toBeLessThan(1000);
    expect(buildSearchQuery("w ".repeat(50)).match(/recording:w\b/g)!.length).toBeLessThanOrEqual(20); // 10 terms, in two clauses
  });
});
