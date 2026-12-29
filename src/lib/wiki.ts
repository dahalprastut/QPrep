// A wiki folder (a knowledge base an AI agent compiled from someone's notes: Markdown pages with YAML frontmatter
// and [[wikilinks]], in subfolders) travels as ONE file: the browser reads the folder, keeps the pages, and uploads
// them bundled as "<folder>.wiki.json". Shared by the wizard (which builds the bundle) and the server (which reads it).

export const WIKI_SUFFIX = ".wiki.json";
export const WIKI_FORMAT = "qprep-wiki/1";
/** More files than any real wiki; stops a learner from picking their whole home folder by mistake. */
export const MAX_WIKI_FILES = 5000;

export type WikiFile = { path: string; text: string };
export type WikiBundle = { format: typeof WIKI_FORMAT; name: string; files: WikiFile[] };

export const isWikiName = (name: string | null | undefined) => !!name && name.toLowerCase().endsWith(WIKI_SUFFIX);

/** Folders that hold the evidence, tooling or bookkeeping of a knowledge base, not its compiled pages. */
const SKIP_DIRS = new Set(["raw", "templates", "scripts", "outputs", "assets", "attachments", "node_modules"]);
/** Agent instructions and read-me files, at any depth. */
const SKIP_FILES = new Set(["agents.md", "claude.md", "readme.md", "gemini.md", "lint-report.md"]);

/**
 * Whether a file of the picked folder belongs in the bundle: Markdown pages only, without hidden folders
 * (.obsidian, .meta, .git), raw notes, templates, scripts and agent instruction files.
 */
export function keepWikiPath(path: string): boolean {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  const file = parts[parts.length - 1]?.toLowerCase() ?? "";
  if (!/\.(md|markdown)$/.test(file) || SKIP_FILES.has(file)) return false;
  return parts.slice(0, -1).every((d) => !d.startsWith(".") && !SKIP_DIRS.has(d.toLowerCase()));
}

/** Reads an uploaded bundle; throws a message a learner can act on when it is not one. */
export function parseWikiBundle(text: string): WikiBundle {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This wiki upload could not be read. Please pick the folder again.");
  }
  const b = data as Partial<WikiBundle> | null;
  if (!b || b.format !== WIKI_FORMAT || !Array.isArray(b.files)) throw new Error("This wiki upload could not be read. Please pick the folder again.");
  const files = b.files
    .filter((f): f is WikiFile => !!f && typeof f.path === "string" && typeof f.text === "string" && keepWikiPath(f.path))
    .slice(0, MAX_WIKI_FILES);
  if (!files.length) throw new Error("This folder has no Markdown pages. Pick the wiki folder itself (the one with the .md pages in it).");
  return { format: WIKI_FORMAT, name: typeof b.name === "string" ? b.name.slice(0, 120) : "Wiki", files };
}
