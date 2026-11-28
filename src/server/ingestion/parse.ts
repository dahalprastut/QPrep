/** Turn an uploaded file into chapters → sections → chunks, keeping page numbers when the source has them. */
export type Line = { text: string; page: number | null };
export type Para = { text: string; page: number | null };
export type Section = { title: string | null; paras: Para[] };
export type Chapter = { title: string; sections: Section[] };
export type ChunkOut = { chapter: string; section: string | null; pageStart: number | null; pageEnd: number | null; text: string };

export async function readDocument(buf: Buffer, filename: string): Promise<Line[]> {
  const ext = filename.toLowerCase().split(".").pop();
  if (ext === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(text) ? text : [String(text)];
    const lines: Line[] = [];
    pages.forEach((p, i) => {
      for (const l of p.split(/\r?\n/)) lines.push({ text: l, page: i + 1 });
      lines.push({ text: "", page: i + 1 });
    });
    if (lines.filter((l) => l.text.trim()).length < 5) throw new Error("This PDF has no readable text (it may be scanned images). Try a text-based PDF, or paste the text instead.");
    return stripRepeated(lines, pages.length);
  }
  return buf.toString("utf8").split(/\r?\n/).map((text) => ({ text, page: null }));
}

/** Remove running headers/footers: short lines that repeat on many pages, and bare page numbers. */
function stripRepeated(lines: Line[], pageCount: number): Line[] {
  if (pageCount < 4) return lines;
  const seen = new Map<string, Set<number>>();
  for (const l of lines) {
    const k = l.text.trim().replace(/\d+/g, "#");
    if (!k || k.length > 60) continue;
    if (!seen.has(k)) seen.set(k, new Set());
    seen.get(k)!.add(l.page ?? 0);
  }
  return lines.filter((l) => {
    const t = l.text.trim();
    if (/^\d{1,4}$/.test(t)) return false;
    const k = t.replace(/\d+/g, "#");
    return !(k && k.length <= 60 && (seen.get(k)?.size ?? 0) > pageCount * 0.4);
  });
}

const CHAPTER_RE = /^(chapter|unit|part|module|lesson|lecture)\s+(\d{1,3}|[ivxlcdm]{1,7}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b\s*[:.\-–—]?\s*(.*)$/i;
const SECTION_RE = /^(\d{1,2})\.(\d{1,2})\.?\s+([A-Z][^.!?]{2,70})$/;

export function structure(lines: Line[], fallbackTitle: string): Chapter[] {
  const chapters: Chapter[] = [];
  let chapter: Chapter = { title: "Introduction", sections: [{ title: null, paras: [] }] };
  let buf: string[] = [];
  let bufPage: number | null = null;
  let pendingTitle = false;
  const section = () => chapter.sections[chapter.sections.length - 1];
  const flush = () => {
    const text = buf.join(" ").replace(/\s+/g, " ").trim();
    if (text) section().paras.push({ text, page: bufPage });
    buf = [];
    bufPage = null;
  };
  const isMd = lines.some((l) => /^#{1,3}\s+\S/.test(l.text));
  for (const l of lines) {
    const t = l.text.trim();
    if (!t) {
      flush();
      continue;
    }
    if (pendingTitle && t.length < 90) {
      chapter.title = `${chapter.title}: ${t}`;
      pendingTitle = false;
      continue;
    }
    pendingTitle = false;
    const md = t.match(/^(#{1,3})\s+(.+)$/);
    const ch = t.length < 90 ? t.match(CHAPTER_RE) : null;
    const sec = !isMd && t.length < 80 ? t.match(SECTION_RE) : null;
    if ((md && md[1].length === 1) || (!isMd && ch)) {
      flush();
      chapters.push(chapter);
      const title = md ? md[2].trim() : ch![3]?.trim() ? `${cap(ch![1])} ${ch![2]}: ${ch![3].trim()}` : `${cap(ch![1])} ${ch![2]}`;
      chapter = { title: title.replace(/^(chapter|unit|part|module|lesson|lecture)\s+\S+\s*[:.\-–—]\s*/i, "").trim() || title, sections: [{ title: null, paras: [] }] };
      pendingTitle = !md && !ch![3]?.trim();
      continue;
    }
    if ((md && md[1].length >= 2) || sec) {
      flush();
      chapter.sections.push({ title: md ? md[2].trim() : sec![3].trim(), paras: [] });
      continue;
    }
    if (bufPage == null) bufPage = l.page;
    buf.push(t);
    // PDFs rarely have blank lines between paragraphs: break after long runs that end a sentence.
    if (!isMd && l.page != null && buf.join(" ").length > 700 && /[.!?]["”)]?$/.test(t)) flush();
  }
  flush();
  chapters.push(chapter);
  const wordCount = (c: Chapter) => c.sections.reduce((s, x) => s + x.paras.reduce((a, p) => a + p.text.split(/\s+/).length, 0), 0);
  let real = chapters.filter((c) => wordCount(c) >= 120); // drops table-of-contents entries and empty shells
  real.forEach((c) => (c.sections = c.sections.filter((s) => s.paras.length)));
  if (real.length <= 1) {
    // No usable chapter headings: cut the text into parts of roughly 2,500 words.
    const all = (real[0] ?? chapter).sections;
    const total = all.reduce((s, x) => s + x.paras.reduce((a, p) => a + p.text.split(/\s+/).length, 0), 0);
    if (total > 4000 && all.length <= 2) {
      const paras = all.flatMap((s) => s.paras);
      const parts: Chapter[] = [];
      let cur: Para[] = [];
      let w = 0;
      for (const p of paras) {
        cur.push(p);
        w += p.text.split(/\s+/).length;
        if (w >= 2500) {
          parts.push({ title: `Part ${parts.length + 1}`, sections: [{ title: null, paras: cur }] });
          cur = [];
          w = 0;
        }
      }
      if (cur.length) parts.push({ title: `Part ${parts.length + 1}`, sections: [{ title: null, paras: cur }] });
      real = parts;
    } else if (real.length === 1 && real[0].title === "Introduction") real[0].title = fallbackTitle;
  }
  return real;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1).toLowerCase();

export function chunk(chapters: Chapter[], maxWords = 320): ChunkOut[] {
  const out: ChunkOut[] = [];
  for (const ch of chapters) {
    for (const sec of ch.sections) {
      let cur: Para[] = [];
      let w = 0;
      const push = () => {
        if (!cur.length) return;
        const pages = cur.map((p) => p.page).filter((p): p is number => p != null);
        out.push({ chapter: ch.title, section: sec.title, pageStart: pages[0] ?? null, pageEnd: pages[pages.length - 1] ?? null, text: cur.map((p) => p.text).join("\n\n") });
        cur = [];
        w = 0;
      };
      for (const p of sec.paras) {
        const pieces = p.text.split(/\s+/).length > maxWords ? splitLong(p.text, maxWords) : [p.text];
        for (const piece of pieces) {
          const n = piece.split(/\s+/).length;
          if (w + n > maxWords && cur.length) push();
          cur.push({ text: piece, page: p.page });
          w += n;
        }
      }
      push();
    }
  }
  return out;
}
function splitLong(text: string, maxWords: number): string[] {
  const sents = text.split(/(?<=[.!?])\s+/);
  const out: string[] = [];
  let cur: string[] = [];
  let w = 0;
  for (const s of sents) {
    const n = s.split(/\s+/).length;
    if (w + n > maxWords && cur.length) {
      out.push(cur.join(" "));
      cur = [];
      w = 0;
    }
    cur.push(s);
    w += n;
  }
  if (cur.length) out.push(cur.join(" "));
  return out;
}

export const chapterWords = (c: Chapter) => c.sections.reduce((s, x) => s + x.paras.reduce((a, p) => a + p.text.split(/\s+/).length, 0), 0);

/**
 * Groups consecutive chapters into quest-sized pieces: chapters are added until the next one would pass `maxWords`.
 * A chapter is never cut, so one long chapter becomes a quest on its own. A short tail joins the previous group.
 */
export function groupChapters(chapters: Chapter[], maxWords: number, minTailWords = 0): Chapter[][] {
  const groups: Chapter[][] = [];
  let cur: Chapter[] = [];
  let w = 0;
  for (const c of chapters) {
    const n = chapterWords(c);
    if (cur.length && w + n > maxWords) {
      groups.push(cur);
      cur = [];
      w = 0;
    }
    cur.push(c);
    w += n;
  }
  if (cur.length) groups.push(cur);
  if (groups.length > 1 && groups[groups.length - 1].reduce((s, c) => s + chapterWords(c), 0) < minTailWords) groups[groups.length - 2].push(...groups.pop()!);
  return groups;
}

const short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
export const groupTitle = (g: Chapter[]) => (g.length === 1 ? short(g[0].title, 80) : `${short(g[0].title, 36)} → ${short(g[g.length - 1].title, 36)}`);

/** Packs items into consecutive windows whose total size stays under `max` (an oversized item gets its own window). */
export function windowsOf<T>(items: T[], size: (x: T) => number, max: number): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let n = 0;
  for (const it of items) {
    const k = size(it);
    if (cur.length && n + k > max) {
      out.push(cur);
      cur = [];
      n = 0;
    }
    cur.push(it);
    n += k;
  }
  if (cur.length) out.push(cur);
  return out;
}
