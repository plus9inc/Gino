import { Button, Group, Select, Stack, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { endpoints } from "../../api/endpoints";
import { QueryState } from "../../components/QueryState";
import { useVersions } from "../../hooks/queries";
import { BundleFiles } from "./BundleFiles";

export function VersionBundle({ instructionId, currentVersion }: { instructionId: string; currentVersion?: string }) {
  const [selected, setSelected] = useState<string | null>(null);
  const version = selected ?? currentVersion ?? "";
  const versions = useVersions(instructionId);
  const bundle = useQuery({
    queryKey: ["instructions", "bundle", instructionId, version],
    queryFn: () => endpoints.bundleInfo(instructionId, version),
    enabled: !!version,
  });

  return (
    <Stack>
      <QueryState query={versions}>
        {(rows) => (
          <Select
            label="Version"
            data={rows.map((row) => ({ value: row.version, label: `v${row.version}` }))}
            value={version}
            onChange={setSelected}
            allowDeselect={false}
            w={200}
          />
        )}
      </QueryState>
      {version && (
        <QueryState query={bundle}>
          {(info) => info ? (
            <>
              <BundleFiles files={info.manifest} />
              <Group>
                <Button component="a" href={endpoints.bundleUrl(instructionId, version)} variant="default">
                  Download Bundle
                </Button>
              </Group>
            </>
          ) : <Text c="dimmed" size="sm">この Version に Bundle はありません。</Text>}
        </QueryState>
      )}
    </Stack>
  );
}
