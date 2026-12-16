import { parseDocument, stringify } from "yaml";
import type { Exporter, ExportInput, ExportItem, FileExportResult } from "./types";

export function parseSkillMarkdown(markdown: string) {
  const text = markdown.replace(/\r\n?/g, "\n");
  const opening = /^\uFEFF?---[ \t]*\n/.exec(text);
  const closing = opening && /^---[ \t]*(?:\n|$)/m.exec(text.slice(opening[0].length));
  if (!opening || !closing) throw new Error("Expected YAML frontmatter delimited by ---");

  const start = opening[0].length;
  const end = start + closing.index + closing[0].length;
  const document = parseDocument(text.slice(start, start + closing.index));
  if (document.errors.length || document.warnings.length) {
    throw new Error((document.errors[0] ?? document.warnings[0])!.message);
  }

  const fields: unknown = document.toJS({ mapAsMap: true, maxAliasCount: 100 });
  if (!(fields instanceof Map) || [...fields.keys()].some((key) => typeof key !== "string")) {
    throw new Error("Frontmatter must be a mapping with string keys");
  }
  const name: unknown = fields.get("name");
  const description: unknown = fields.get("description");
  if (typeof name !== "string" || !name || typeof description !== "string" || !description.trim()) {
    throw new Error("Frontmatter requires a name and a description");
  }
  fields.delete("name");
  fields.delete("description");

  const frontmatter = JSON.parse(JSON.stringify(Object.fromEntries(fields), (_key, value: unknown) => {
    if (value instanceof Map) {
      if ([...value.keys()].some((key) => typeof key !== "string")) {
        throw new Error("Frontmatter mappings must use string keys");
      }
      return Object.fromEntries(value);
    }
    if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Frontmatter numbers must be finite");
    return value;
  })) as Record<string, unknown>;

  return {
    name,
    description,
    body: text.slice(end),
    skill: {
      frontmatter,
      frontmatterOrder: [...fields.keys()] as string[],
      frontmatterSource: text.slice(0, end),
    },
  };
}

function sortedJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      return Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return item;
  });
}

function renderSkill(item: ExportItem): string {
  const { body, skill } = item.content;
  const extras = skill?.frontmatter ?? {};
  if (skill?.frontmatterSource) {
    try {
      const original = parseSkillMarkdown(skill.frontmatterSource);
      if (original.name === item.name && original.description === item.description &&
          sortedJson(original.skill.frontmatter) === sortedJson(extras) &&
          JSON.stringify(original.skill.frontmatterOrder) === JSON.stringify(skill.frontmatterOrder)) {
        const source = original.skill.frontmatterSource;
        return source + (body && !source.endsWith("\n") ? "\n" : "") + body;
      }
    } catch {
      // Use the structured fields when source formatting is unavailable.
    }
  }

  const metadata = new Map<string, unknown>([["name", item.name], ["description", item.description]]);
  for (const key of new Set([...(skill?.frontmatterOrder ?? []), ...Object.keys(extras)])) {
    if (Object.hasOwn(extras, key) && !metadata.has(key)) metadata.set(key, extras[key]);
  }
  return `---\n${stringify(metadata, { lineWidth: 0 })}---\n${body}`;
}

export class ClaudeSkillExporter implements Exporter {
  readonly format = "claude-skill";
  readonly label = "Claude Skill (zip)";

  export({ items }: ExportInput): FileExportResult {
    return {
      format: this.format,
      filename: items.length === 1 ? `${items[0]!.name}.zip` : "skills.zip",
      mimeType: "application/zip",
      files: items.flatMap((item) => [
        { path: `${item.name}/SKILL.md`, content: renderSkill(item), mode: item.content.skill?.mode ?? 0o644 },
        ...(item.bundle ?? []).map((file) => ({ ...file, path: `${item.name}/${file.path}` })),
      ]),
    };
  }
}
