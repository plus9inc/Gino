import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { SkillImportPreviewSchema } from "@air/schema";
import { z } from "zod";
import { zipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";
import { LocalBundleStorage, sha256 } from "../src/bundles/storage";
import { MAX_ZIP_UPLOAD, readZip, writeZip } from "../src/bundles/zip";
import { setupTestApp } from "./helpers";

const directory = mkdtempSync(join(tmpdir(), "registry-bundle-test-"));
const bundleDir = join(directory, "bundles");
const storage = new LocalBundleStorage(bundleDir);
const { app, request } = setupTestApp({ bundleStorage: storage });
afterAll(() => rm(directory, { recursive: true, force: true }));

const markdown = "---\n# retain this comment\nname: test-skill\ndescription: |-\n  Line one.\n  Line two.\nzeta: [one, two]\nalpha: 'value'\n---\n\n# Skill\n\nBody with trailing spaces.  \n";
const md = { path: "SKILL.md", content: markdown, mode: 0o644 };
const script = { path: "scripts/run.sh", content: "echo hello\n", mode: 0o755 };
const file = (path: string, content: string | Uint8Array, mode = 0o644) => ({ path, content, mode });
const archive = (...files: Parameters<typeof writeZip>[0]) => writeZip(files);

function upload(bytes: Uint8Array, fields: Record<string, string> = {}, dryRun = false) {
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(bytes)], { type: "application/zip" }), "skill.zip");
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return app.request(`/api/v1/imports/skill${dryRun ? "?dryRun=1" : ""}`, { method: "POST", body: form });
}

function exportSkill(input: { instructionIds?: string[]; projectId?: string }) {
  return app.request("/api/v1/exports", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, format: "claude-skill" }),
  });
}

const bytes = async (response: Response) => Buffer.from(await response.arrayBuffer());
const bundlePath = (id: string, version: string) => `/api/v1/instructions/${id}/versions/${version}/bundle`;
const savedImport = async (zip: Buffer, fields?: Record<string, string>) => {
  const response = await upload(zip, fields);
  const result = await response.json();
  expect(response.status, JSON.stringify(result)).toBe(201);
  return SkillImportPreviewSchema.extend({ instructionId: z.string().uuid() }).parse(result);
};
const errorMessage = async (response: Response) =>
  z.object({ error: z.object({ message: z.string() }) }).parse(await response.json()).error.message;

describe("skill bundle import/export", () => {
  it("previews the normalized manifest without storage or DB writes", async () => {
    const zip = archive(
      file("__MACOSX/._SKILL.md", "ignored"),
      file("folder/.git/config", "ignored"),
      file("folder/assets/.DS_Store", "ignored"),
      ...[md, script].map((entry) => ({ ...entry, path: `folder/${entry.path}` })),
    );
    const preview = await upload(zip, {}, true);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      name: "test-skill",
      displayName: "Test Skill",
      description: "Line one.\nLine two.",
      instructionId: null,
      version: "1.0.0",
      manifest: [{ path: script.path, size: 11, mode: 0o755, sha256: sha256(Buffer.from(script.content)) }],
      warnings: [expect.stringContaining("Ignored 3"), expect.stringContaining("folder")],
    });
    expect((await request("GET", "/instructions")).json).toEqual([]);
    await expect(readdir(bundleDir)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("round-trips SKILL.md presentation, attachments, and Unix modes", async () => {
    const asset = file("assets/diagram.bin", Uint8Array.of(0, 255, 32));
    const saved = await savedImport(archive(asset, script, md));
    const detail = (await request("GET", `/instructions/${saved.instructionId}`)).json;
    expect(detail.currentVersion.content).toMatchObject({
      activation: { when: [], whenNot: [], requiredContext: [], preferredContext: [] },
      instructions: [],
      tags: [],
      body: markdown.slice(markdown.indexOf("\n# Skill")),
      skill: { frontmatter: { zeta: ["one", "two"], alpha: "value" }, frontmatterOrder: ["zeta", "alpha"] },
    });
    const bundleUrl = bundlePath(saved.instructionId, "v1.0.0");
    const bundle = await app.request(bundleUrl);
    expect(bundle.headers.get("content-type")).toBe("application/zip");
    const normalized = await bytes(bundle);
    expect((await readZip(normalized)).files.map(({ path }) => path)).toEqual([asset.path, script.path]);
    expect(await readdir(bundleDir)).toContain(`${sha256(normalized)}.zip`);
    expect(await (await app.request(`${bundleUrl}?manifest=1`)).json()).toEqual({
      size: normalized.length, manifest: saved.manifest,
    });

    const exported = await exportSkill({ instructionIds: [saved.instructionId] });
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-type")).toBe("application/zip");
    expect(exported.headers.get("content-disposition")).toBe('attachment; filename="test-skill.zip"');
    const result = await readZip(await bytes(exported));
    expect(result.files).toEqual([md, asset, script].map(({ path, content, mode }) => ({
      path: `test-skill/${path}`, content: Buffer.from(content), mode,
    })));
  });

  it("deduplicates normalized files and inherits a bundle on ordinary version creation", async () => {
    const saved = await savedImport(archive(md, script, file("data.txt", "data")));
    const id = saved.instructionId;
    expect((await upload(archive(md, script))).status).toBe(400);
    const preview = await upload(archive(md, script), {}, true);
    expect(await preview.json()).toMatchObject({ instructionId: id, version: null, existingVersions: ["1.0.0"] });

    const first = await bytes(await app.request(bundlePath(id, "1.0.0")));
    const names = await readdir(bundleDir);
    await savedImport(archive(file("top/data.txt", "data"), ...[script, md].map((entry) => ({
      ...entry, path: `top/${entry.path}`,
    }))), { version: "v1.1.0", changeSummary: "Same archive contents" });
    expect(await readdir(bundleDir)).toEqual(names);
    expect(await bytes(await app.request(bundlePath(id, "1.1.0")))).toEqual(first);
    expect((await upload(archive(md), { version: "1.1.0" })).status).toBe(409);

    const version = await request("POST", `/instructions/${id}/versions`, { version: "1.2.0", content: { body: "Edited" } });
    expect(version.status).toBe(201);
    expect(await bytes(await app.request(bundlePath(id, "1.2.0")))).toEqual(first);

    await savedImport(archive(md), { version: "1.3.0" });
    expect((await app.request(bundlePath(id, "1.3.0"))).status).toBe(404);
    expect((await request("GET", `/instructions/${id}/versions/1.1.0`)).json.changeSummary).toBe("Same archive contents");
  });

  it("exports multiple skills through explicit selection and enabled project links", async () => {
    const a = await savedImport(archive(md, script));
    const b = await savedImport(archive({ ...md, content: markdown.replace("name: test-skill", "name: second-skill") }));
    const c = await savedImport(archive({ ...md, content: markdown.replace("name: test-skill", "name: disabled-skill") }));
    const { json: project } = await request("POST", "/projects", { name: "Skills" });
    for (const { instructionId } of [a, b, c]) {
      await request("POST", `/projects/${project.id}/instructions`, { instructionId, enabled: instructionId !== c.instructionId });
    }
    for (const input of [{ projectId: project.id }, { instructionIds: [a.instructionId, b.instructionId] }]) {
      const response = await exportSkill(input);
      expect(response.headers.get("content-disposition")).toBe('attachment; filename="skills.zip"');
      const output = await readZip(await bytes(response));
      expect(output.files.map(({ path }) => path).sort()).toEqual([
        "second-skill/SKILL.md", "test-skill/SKILL.md", "test-skill/scripts/run.sh",
      ]);
    }
  });

  it("reports added, removed, modified, and mode-changed files with text patches only where eligible", async () => {
    const large = Buffer.alloc(256 * 1024 + 1, "a");
    const { instructionId: id } = await savedImport(archive(
      md, script, file("removed.txt", "old line"), file("edit.txt", "before\n"),
      file("binary", Uint8Array.of(255)), file("large.txt", large),
    ));
    await savedImport(archive(
      md, { ...script, mode: 0o644 }, file("added.txt", "new line\n"), file("edit.txt", "after\n"),
      file("binary", Uint8Array.of(254)), file("large.txt", "small now"),
    ), { version: "2.0.0" });

    const { json: diff } = await request("GET", `/instructions/${id}/diff?from=1.0.0&to=2.0.0`);
    expect(diff.bundle).toMatchObject([
      { path: "added.txt", changes: ["added"], unified: expect.stringContaining("+new line") },
      { path: "binary", changes: ["modified"], before: { size: 1 }, after: { size: 1 } },
      { path: "edit.txt", changes: ["modified"], unified: expect.stringContaining("-before\n+after") },
      { path: "large.txt", changes: ["modified"], before: { size: large.length } },
      { path: "removed.txt", changes: ["removed"], unified: expect.stringContaining("-old line") },
      { path: script.path, changes: ["mode-changed"], before: { mode: 0o755 }, after: { mode: 0o644 } },
    ]);
    for (const index of [1, 3, 5]) expect(diff.bundle[index]).not.toHaveProperty("unified");
  });
});

describe("untrusted skill archives", () => {
  it.each(["../outside", "sub/../outside", "/absolute", "C:/absolute", "sub\\bad", "nul\0name"])(
    "rejects unsafe paths (%j)",
    async (path) => {
      const result = await upload(archive(md, file(path, "unsafe")), {}, true);
      expect(result.status).toBe(400);
      expect(await errorMessage(result)).toMatch(/path|fileName/i);
    },
  );

  it.each([0o120777, 0o060644, 0o010644])("rejects special entries with mode %i, even under ignored paths", async (mode) => {
    const zip = zipSync({
      "SKILL.md": Buffer.from(markdown),
      ".git/bad": [Buffer.from("target"), { os: 3, attrs: mode << 16 }],
    });
    const response = await upload(zip, {}, true);
    expect(response.status).toBe(400);
    expect(await errorMessage(response)).toContain(".git/bad");
  });

  it.each([
    [file("a/nested/SKILL.md", markdown), file("other/file", "")],
    [file("readme.txt", "no skill")],
    [file("SKILL.md", "---\nname: test\ninvalid: [\n---\n")],
    [file("SKILL.md", "---\nname: test\n---\n")],
    [file("SKILL.md", "---\nname: Invalid Name\ndescription: a\n---\n")],
  ])("rejects missing or invalid SKILL.md (%j)", async (...files) => {
    const result = await upload(archive(...files), {}, true);
    expect(result.status).toBe(400);
    expect(await errorMessage(result)).toContain("SKILL.md");
  });

  it("normalizes Unix modes to 0o755 / 0o644, stripping setuid, setgid, sticky and extra write bits", async () => {
    // writeZip normalizes modes itself, so build the untrusted archive with raw attributes.
    const raw = (mode: number): [Uint8Array, { os: number; attrs: number }] =>
      [Buffer.from("x"), { os: 3, attrs: (0o100000 | mode) << 16 }];
    const saved = await savedImport(Buffer.from(zipSync({
      "SKILL.md": Buffer.from(markdown),
      "scripts/suid.sh": raw(0o4755),
      "scripts/sgid.sh": raw(0o2775),
      "assets/sticky.txt": raw(0o1666),
      "assets/private.txt": raw(0o600),
    })));
    const modes = Object.fromEntries(saved.manifest.map((f: { path: string; mode: number }) => [f.path, f.mode]));
    expect(modes).toEqual({
      "assets/private.txt": 0o644,
      "assets/sticky.txt": 0o644,
      "scripts/sgid.sh": 0o755,
      "scripts/suid.sh": 0o755,
    });
    const exported = await readZip(await bytes(await exportSkill({ instructionIds: [saved.instructionId] })));
    for (const f of exported.files) expect([0o644, 0o755]).toContain(f.mode);
  });

  it("rejects duplicate paths and file/directory collisions", async () => {
    expect((await upload(archive(md, file("x", ""), file("./x", "")), {}, true)).status).toBe(400);
    expect((await upload(archive(md, file("x", ""), file("x/y", "")), {}, true)).status).toBe(400);
  });

  it("rejects uploads larger than 10 MB", async () => {
    expect((await upload(new Uint8Array(MAX_ZIP_UPLOAD + 1))).status).toBe(413);
  });

  it("rejects more than 500 files, counting ignored files", async () => {
    const entries = Array.from({ length: 500 }, (_, index) => file(`.git/${index}`, ""));
    const response = await upload(archive(md, ...entries));
    expect(response.status).toBe(400);
    expect(await errorMessage(response)).toContain("500 files");
  });

  it("rejects files that expand past 5 MB", async () => {
    const response = await upload(archive(md, file("big", Buffer.alloc(5 * 1024 * 1024 + 1))));
    expect(response.status).toBe(400);
    expect(await errorMessage(response)).toContain('"big": File exceeds 5 MB');
  });

  it("rejects archives that expand past 50 MB", async () => {
    const content = Buffer.alloc(5 * 1024 * 1024);
    const entries = Array.from({ length: 10 }, (_, index) => file(`piece-${index}`, content));
    const response = await upload(archive(md, ...entries));
    expect(response.status).toBe(400);
    expect(await errorMessage(response)).toContain("50 MB expanded");
  }, 20_000);

  it("validates actual expanded bytes against archive metadata while streaming", async () => {
    const zip = Buffer.from(zipSync({ "SKILL.md": Buffer.from(markdown), bomb: Buffer.alloc(128 * 1024) }));
    const central = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    const second = central + 46 + zip.readUInt16LE(central + 28) + zip.readUInt16LE(central + 30);
    zip.writeUInt32LE(1, second + 24);
    const response = await upload(zip, {}, true);
    expect(response.status).toBe(400);
    expect(await errorMessage(response)).toMatch(/"bomb".*byte/i);
  });
});

const fixture = process.env.SKILL_TEST_FIXTURE;
it.runIf(!!fixture)("round-trips the real pr-diagram skill with system zip and unzip", async () => {
  const original = fixture!;
  const entry = basename(original);
  const input = join(directory, "original.zip");
  const output = join(directory, "export.zip");
  const extracted = join(directory, "extracted");
  execFileSync("zip", ["-qr", input, entry], { cwd: dirname(original) });
  const saved = await savedImport(await readFile(input));
  await writeFile(output, await bytes(await exportSkill({ instructionIds: [saved.instructionId] })));
  execFileSync("unzip", ["-q", output, "-d", extracted]);

  async function snapshot(root: string, subdir = "") {
    const result = new Map<string, { content: Buffer; mode: number }>();
    for (const item of await readdir(join(root, subdir), { withFileTypes: true })) {
      const path = join(subdir, item.name);
      if (item.isDirectory()) {
        for (const [name, data] of await snapshot(root, path)) result.set(name, data);
      } else {
        const full = join(root, path);
        result.set(path, { content: await readFile(full), mode: (await stat(full)).mode & 0o7777 });
      }
    }
    return result;
  }
  const expected = await snapshot(original);
  expect(expected.get("scripts/render.sh")?.mode).toBe(0o755);
  expect(expected.get("scripts/insert_section.py")?.mode).toBe(0o755);
  expect(await snapshot(join(extracted, entry))).toEqual(expected);
});
