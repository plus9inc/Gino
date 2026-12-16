import { z } from "zod";

export const BundleFileSchema = z.object({
  path: z.string(),
  size: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  mode: z.number().int().min(0).max(0o7777),
});
export type BundleFile = z.infer<typeof BundleFileSchema>;

export const BundleInfoSchema = z.object({
  size: z.number().int().nonnegative(),
  manifest: z.array(BundleFileSchema),
});
export type BundleInfo = z.infer<typeof BundleInfoSchema>;

export const SkillImportPreviewSchema = z.object({
  name: z.string(),
  description: z.string(),
  displayName: z.string(),
  instructionId: z.string().uuid().nullable(),
  existingVersions: z.array(z.string()),
  version: z.string().nullable(),
  manifest: z.array(BundleFileSchema),
  warnings: z.array(z.string()),
});
export type SkillImportPreview = z.infer<typeof SkillImportPreviewSchema>;
