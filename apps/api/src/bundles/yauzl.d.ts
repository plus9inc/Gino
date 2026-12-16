declare module "yauzl" {
  import type { Readable } from "node:stream";

  interface Entry {
    fileName: string;
    fileNameRaw: Buffer;
    externalFileAttributes: number;
    uncompressedSize: number;
    crc32: number;
  }

  interface ZipFile {
    eachEntry(): AsyncIterable<Entry>;
    openReadStreamPromise(entry: Entry): Promise<Readable>;
    close(): void;
  }

  export function fromBufferPromise(
    buffer: Buffer,
    options: { lazyEntries: true; strictFileNames: true },
  ): Promise<ZipFile>;
  export function validateFileName(path: string): string | null;
}
