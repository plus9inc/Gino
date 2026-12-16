import { Card, Grid, MultiSelect, SegmentedControl, Select, Stack, Title } from "@mantine/core";
import type { ExportFormat, ExportRequest } from "@air/schema";
import { useMemo, useState } from "react";
import { ExportPreview } from "../features/export/ExportPreview";
import { useInstructions, useProjects } from "../hooks/queries";

export function ExportPage() {
  const [mode, setMode] = useState<"instructions" | "project">("project");
  const [format, setFormat] = useState<ExportFormat>("markdown");
  const [instructionIds, setInstructionIds] = useState<string[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const instructions = useInstructions();
  const projects = useProjects();

  const request = useMemo<ExportRequest>(
    () =>
      mode === "project"
        ? { projectId: projectId ?? undefined, format }
        : { instructionIds, format },
    [mode, projectId, instructionIds, format],
  );
  const enabled = mode === "project" ? Boolean(projectId) : instructionIds.length > 0;

  return (
    <Stack>
      <Title order={2}>Export</Title>
      <Grid>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Card withBorder>
            <Stack>
              <SegmentedControl
                value={mode}
                onChange={(v) => setMode(v as typeof mode)}
                data={[
                  { value: "project", label: "Project" },
                  { value: "instructions", label: "Instructions" },
                ]}
              />
              {mode === "project" ? (
                <Select
                  label="Project"
                  placeholder="Projectを選択"
                  searchable
                  data={(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
                  value={projectId}
                  onChange={setProjectId}
                />
              ) : (
                <MultiSelect
                  label="Instructions"
                  placeholder="選択した順に出力"
                  searchable
                  data={(instructions.data ?? []).map((i) => ({ value: i.id, label: i.displayName }))}
                  value={instructionIds}
                  onChange={setInstructionIds}
                />
              )}
              <Select
                label="Format"
                data={[
                  { value: "markdown", label: "Generic Markdown" },
                  { value: "claude-skill", label: "Claude Skill (zip)" },
                ]}
                value={format}
                onChange={(value) => setFormat(value === "claude-skill" ? value : "markdown")}
                allowDeselect={false}
              />
            </Stack>
          </Card>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Card withBorder>
            <ExportPreview request={request} enabled={enabled} />
          </Card>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}
