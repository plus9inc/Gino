import { Readable } from "node:stream";
import { crc32 } from "node:zlib";
import { Zip, ZipDeflate } from "fflate";
import { fromBufferPromise, validateFileName } from "yauzl";
import type { ExportFile } from "@air/exporters";
import { badRequest } from "../errors";

const MiB = 1024 * 1024;
export const MAX_ZIP_UPLOAD = 10 * MiB;
const MAX_EXPANDED = 50 * MiB;
const MAX_FILE = 5 * MiB;
const MAX_FILES = 500;

export type ZipFile = ExportFile & { content: Buffer };

export function writeZip(files: readonly ExportFile[]): Buffer {
  const chunks: Uint8Array[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    chunks.push(chunk);
  });

  for (const file of files) {
    const entry = new ZipDeflate(file.path);
    // ZIP's DOS timestamp is encoded in local time.
    entry.mtime = new Date(2000, 0, 1);
    entry.os = 3;
    entry.attrs = (0o100000 | normalizeMode(file.mode)) << 16;
    zip.add(entry);
    entry.push(typeof file.content === "string" ? Buffer.from(file.content) : file.content, true);
  }
  zip.end();
  return Buffer.concat(chunks);
}

/**
 * Skill に必要なのは「実行可能かどうか」だけなので、Unix モードは 0o755 / 0o644 に正規化する。
 * 信頼できない zip の setuid / setgid / sticky や過剰な書き込み権限を保存・Export に持ち込まない。
 */
export function normalizeMode(mode: number): number {
  return mode & 0o100 ? 0o755 : 0o644;
}

function checkPath(path: string) {
  const problem = validateFileName(path);
  if (problem || !path || path.includes("\0")) {
    throw new Error(problem ?? `Invalid path ${JSON.stringify(path)}`);
  }
}

export async function readZip(bytes: Buffer): Promise<{ files: ZipFile[]; directories: string[]; ignored: string[] }> {
  const files: ZipFile[] = [];
  const ignored: string[] = [];
  const directories: string[] = [];
  let expanded = 0;
  let fileCount = 0;
  let path: string | undefined;

  try {
    const zip = await fromBufferPromise(bytes, { lazyEntries: true, strictFileNames: true });
    const seen = new Set<string>();
    const directoryPaths = new Set<string>();
    try {
      for await (const entry of zip.eachEntry()) {
        path = entry.fileName;
        // Validate the original name as well as any Unicode-path override.
        checkPath(entry.fileNameRaw.toString("latin1"));
        checkPath(path);

        const attributes = entry.externalFileAttributes >>> 16;
        const type = attributes & 0o170000;
        const directory = path.endsWith("/") || type === 0o040000 || (entry.externalFileAttributes & 0x10) !== 0;
        if ((type !== 0 && type !== 0o100000 && type !== 0o040000) || (type === 0o100000 && directory)) {
          throw new Error("Only regular files and directories are supported");
        }

        const parts = path.split("/").filter((part) => part && part !== ".");
        const normalized = parts.join("/");
        if (normalized) checkPath(normalized);
        const ignore = parts.some((part) => part === "__MACOSX" || part === ".DS_Store" || part === ".git");
        if (!normalized && !directory) throw new Error("Empty file path");
        if (directory) {
          if (entry.uncompressedSize !== 0) throw new Error("Directory entry contains file data");
          if (seen.has(normalized)) throw new Error("Path is both a file and a directory");
          directoryPaths.add(normalized);
          if (normalized && !ignore) directories.push(normalized);
          path = undefined;
          continue;
        }

        if (++fileCount > MAX_FILES) throw new Error("Archive exceeds 500 files");
        if (entry.uncompressedSize > MAX_FILE) throw new Error("File exceeds 5 MB expanded");
        if (expanded + entry.uncompressedSize > MAX_EXPANDED) throw new Error("Archive exceeds 50 MB expanded");
        if (seen.has(normalized)) throw new Error("Duplicate file path");
        if (directoryPaths.has(normalized)) throw new Error("Path is both a file and a directory");
        seen.add(normalized);

        const chunks: Buffer[] = [];
        let size = 0;
        let checksum = 0;
        const stream: Readable = await zip.openReadStreamPromise(entry);
        for await (const chunk of stream as AsyncIterable<Buffer>) {
          size += chunk.length;
          expanded += chunk.length;
          if (size > MAX_FILE) throw new Error("File exceeds 5 MB expanded");
          if (expanded > MAX_EXPANDED) throw new Error("Archive exceeds 50 MB expanded");
          checksum = crc32(chunk, checksum);
          if (!ignore) chunks.push(chunk);
        }
        if (checksum !== entry.crc32) throw new Error("ZIP checksum mismatch");

        if (ignore) {
          ignored.push(normalized);
        } else {
          files.push({
            path: normalized,
            content: Buffer.concat(chunks, size),
            mode: attributes ? normalizeMode(attributes) : 0o644,
          });
        }
        path = undefined;
      }
    } finally {
      zip.close();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw badRequest(`${path ? JSON.stringify(path) : "ZIP archive"}: ${message}`);
  }

  return { files, directories, ignored };
}
