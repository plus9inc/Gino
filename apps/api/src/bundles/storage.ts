import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BundleInfo } from "@air/schema";

export interface BundleReference extends BundleInfo {
  storageKey: string;
}

export interface BundleStorage {
  put(zip: Buffer): Promise<string>;
  get(storageKey: string): Promise<Buffer>;
}

export const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

export class LocalBundleStorage implements BundleStorage {
  constructor(private readonly directory = process.env.BUNDLE_STORAGE_DIR ||
    fileURLToPath(new URL("../../storage/bundles/", import.meta.url))) {}

  async put(zip: Buffer) {
    const key = sha256(zip);
    const destination = this.path(key);
    await mkdir(this.directory, { recursive: true });
    try {
      await access(destination);
      return key;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }

    const temp = join(this.directory, `.${key}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, zip, { flag: "wx" });
      await rename(temp, destination);
    } finally {
      await rm(temp, { force: true });
    }
    return key;
  }

  get(storageKey: string) {
    return readFile(this.path(storageKey));
  }

  private path(key: string) {
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid bundle storage key");
    return join(this.directory, `${key}.zip`);
  }
}
