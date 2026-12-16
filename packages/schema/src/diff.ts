import { z } from "zod";
import { BundleFileSchema } from "./bundle";

export const BundleChangeSchema = z.object({
  path: z.string(),
  changes: z.array(z.enum(["added", "removed", "modified", "mode-changed"])),
  before: BundleFileSchema.optional(),
  after: BundleFileSchema.optional(),
  unified: z.string().optional(),
});
export type BundleChange = z.infer<typeof BundleChangeSchema>;

export const DiffSectionSchema = z.object({
  section: z.enum(["metadata", "activation", "instructions", "body", "tags"]),
  changed: z.boolean(),
  unified: z.string(),
});
export type DiffSection = z.infer<typeof DiffSectionSchema>;

export const DiffResultSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** 全体のunified diff */
  unified: z.string(),
  sections: z.array(DiffSectionSchema),
  bundle: z.array(BundleChangeSchema).optional(),
  stats: z.object({ additions: z.number().int(), deletions: z.number().int() }),
});
export type DiffResult = z.infer<typeof DiffResultSchema>;
