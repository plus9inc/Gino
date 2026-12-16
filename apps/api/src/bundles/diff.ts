import { diffBundleText } from "@air/domain";
import type { BundleChange, BundleFile } from "@air/schema";
import type { BundleReference, BundleStorage } from "./storage";
import { readZip } from "./zip";

const MAX_DIFF_FILE = 256 * 1024;

export async function diffBundles(
  storage: BundleStorage,
  before?: BundleReference,
  after?: BundleReference,
): Promise<BundleChange[]> {
  if (before?.storageKey === after?.storageKey) return [];
  const previous = new Map(before?.manifest.map((file) => [file.path, file]));
  const current = new Map(after?.manifest.map((file) => [file.path, file]));
  const paths = [...new Set([...previous.keys(), ...current.keys()])].sort();
  const changes = paths.flatMap((path): BundleChange[] => {
    const a = previous.get(path);
    const b = current.get(path);
    const kinds: BundleChange["changes"] = [];
    if (!a) kinds.push("added");
    else if (!b) kinds.push("removed");
    else {
      if (a.sha256 !== b.sha256) kinds.push("modified");
      if (a.mode !== b.mode) kinds.push("mode-changed");
    }
    return kinds.length ? [{ path, changes: kinds, before: a, after: b }] : [];
  });

  const eligible = changes.filter(({ changes: kinds, before: a, after: b }) =>
    kinds.some((kind) => kind !== "mode-changed") &&
    (a?.size ?? 0) <= MAX_DIFF_FILE && (b?.size ?? 0) <= MAX_DIFF_FILE);
  if (!eligible.length) return changes;

  const read = async (bundle?: BundleReference) => {
    const files = bundle ? (await readZip(await storage.get(bundle.storageKey))).files : [];
    return new Map(files.map((file) => [file.path, file.content]));
  };
  const [oldFiles, newFiles] = await Promise.all([read(before), read(after)]);
  const decode = (files: Map<string, Buffer>, entry?: BundleFile) => {
    if (!entry) return undefined;
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(files.get(entry.path)!);
    if (text.includes("\0")) throw new Error("Binary file");
    return text;
  };

  for (const change of eligible) {
    let a: string | undefined;
    let b: string | undefined;
    try {
      a = decode(oldFiles, change.before);
      b = decode(newFiles, change.after);
    } catch {
      continue;
    }
    change.unified = diffBundleText(change.path, a, b);
  }
  return changes;
}
