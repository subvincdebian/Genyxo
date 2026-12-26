import {
  checkedSets,
  checkedSites,
  checkedTools,
  readSites,
  readTools,
  siteAllowed,
  siteHost,
} from "./account-choices";

describe("account choices", () => {
  it("keeps every tool on until it is switched off", () => {
    expect(Object.values(readTools(undefined)).every(Boolean)).toBe(true);
    const saved = checkedTools({ web: false }, undefined);
    expect(saved.web).toBe(false);
    expect(checkedTools({ code: false }, saved)).toMatchObject({
      web: false,
      code: false,
      media: true,
    });
    expect(() => checkedTools({ shell: true }, saved)).toThrow("Invalid tools");
    expect(() => checkedTools({ web: "no" }, saved)).toThrow("Invalid tools");
  });

  it("reads a site from an address or a plain name", () => {
    expect(siteHost("https://www.Example.com/a?b")).toBe("example.com");
    expect(siteHost("docs.example.com")).toBe("docs.example.com");
    for (const bad of ["", "localhost", "a b.com", "http://", 4])
      expect(siteHost(bad)).toBeNull();
  });

  it("lets the closest rule decide", () => {
    const rules = checkedSites({
      only: false,
      list: [
        { host: "example.com", allow: false },
        { host: "docs.example.com", allow: true },
      ],
    });
    expect(siteAllowed(rules, "https://example.com/x")).toBe(false);
    expect(siteAllowed(rules, "https://a.example.com")).toBe(false);
    expect(siteAllowed(rules, "https://docs.example.com/x")).toBe(true);
    expect(siteAllowed(rules, "https://notexample.com")).toBe(true);
    const only = { ...rules, only: true };
    expect(siteAllowed(only, "https://other.org")).toBe(false);
    expect(siteAllowed(only, "https://docs.example.com")).toBe(true);
    expect(siteAllowed(only, "not a site")).toBe(false);
    expect(readSites(null)).toEqual({ only: false, list: [] });
    expect(() =>
      checkedSites({ only: false, list: [{ host: "x", allow: true }] }),
    ).toThrow("Invalid sites");
  });

  it("accepts named instruction sets and refuses repeats", () => {
    const set = { id: "a1", name: " Work ", text: " Short " };
    expect(checkedSets([set])).toEqual([
      { id: "a1", name: "Work", text: "Short" },
    ]);
    expect(() => checkedSets([set, set])).toThrow("Invalid instruction sets");
    expect(() => checkedSets([{ ...set, text: "x".repeat(1501) }])).toThrow(
      "Invalid instruction sets",
    );
  });
});
