import { InstructionContentSchema } from "@air/schema";
import { describe, expect, it } from "vitest";
import { ClaudeSkillExporter, parseSkillMarkdown, type ExportItem } from "../src";

const styled = [
  "---",
  "# keep quotes, comments, key order, and multiline style",
  "allowed-tools: [Bash, Read]",
  'name: "test-skill"',
  "description: >-",
  "  Inspect a file",
  "  before editing it.",
  "metadata:",
  "  status: 'draft'",
  "---",
  "",
  "Body  ",
  "",
].join("\r\n");

function fromMarkdown(markdown: string): ExportItem {
  const parsed = parseSkillMarkdown(markdown);
  return {
    name: parsed.name,
    description: parsed.description,
    displayName: "Test Skill",
    scope: "general",
    status: "draft",
    version: "1.0.0",
    content: InstructionContentSchema.parse({ body: parsed.body, skill: parsed.skill }),
  };
}

describe("ClaudeSkillExporter", () => {
  const exporter = new ClaudeSkillExporter();

  it("preserves imported YAML presentation and Markdown whitespace through JSON serialization", () => {
    const item = fromMarkdown(styled);
    item.content = InstructionContentSchema.parse(JSON.parse(JSON.stringify(item.content)));
    const [skill] = exporter.export({ items: [item] }).files;
    expect(skill?.content).toBe(styled.replaceAll("\r\n", "\n"));
  });

  it("regenerates YAML in canonical order after edits and omits registry-only fields", () => {
    const item = fromMarkdown(styled);
    item.name = "edited-skill";
    item.description = "Edited description";
    item.content.activation.when.push("activate");
    item.content.instructions.push("rule");
    item.content.tags.push("tag");
    const [skill] = exporter.export({ items: [item] }).files;
    expect(skill?.content).toBe([
      "---",
      "name: edited-skill",
      "description: Edited description",
      "allowed-tools:",
      "  - Bash",
      "  - Read",
      "metadata:",
      "  status: draft",
      "---",
      "",
      "Body  ",
      "",
    ].join("\n"));
  });
});
