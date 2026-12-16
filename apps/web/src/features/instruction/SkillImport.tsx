import { Alert, Button, FileInput, Group, Modal, ScrollArea, Stack, Text, TextInput, Title } from "@mantine/core";
import { VersionStringSchema } from "@air/schema";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { endpoints } from "../../api/endpoints";
import { notifyError, notifySuccess } from "../../components/notify";
import { useInvalidatingMutation } from "../../hooks/queries";
import { BundleFiles } from "./BundleFiles";

export function SkillImport() {
  const [opened, setOpened] = useState(false);
  return (
    <>
      <Button variant="default" onClick={() => setOpened(true)}>Skill を Import</Button>
      <Modal opened={opened} onClose={() => setOpened(false)} title="Skill を Import" size="lg">
        {opened && <SkillImportForm />}
      </Modal>
    </>
  );
}

function SkillImportForm() {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [version, setVersion] = useState("");
  const [changeSummary, setChangeSummary] = useState("");
  const preview = useMutation({ mutationFn: (selected: File) => endpoints.importSkill({ file: selected, dryRun: true }) });
  const save = useInvalidatingMutation(endpoints.importSkill);
  const data = preview.data;
  const pending = preview.isPending || save.isPending;
  const effectiveVersion = version.trim() || data?.version || "";
  const parsedVersion = VersionStringSchema.safeParse(effectiveVersion);
  const duplicate = parsedVersion.success && data?.existingVersions.includes(parsedVersion.data);

  return (
    <Stack>
      <FileInput
        label="Skill ZIP"
        accept=".zip,application/zip"
        value={file}
        disabled={pending}
        onChange={(selected) => {
          setFile(selected);
          setVersion("");
          setChangeSummary("");
          preview.reset();
          if (selected) preview.mutate(selected, { onError: notifyError });
        }}
      />
      {preview.isPending && <Text size="sm">ZIP を検証中…</Text>}
      {data && (
        <>
          <div>
            <Title order={4}>{data.name}</Title>
            <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>{data.description}</Text>
          </div>
          <Text size="sm" fw={600}>{data.instructionId ? "既存の Instruction に Version を追加" : "新規 Instruction を作成"}</Text>
          {data.warnings.map((warning) => <Alert key={warning} color="yellow">{warning}</Alert>)}
          {data.manifest.length ? (
            <ScrollArea.Autosize mah={240}><BundleFiles files={data.manifest} /></ScrollArea.Autosize>
          ) : <Text size="sm" c="dimmed">Bundle ファイルなし</Text>}
          <TextInput
            label="Version"
            required
            placeholder={data.version ?? "1.2.0"}
            value={version}
            disabled={pending}
            error={duplicate ? "この Version は既に存在します" :
              effectiveVersion && !parsedVersion.success ? "SemVer 形式 (例 1.2.0) で入力してください" : undefined}
            onChange={(event) => setVersion(event.currentTarget.value)}
          />
          <TextInput
            label="Change summary"
            maxLength={2000}
            value={changeSummary}
            disabled={pending}
            onChange={(event) => setChangeSummary(event.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button
              loading={save.isPending}
              disabled={!file || !parsedVersion.success || duplicate}
              onClick={() => save.mutate({ file: file!, version: effectiveVersion, changeSummary }, {
                onSuccess: (result) => {
                  notifySuccess(`v${result.version} を Import しました`);
                  navigate(`/instructions/${result.instructionId}?tab=bundle`);
                },
                onError: notifyError,
              })}
            >
              Import
            </Button>
          </Group>
        </>
      )}
    </Stack>
  );
}
