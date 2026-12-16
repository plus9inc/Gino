import { parseSkillMarkdown } from "@air/exporters";
import { InstructionContentSchema, SlugSchema, VersionStringSchema, type SkillImportPreview } from "@air/schema";
import { z } from "zod";
import { sha256, type BundleReference, type BundleStorage } from "../bundles/storage";
import { readZip, writeZip } from "../bundles/zip";
import { badRequest, conflict, isUniqueViolation } from "../errors";
import type { InstructionRepository } from "../repositories/instruction-repository";

const ImportFieldsSchema = z.object({
  version: VersionStringSchema.optional(),
  changeSummary: z.string().trim().max(2000).optional(),
});

export class SkillImportService {
  constructor(
    private readonly repo: InstructionRepository,
    private readonly storage: BundleStorage,
  ) {}

  async import(bytes: Buffer, fields: { version?: unknown; changeSummary?: unknown }, dryRun: boolean) {
    const parsed = ImportFieldsSchema.safeParse(fields);
    if (!parsed.success) throw badRequest("Invalid import fields", parsed.error.flatten());

    const { files, directories, ignored } = await readZip(bytes);
    const warnings = ignored.length ? [`Ignored ${ignored.length} file(s): ${ignored.join(", ")}`] : [];
    const root = files[0]?.path.split("/")[0];
    if (root && files.every((file) => file.path.startsWith(`${root}/`)) &&
        directories.every((path) => path === root || path.startsWith(`${root}/`))) {
      for (const file of files) file.path = file.path.slice(root.length + 1);
      warnings.push(`Removed top-level folder "${root}"`);
    }

    const paths = new Set(files.map((file) => file.path));
    for (const { path } of files) {
      if (/^[a-zA-Z]:/.test(path)) throw badRequest(`${path}: absolute path`);
      const parts = path.split("/");
      parts.pop();
      while (parts.length) {
        const parent = parts.join("/");
        if (paths.has(parent)) throw badRequest(`${path}: parent path "${parent}" is a file`);
        parts.pop();
      }
    }

    const skillFile = files.find((file) => file.path === "SKILL.md");
    if (!skillFile) throw badRequest("SKILL.md is required at the archive root");

    let skill;
    try {
      skill = parseSkillMarkdown(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(skillFile.content));
      SlugSchema.parse(skill.name);
      // PostgreSQL JSONB cannot store NUL or unpaired UTF-16 surrogates.
      JSON.stringify(skill, (key, value: unknown) => {
        const unsupported = /[\0\p{Surrogate}]/u;
        if (unsupported.test(key) || (typeof value === "string" && unsupported.test(value))) {
          throw new Error("Contains a character unsupported by the registry");
        }
        return value;
      });
    } catch (error) {
      throw badRequest(`SKILL.md: ${error instanceof z.ZodError ? error.issues[0]?.message :
        error instanceof Error ? error.message : String(error)}`);
    }
    const { name, description } = skill;
    const existing = await this.repo.findByName(name);
    const existingVersions = existing ? (await this.repo.listVersions(existing.id)).map((row) => row.version) : [];
    const version = parsed.data.version ?? (existing ? null : "1.0.0");
    if (version && existingVersions.includes(version)) throw conflict(`Version ${version} already exists`);

    const attachments = files.filter((file) => file !== skillFile).sort((a, b) => a.path < b.path ? -1 : 1);
    const manifest = attachments.map(({ path, content, mode }) => ({
      path,
      size: content.length,
      sha256: sha256(content),
      mode,
    }));
    const displayName = existing?.displayName ?? name.split("-").map((word) => word[0]!.toUpperCase() + word.slice(1)).join(" ");
    const preview: SkillImportPreview = {
      name, description, displayName, instructionId: existing?.id ?? null, existingVersions, version, manifest, warnings,
    };
    if (dryRun) return preview;
    if (!version) throw badRequest("version is required when importing an existing instruction");

    const content = InstructionContentSchema.parse({ body: skill.body, skill: { ...skill.skill, mode: skillFile.mode } });
    const changeSummary = parsed.data.changeSummary ?? (existing ? "" : "Initial version");
    let bundle: BundleReference | undefined;
    if (attachments.length) {
      const zip = writeZip(attachments);
      bundle = { storageKey: await this.storage.put(zip), size: zip.length, manifest };
    }

    const input = { version, content, changeSummary };
    try {
      if (existing) {
        const saved = await this.repo.createVersion(existing.id, input, { bundle, name, description });
        if (!saved) throw conflict(`Instruction "${name}" changed during import. Preview the file again.`);
        return preview;
      }
      const created = await this.repo.create({ name, description, displayName, scope: "general", status: "draft" }, input, bundle);
      return { ...preview, instructionId: created.id };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw conflict(existing ? `Version ${version} already exists` : `Instruction "${name}" already exists`);
      }
      throw error;
    }
  }
}
