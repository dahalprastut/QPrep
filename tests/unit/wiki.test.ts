import { describe, it, expect } from "vitest";
import { keepWikiPath, parseWikiBundle, WIKI_FORMAT, type WikiBundle, type WikiFile } from "@/lib/wiki";
import { wikiChapters, WIKI_DEFAULTS } from "@/server/ingestion/wiki";

const fm = (id: string, title: string, type: string) => `---\nid: ${id}\ntitle: ${JSON.stringify(title)}\ntype: ${type}\nstatus: draft\ncreated: 2026-01-01\nupdated: 2026-01-01\n---\n`;
const prose = (topic: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${topic} sentence ${i + 1} explains one more detail about how ${topic.toLowerCase()} behaves in practice.`).join(" ");
const page = (dir: string, id: string, title: string, type: string, body: string): WikiFile => ({ path: `Networking knowledge base/wiki/${dir}/${id}.md`, text: `${fm(id, title, type)}# ${title}\n\n${body}\n` });
const bundle = (files: WikiFile[]): WikiBundle => ({ format: WIKI_FORMAT, name: "Networking", files });

/** A small knowledge base in the layout an agent compiles: topics link concepts, index lists topics. */
function vault(): WikiFile[] {
  return [
    { path: "Networking knowledge base/wiki/index.md", text: `${fm("index", "Index", "index")}# Index\n\n## Topics\n\n- [[routing|Routing]]: how packets find their way\n- [[addressing|Addressing]]: names for hosts\n` },
    { path: "Networking knowledge base/wiki/log.md", text: `${fm("log", "Log", "index")}# Log\n\n- 2026-01-01 built ${prose("Log", 20)}` },
    { path: "Networking knowledge base/wiki/glossary.md", text: `${fm("glossary", "Glossary", "index")}# Glossary\n\n| Term | Meaning |\n|---|---|\n| [[subnet\\|Subnet]] | ${prose("Glossary", 10)} |` },
    page("topics", "addressing", "Addressing", "topic", `## Summary\n\nHow hosts are named.\n\n## Fundamental concepts\n\n- [[ip-address]]: the address\n- [[subnet]]: groups of addresses\n`),
    page("topics", "routing", "Routing", "topic", `## Summary\n\nHow packets travel.\n\n## Fundamental concepts\n\n- [[routing-table]]: where routes live\n\n## Guides\n\n- [[reading-a-route]]: worked method\n`),
    page("concepts", "ip-address", "IP address", "concept", `## Summary\n\n${prose("Addressing", 6)} [SRC-001](../../raw/notes.md)\n\n## Related knowledge\n\n- [[subnet]] ${prose("Navigation", 10)}\n\n## Open questions\n\n- ${prose("Unknown", 5)}`),
    page("concepts", "subnet", "Subnet", "concept", `## Summary\n\nA subnet groups [[ip-address|IP addresses]] that share a prefix. ${prose("Subnetting", 6)}\n\n## How it works\n\n| Prefix | Hosts |\n|---|---|\n| /24 | 254 |\n\n${prose("Masks", 4)}`),
    page("concepts", "routing-table", "Routing table", "concept", `## Summary\n\nA routing table maps a [[subnet]] to a next hop. ${prose("Routing", 8)}`),
    page("guides", "reading-a-route", "Reading a route", "guide", `## Steps\n\n1. Find the longest matching prefix.\n2. ${prose("Lookup", 6)}`),
    page("sources", "src-001-notes", "Notes", "source", prose("Source summary", 30)),
    { path: "Networking knowledge base/AGENTS.md", text: `# AGENTS.md\n\n${prose("Instructions", 40)}` },
    { path: "Networking knowledge base/raw/notes.md", text: prose("Raw", 40) },
  ];
}

describe("importing a wiki folder", () => {
  it("keeps the pages and leaves out raw notes, templates, hidden folders and agent files", () => {
    expect(keepWikiPath("KB/wiki/concepts/subnet.md")).toBe(true);
    expect(keepWikiPath("KB/notes/deep/nested/page.markdown")).toBe(true);
    expect(keepWikiPath("KB/raw/lecture.md")).toBe(false);
    expect(keepWikiPath("KB/templates/concept.md")).toBe(false);
    expect(keepWikiPath("KB/.meta/lint-report.md")).toBe(false);
    expect(keepWikiPath("KB/.obsidian/workspace.md")).toBe(false);
    expect(keepWikiPath("KB/AGENTS.md")).toBe(false);
    expect(keepWikiPath("KB/wiki/diagram.png")).toBe(false);
    expect(() => parseWikiBundle("not json")).toThrow(/could not be read/);
    expect(() => parseWikiBundle(JSON.stringify({ format: WIKI_FORMAT, name: "x", files: [{ path: "x/raw/a.md", text: "a" }] }))).toThrow(/no Markdown pages/);
    expect(parseWikiBundle(JSON.stringify(bundle(vault()))).files.map((f) => f.path)).not.toContain("Networking knowledge base/raw/notes.md");
  });

  it("teaches the knowledge pages in topic order, without navigation, citations or link syntax", () => {
    const chapters = wikiChapters(bundle(vault()), { ...WIKI_DEFAULTS, chapterWords: 1 }); // one page per chapter
    // Index order: Routing first, then Addressing; inside a topic, the order the topic page links its pages.
    expect(chapters.map((c) => c.title)).toEqual(["Routing table", "Reading a route", "IP address", "Subnet"]);
    const text = JSON.stringify(chapters);
    for (const gone of ["SRC-001", "[[", "Navigation sentence", "Unknown sentence", "Source summary", "Raw sentence", "Log sentence", "Glossary sentence", "Instructions"]) expect(text).not.toContain(gone);
    const subnet = chapters.find((c) => c.title === "Subnet")!;
    expect(subnet.sections.map((s) => s.title)).toEqual(["Summary", "How it works"]);
    expect(subnet.sections[0].paras[0].text).toMatch(/^A subnet groups IP addresses that share a prefix\./);
    expect(subnet.sections[1].paras.map((p) => p.text)).toContain("/24 · 254");
    expect(chapters.find((c) => c.title === "Reading a route")!.sections[0].paras[0].text).toBe("Find the longest matching prefix.");
  });

  it("puts short pages of one topic into one chapter", () => {
    const chapters = wikiChapters(bundle(vault()));
    expect(chapters.map((c) => c.title)).toEqual(["Routing: Routing table, Reading a route", "Addressing: IP address, Subnet"]);
    expect(chapters[1].sections.map((s) => s.title)).toEqual(["IP address: Summary", "Subnet: Summary", "Subnet: How it works"]);
  });

  it("splits a concept that is too big for one learning unit into several chapters", () => {
    const sections = Array.from({ length: 6 }, (_, i) => `## Part ${i + 1}\n\n${prose(`Section${i + 1}`, 60)}`).join("\n\n"); // ~6 × 900 words
    const files = [...vault(), page("concepts", "bgp", "Border Gateway Protocol", "concept", sections)];
    const chapters = wikiChapters(bundle(files));
    const parts = chapters.filter((c) => c.title.startsWith("Border Gateway Protocol"));
    expect(parts.length).toBeGreaterThanOrEqual(2);
    expect(parts[0].title).toBe(`Border Gateway Protocol (part 1 of ${parts.length})`);
    const count = (c: (typeof chapters)[number]) => c.sections.reduce((n, s) => n + s.paras.reduce((a, p) => a + p.text.split(/\s+/).length, 0), 0);
    for (const p of parts) expect(count(p)).toBeLessThanOrEqual(WIKI_DEFAULTS.maxChapterWords);
    // Nothing is lost, and the parts stay in the page's order.
    expect(parts.flatMap((p) => p.sections.map((s) => s.title))).toEqual(["Part 1", "Part 2", "Part 3", "Part 4", "Part 5", "Part 6"]);
    // A single section longer than a chapter is cut at its paragraphs.
    const huge = page("concepts", "ospf", "OSPF", "concept", `## Detail\n\n${Array.from({ length: 12 }, () => prose("Ospf", 20)).join("\n\n")}`);
    const ospf = wikiChapters(bundle([...vault(), huge])).filter((c) => c.title.startsWith("OSPF"));
    expect(ospf.length).toBeGreaterThan(1);
    for (const p of ospf) expect(count(p)).toBeLessThanOrEqual(WIKI_DEFAULTS.maxChapterWords);
  });

  it("reads any folder of Markdown pages, grouped by subfolder", () => {
    const files: WikiFile[] = [
      { path: "Notes/02-statistics/variance.md", text: `# Variance\n\n${prose("Variance", 6)}` },
      { path: "Notes/01-probability/bayes.md", text: `# Bayes' theorem\n\nSee [[Conditional probability]]. ${prose("Bayes", 6)}` },
      { path: "Notes/01-probability/conditional-probability.md", text: `---\naliases: [Conditional probability]\n---\n# Conditional probability\n\n${prose("Conditional", 6)}` },
      { path: "Notes/01-probability/empty.md", text: "# Empty\n\nToo short." },
    ];
    const chapters = wikiChapters({ format: WIKI_FORMAT, name: "Notes", files }, { ...WIKI_DEFAULTS, chapterWords: 1 });
    expect(chapters.map((c) => c.title)).toEqual(["Bayes' theorem", "Conditional probability", "Variance"]);
    expect(chapters[0].sections[0].paras[0].text).toMatch(/^See Conditional probability\./);
    expect(() => wikiChapters({ format: WIKI_FORMAT, name: "x", files: [files[3]] })).toThrow(/no pages with enough text/);
  });
});
