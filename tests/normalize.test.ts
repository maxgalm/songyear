import { describe, expect, it } from "vitest";
import { buildSearchQuery, normalizeSearchResults, normalizeSongDetail } from "@/lib/normalize";
import type { MbRecording } from "@/lib/musicbrainz";

const credit = [{ name: "Queen", joinphrase: " & " }, { name: "David Bowie" }];

describe("buildSearchQuery", () => {
  it("escapes Lucene syntax and makes the last word a prefix", () => {
    const q = buildSearchQuery('AC/DC "Thunder');
    expect(q).toContain("recording:ac\\/dc");
    expect(q).toContain("(\\\"thunder OR \\\"thunder*)");
  });
});

describe("normalizeSearchResults", () => {
  it("builds suggestions with credit string, earliest year and release context", () => {
    const recs: MbRecording[] = [
      {
        id: "r1",
        title: "Under Pressure",
        "artist-credit": credit,
        "first-release-date": "1981-10-26",
        releases: [
          { id: "rel-new", title: "Greatest Hits II", date: "1991-10-28" },
          { id: "rel-old", title: "Under Pressure", date: "1981-10-26" },
        ],
      },
    ];
    expect(normalizeSearchResults(recs)[0]).toEqual({
      id: "r1",
      title: "Under Pressure",
      artist: "Queen & David Bowie",
      releaseYear: 1981,
      releaseTitle: "Under Pressure",
      releaseId: "rel-old",
    });
  });

  it("returns releaseYear null when no dates exist", () => {
    const [s] = normalizeSearchResults([{ id: "x", title: "Demo", releases: [{ id: "a", title: "A" }] }]);
    expect(s.releaseYear).toBeNull();
    expect(s.artist).toBe("Unknown artist");
  });

  it("collapses duplicate title+artist keeping the earliest year", () => {
    const res = normalizeSearchResults([
      { id: "remaster", title: "Song", "artist-credit": [{ name: "A" }], "first-release-date": "2011" },
      { id: "original", title: "Song", "artist-credit": [{ name: "A" }], "first-release-date": "1970-01" },
      { id: "other", title: "Song", "artist-credit": [{ name: "B" }] },
    ]);
    expect(res.map((r) => r.id)).toEqual(["original", "other"]);
  });
});

describe("normalizeSongDetail", () => {
  const rec: MbRecording = {
    id: "rec",
    title: "Smells Like Teen Spirit",
    "artist-credit": [{ name: "Nirvana" }],
    "first-release-date": "1991-09-10",
    releases: [
      {
        id: "remaster",
        title: "Nevermind (20th Anniversary)",
        date: "2011-09-19",
        country: "XE",
        "release-group": { id: "rg", title: "Nevermind", "first-release-date": "1991-09-24" },
      },
      { id: "single", title: "Smells Like Teen Spirit", date: "1991-09" },
      { id: "undated", title: "Bootleg" },
    ],
  };

  it("resolves earliest year across recording, releases and release groups", () => {
    const s = normalizeSongDetail(rec);
    expect(s.earliestYear).toBe(1991);
    expect(s.earliestDate).toBe("1991-09-10");
    expect(s.year).toBe(1991);
    expect(s.edition).toBeNull();
  });

  it("reports the matched edition and flags when it differs from the original", () => {
    const s = normalizeSongDetail(rec, "remaster");
    expect(s.edition).toMatchObject({ releaseTitle: "Nevermind (20th Anniversary)", year: 2011, differsFromEarliest: true });
    expect(s.year).toBe(1991);
  });

  it("does not flag an undated edition", () => {
    expect(normalizeSongDetail(rec, "undated").edition).toMatchObject({ year: null, date: null, differsFromEarliest: false });
  });

  it("sets year null when no valid date exists anywhere", () => {
    const s = normalizeSongDetail({ id: "z", title: "Lost", releases: [{ id: "a", title: "A", date: "" }] });
    expect(s).toMatchObject({ year: null, earliestYear: null, earliestDate: null });
  });
});
