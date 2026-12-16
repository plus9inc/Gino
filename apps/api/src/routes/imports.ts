import { Hono } from "hono";
import { MAX_ZIP_UPLOAD } from "../bundles/zip";
import { AppError, badRequest } from "../errors";
import type { SkillImportService } from "../services/skill-import-service";

const MAX_MULTIPART_SIZE = MAX_ZIP_UPLOAD + 64 * 1024;
const tooLarge = () => new AppError(413, "BAD_REQUEST", "ZIP upload exceeds 10 MB");

async function readForm(request: Request): Promise<FormData> {
  const contentType = request.headers.get("content-type");
  if (!contentType?.toLowerCase().startsWith("multipart/form-data;") || !request.body) {
    throw badRequest("Expected multipart/form-data with a ZIP file");
  }
  if (Number(request.headers.get("content-length")) > MAX_MULTIPART_SIZE) throw tooLarge();

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_MULTIPART_SIZE) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  try {
    return await new Response(Buffer.concat(chunks), { headers: { "content-type": contentType } }).formData();
  } catch {
    throw badRequest("Invalid multipart/form-data");
  }
}

export function importRoutes(service: SkillImportService) {
  return new Hono().post("/skill", async (c) => {
    const form = await readForm(c.req.raw);
    const file = form.get("file");
    if (!file || typeof file === "string") throw badRequest("A ZIP file is required in the file field");
    if (file.size > MAX_ZIP_UPLOAD) throw tooLarge();

    const dryRun = c.req.query("dryRun") === "1";
    const result = await service.import(Buffer.from(await file.arrayBuffer()), {
      version: form.get("version") ?? undefined,
      changeSummary: form.get("changeSummary") ?? undefined,
    }, dryRun);
    return c.json(result, dryRun ? 200 : 201);
  });
}
