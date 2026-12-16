import type { ExportFormat } from "@air/schema";
import { ClaudeSkillExporter } from "./claude-skill";
import { MarkdownExporter } from "./markdown";
import type { Exporter } from "./types";

export * from "./types";
export { MarkdownExporter, renderItem } from "./markdown";

export { ClaudeSkillExporter, parseSkillMarkdown } from "./claude-skill";

const registry = {
  markdown: new MarkdownExporter(),
  "claude-skill": new ClaudeSkillExporter(),
} satisfies Record<ExportFormat, Exporter>;

export function getExporter<Format extends ExportFormat>(format: Format): (typeof registry)[Format] {
  return registry[format];
}

export function listExporters(): Array<{ format: ExportFormat; label: string }> {
  return Object.values(registry).map((e) => ({ format: e.format, label: e.label }));
}
