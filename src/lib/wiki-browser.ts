// Browser side of importing a wiki folder: reads the pages of a picked or dropped folder (subfolders included) and
// bundles them into one file for the normal upload. See src/lib/wiki.ts for the format.
import { keepWikiPath, MAX_WIKI_FILES, WIKI_FORMAT, WIKI_SUFFIX, type WikiBundle } from "./wiki";

export type PickedWiki = { name: string; pages: number; bundle: File };

const tooMany = () => new Error(`This folder has more than ${MAX_WIKI_FILES} files. Pick the wiki folder itself, not a folder above it.`);

async function bundle(name: string, entries: { path: string; file: File }[]): Promise<PickedWiki> {
  const kept = entries.filter((e) => keepWikiPath(e.path));
  if (!kept.length) throw new Error("No Markdown pages were found in this folder. Pick the wiki folder itself (the one with the .md pages in it).");
  if (kept.length > MAX_WIKI_FILES) throw tooMany();
  const files = await Promise.all(kept.map(async (e) => ({ path: e.path, text: await e.file.text() })));
  files.sort((a, b) => a.path.localeCompare(b.path));
  const data: WikiBundle = { format: WIKI_FORMAT, name, files };
  const safe = name.replace(/[^\w.\- ]+/g, "_").slice(0, 60) || "wiki";
  return { name, pages: files.length, bundle: new File([JSON.stringify(data)], `${safe}${WIKI_SUFFIX}`, { type: "application/json" }) };
}

/** From an <input webkitdirectory>: every file carries its path inside the picked folder. */
export function wikiFromInput(list: FileList): Promise<PickedWiki> {
  const files = [...list];
  if (files.length > MAX_WIKI_FILES * 4) return Promise.reject(tooMany());
  const entries = files.map((file) => ({ path: file.webkitRelativePath || file.name, file }));
  const name = entries[0]?.path.split("/")[0] || "Wiki";
  return bundle(name, entries);
}

/** From a drop: walks the dropped folder (or folders) through the file-system entry API. */
export async function wikiFromDrop(items: DataTransferItemList): Promise<PickedWiki> {
  const roots = [...items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!roots.length) throw new Error("Drop the wiki folder itself here.");
  const out: { path: string; file: File }[] = [];
  let seen = 0;
  const walk = async (entry: FileSystemEntry, path: string): Promise<void> => {
    if (++seen > MAX_WIKI_FILES * 4) throw tooMany();
    if (entry.isFile) {
      if (!keepWikiPath(path)) return;
      const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      out.push({ path, file });
      return;
    }
    if (entry.name.startsWith(".") && path.includes("/")) return; // hidden folders (.obsidian, .meta, .git)
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries returns the children in batches; an empty batch means the end.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const child of batch) await walk(child, `${path}/${child.name}`);
    }
  };
  for (const r of roots) await walk(r, r.name);
  const name = roots.length === 1 && roots[0].isDirectory ? roots[0].name : "Wiki";
  return bundle(name, out);
}
