import { keepWikiPath, type WikiBundle } from "@/lib/wiki";
import type { Chapter, Para, Section } from "./parse";

/**
 * A wiki folder → chapters, like a book's. Written for knowledge bases an agent compiles from raw notes (the "LLM
 * wiki" layout: wiki/{topics,concepts,entities,guides,comparisons,syntheses,sources}/*.md plus index.md, with YAML
 * frontmatter and [[wikilinks]]), and works on any folder of Markdown pages.
 *
 * - Teaching material is the knowledge pages (concepts, entities, guides, comparisons, syntheses). Topic pages and
 *   index.md only give the order; source summaries, the log and the glossary repeat what the pages say.
 * - Order: topics in the order index.md lists them, and inside a topic the pages in the order the topic page links
 *   them (fundamentals first). Pages no topic links to follow, grouped by their folder.
 * - One page is one chapter. A page that is too long for one learning unit is split at its ## sections into several
 *   chapters ("part 1 of 3"). Consecutive short pages of the same topic share a chapter, so a quest does not end up
 *   with a milestone per paragraph.
 * - Navigation-only sections (Related knowledge, Open questions, See also…), citations and link syntax are removed.
 */
export type WikiOptions = {
  /** Short pages of one topic are put together until a chapter reaches this many words. */
  chapterWords: number;
  /** A page longer than this is split into several chapters. */
  maxChapterWords: number;
  /** Refuse wikis bigger than this (about an 800-page book). */
  maxWords: number;
};
export const WIKI_DEFAULTS: WikiOptions = { chapterWords: 1500, maxChapterWords: 2500, maxWords: 400_000 };

type Page = {
  id: string;
  dir: string;
  type: string;
  title: string;
  fm: Record<string, string | string[]>;
  body: string;
  links: string[];
};
type CleanPage = { page: Page; sections: Section[]; words: number };

const NOT_TAUGHT = new Set(["index", "log", "glossary", "topic", "source", "overview", "moc", "template"]);
const FOLDER_TYPE: Record<string, string> = {
  concepts: "concept", entities: "entity", topics: "topic", guides: "guide", comparisons: "comparison", syntheses: "synthesis", sources: "source",
};
const SPECIAL_FILES: Record<string, string> = { index: "index", log: "log", glossary: "glossary", overview: "overview" };
const TYPE_ORDER = ["concept", "entity", "guide", "comparison", "synthesis"];
/** Sections that only point elsewhere: not material to learn from. */
const NAV_SECTION = /^(related( knowledge| topics| pages| concepts| entities)?|see also|open questions|sources?|references|citations|backlinks|links|further reading|(entities|comparisons|guides|syntheses)( and \w+)?)$/i;

const words = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);
const key = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function parseFrontmatter(md: string): { fm: Record<string, string | string[]>; body: string } {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(md);
  if (!m) return { fm: {}, body: md };
  const fm: Record<string, string | string[]> = {};
  let list: string | null = null;
  const unq = (v: string) => v.trim().replace(/^["']|["']$/g, "");
  for (const line of m[1].split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && list) {
      (fm[list] as string[]).push(unq(item[1]));
      continue;
    }
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const v = kv[2].trim();
    if (v === "" || v === "[]") {
      fm[kv[1]] = [];
      list = v === "" ? kv[1] : null;
    } else if (/^\[.*\]$/.test(v)) {
      fm[kv[1]] = v.slice(1, -1).split(",").map(unq).filter(Boolean);
      list = null;
    } else {
      fm[kv[1]] = unq(v);
      list = null;
    }
  }
  return { fm, body: md.slice(m[0].length) };
}

// [[target]], [[target|label]], [[target#heading]], and Obsidian's escaped [[target\|label]] inside tables.
const WIKILINK = /!?\[\[([^\]|#\n\\]+)(?:#[^\]|\n\\]*)?(?:\\?\|([^\]\n]+))?\]\]/g;
const linksOf = (md: string) => [...md.matchAll(WIKILINK)].map((m) => m[1].trim());

/** Inline Markdown → readable text: links become their words, citations and markup go. */
function inline(text: string, titleOf: (target: string) => string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/!\[\[[^\]]*\]\]/g, "") // embedded files
    .replace(WIKILINK, (_m, target: string, label?: string) => (label ?? titleOf(target.trim())).trim())
    .replace(/\s*\[(?:SRC|src)-\d+\](?:\([^)]*\))?/g, "") // [SRC-003](../../raw/…) citations
    .replace(/\[\^[^\]]+\]/g, "") // footnote marks
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** A page body → sections of paragraphs. List items and table rows become paragraphs of their own. */
function clean(page: Page, titleOf: (target: string) => string): Section[] {
  const sections: Section[] = [{ title: null, paras: [] }];
  let skip = false;
  let h2: string | null = null;
  let buf: string[] = [];
  let fence: string[] | null = null;
  let sawTitle = false;
  const flush = () => {
    const t = inline(buf.join(" "), titleOf);
    if (t && !skip) sections[sections.length - 1].paras.push({ text: t, page: null });
    buf = [];
  };
  const startSection = (title: string) => {
    flush();
    sections.push({ title, paras: [] });
  };
  for (const raw of page.body.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (fence) {
      if (/^\s*(```|~~~)/.test(line)) {
        if (!skip && fence.length) sections[sections.length - 1].paras.push({ text: fence.join("\n"), page: null });
        fence = null;
      } else fence.push(line);
      continue;
    }
    if (/^\s*(```|~~~)/.test(line)) {
      flush();
      fence = [];
      continue;
    }
    const t = line.trim();
    if (!t || /^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      flush();
      continue;
    }
    const h = /^(#{1,6})\s+(.+?)\s*#*$/.exec(t);
    if (h) {
      const title = inline(h[2], titleOf);
      if (h[1].length === 1 && !sawTitle) {
        sawTitle = true; // the page title, already the chapter's name
        flush();
        continue;
      }
      if (h[1].length <= 2) {
        h2 = title;
        skip = NAV_SECTION.test(title.replace(/[:.]$/, ""));
        if (!skip) startSection(title);
        else flush();
      } else if (!skip) startSection(h2 ? `${h2}: ${title}` : title);
      continue;
    }
    if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(t)) continue; // table separator row
    if (t.startsWith("|")) {
      flush();
      buf.push(t.replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean).join(" · "));
      flush();
      continue;
    }
    const item = /^(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(t);
    if (item) {
      flush();
      buf.push(item[1]);
      continue;
    }
    buf.push(t.replace(/^>\s?(\[![\w-]+\][+-]?\s*)?/, ""));
  }
  if (fence?.length && !skip) sections[sections.length - 1].paras.push({ text: fence.join("\n"), page: null });
  flush();
  return sections.filter((s) => s.paras.length);
}

const sectionWords = (s: Section) => s.paras.reduce((n, p) => n + words(p.text), 0);

/** Splits one long page at its sections (and a very long section at its paragraphs) into parts of at most `max` words. */
function splitPage(sections: Section[], max: number): Section[][] {
  const pieces: Section[] = [];
  for (const s of sections) {
    if (sectionWords(s) <= max) {
      pieces.push(s);
      continue;
    }
    let cur: Para[] = [];
    let w = 0;
    let n = 0;
    for (const p of s.paras) {
      const k = words(p.text);
      if (cur.length && w + k > max) {
        pieces.push({ title: n++ && s.title ? `${s.title} (continued)` : s.title, paras: cur });
        cur = [];
        w = 0;
      }
      cur.push(p);
      w += k;
    }
    if (cur.length) pieces.push({ title: n && s.title ? `${s.title} (continued)` : s.title, paras: cur });
  }
  // Pack sections into parts, then even them out so the last part is not a scrap.
  const total = pieces.reduce((n, s) => n + sectionWords(s), 0);
  const target = Math.min(max, Math.ceil(total / Math.ceil(total / max)) + 1);
  const parts: Section[][] = [];
  let cur: Section[] = [];
  let w = 0;
  for (const s of pieces) {
    const k = sectionWords(s);
    if (cur.length && w + k > target && w + k > max * 0.6) {
      parts.push(cur);
      cur = [];
      w = 0;
    }
    cur.push(s);
    w += k;
  }
  if (cur.length) parts.push(cur);
  return parts;
}

export function wikiChapters(input: WikiBundle, opt: WikiOptions = WIKI_DEFAULTS): Chapter[] {
  const bundle = { ...input, files: input.files.filter((f) => keepWikiPath(f.path)) };
  // Paths relative to the picked folder; "wiki/" is dropped too, so both layouts read the same.
  const paths = bundle.files.map((f) => f.path.replace(/\\/g, "/").split("/").filter(Boolean));
  const shared = paths.length > 1 || (paths[0]?.length ?? 0) > 1 ? commonPrefix(paths.map((p) => p.slice(0, -1))) : 0;
  const pages: Page[] = [];
  const seen = new Set<string>();
  bundle.files.forEach((f, i) => {
    let parts = paths[i].slice(shared);
    if (parts.length > 1 && parts[0].toLowerCase() === "wiki") parts = parts.slice(1);
    const file = parts[parts.length - 1].replace(/\.(md|markdown)$/i, "");
    const dir = parts.slice(0, -1).join("/");
    const { fm, body } = parseFrontmatter(f.text);
    const folder = parts.length > 1 ? parts[parts.length - 2].toLowerCase() : "";
    const type = String(fm.type ?? "").toLowerCase() || FOLDER_TYPE[folder] || (parts.length === 1 ? SPECIAL_FILES[file.toLowerCase()] : undefined) || "page";
    const h1 = /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
    const title = (typeof fm.title === "string" && fm.title.trim()) || h1 || file.replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());
    let id = (typeof fm.id === "string" && fm.id.trim()) || file;
    if (seen.has(key(id))) id = `${dir}/${id}`;
    seen.add(key(id));
    pages.push({ id, dir, type, title: title.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, a, b) => b ?? a).slice(0, 120), fm, body, links: linksOf(body) });
  });

  // Link targets by id, file name, title and alias, compared loosely, as Obsidian does.
  const byKey = new Map<string, Page>();
  for (const p of pages) for (const k of [p.id, p.id.split("/").pop()!, p.title, ...[p.fm.aliases ?? []].flat()]) if (k && !byKey.has(key(String(k)))) byKey.set(key(String(k)), p);
  const resolve = (target: string) => byKey.get(key(target)) ?? byKey.get(key(target.split("/").pop() ?? ""));
  const titleOf = (target: string) => resolve(target)?.title ?? target.split("/").pop()!.replace(/[-_]+/g, " ");

  let teach = pages.filter((p) => !NOT_TAUGHT.has(p.type));
  // A wiki of only source summaries, or a single overview page, is still something to learn from.
  if (!teach.some((p) => p.body.trim())) teach = pages.filter((p) => p.type === "source" || p.type === "overview");
  const cleaned = new Map<Page, CleanPage>();
  for (const p of teach) {
    const sections = clean(p, titleOf);
    const w = sections.reduce((n, s) => n + sectionWords(s), 0);
    if (w >= 30) cleaned.set(p, { page: p, sections, words: w });
  }
  if (!cleaned.size) throw new Error("This wiki has no pages with enough text to learn from. Pick the folder that holds the concept pages.");
  const total = [...cleaned.values()].reduce((n, c) => n + c.words, 0);
  if (total > opt.maxWords) throw new Error(`This wiki has about ${Math.round(total / 1000)},000 words; the limit is ${Math.round(opt.maxWords / 1000)},000. Import one of its subfolders instead.`);

  // Topics, in index order (else by title), each with the pages it links, in link order.
  const topics = pages.filter((p) => p.type === "topic");
  const index = pages.find((p) => p.type === "index" && p.id.toLowerCase() === "index") ?? pages.find((p) => p.type === "index");
  const indexOrder = index ? index.links.map((l) => resolve(l)).filter((p): p is Page => !!p) : [];
  const rank = (p: Page) => (indexOrder.includes(p) ? indexOrder.indexOf(p) : Infinity);
  topics.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, undefined, { numeric: true }));
  const groups: { title: string; pages: CleanPage[] }[] = [];
  const placed = new Set<Page>();
  for (const t of topics) {
    const members = t.links.map((l) => resolve(l)).filter((p): p is Page => !!p && cleaned.has(p) && !placed.has(p));
    members.forEach((p) => placed.add(p));
    if (members.length) groups.push({ title: t.title, pages: members.map((p) => cleaned.get(p)!) });
  }
  // Pages no topic links to: by folder (subfolders in path order), then by type and title.
  const rest = [...cleaned.values()].filter((c) => !placed.has(c.page));
  const typeRank = (t: string) => (TYPE_ORDER.includes(t) ? TYPE_ORDER.indexOf(t) : TYPE_ORDER.length);
  const byDir = new Map<string, CleanPage[]>();
  for (const c of rest) {
    const d = FOLDER_TYPE[c.page.dir.split("/").pop()?.toLowerCase() ?? ""] ? "" : c.page.dir; // the standard type folders are one group
    byDir.set(d, [...(byDir.get(d) ?? []), c]);
  }
  for (const d of [...byDir.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const list = byDir.get(d)!.sort((a, b) => typeRank(a.page.type) - typeRank(b.page.type) || a.page.id.localeCompare(b.page.id, undefined, { numeric: true }));
    const name = d ? d.split("/").pop()!.replace(/^\d+[\s._-]*/, "").replace(/[-_]+/g, " ") : groups.length ? "More concepts" : bundle.name;
    groups.push({ title: name.replace(/^\w/, (c) => c.toUpperCase()) || bundle.name, pages: list });
  }

  // Pages → chapters: long ones split, short neighbours in one topic merged.
  const chapters: Chapter[] = [];
  for (const g of groups) {
    let pack: CleanPage[] = [];
    let packWords = 0;
    const flushPack = () => {
      if (!pack.length) return;
      if (pack.length === 1) chapters.push({ title: pack[0].page.title, sections: pack[0].sections });
      else {
        const names = pack.map((c) => c.page.title);
        chapters.push({
          title: `${g.title}: ${names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ")}`,
          sections: pack.flatMap((c) => c.sections.map((s) => ({ title: s.title ? `${c.page.title}: ${s.title}` : c.page.title, paras: s.paras }))),
        });
      }
      pack = [];
      packWords = 0;
    };
    for (const c of g.pages) {
      if (c.words > opt.maxChapterWords) {
        flushPack();
        const parts = splitPage(c.sections, opt.maxChapterWords);
        parts.forEach((sections, i) => chapters.push({ title: parts.length > 1 ? `${c.page.title} (part ${i + 1} of ${parts.length})` : c.page.title, sections }));
        continue;
      }
      if (pack.length && packWords + c.words > opt.chapterWords) flushPack();
      pack.push(c);
      packWords += c.words;
    }
    flushPack();
  }
  return chapters;
}

function commonPrefix(dirs: string[][]): number {
  if (!dirs.length) return 0;
  let n = 0;
  while (dirs.every((d) => d.length > n && d[n] === dirs[0][n])) n++;
  return n;
}
