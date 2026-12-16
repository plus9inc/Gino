import { Code, Table } from "@mantine/core";
import type { BundleFile } from "@air/schema";

export function BundleFiles({ files }: { files: BundleFile[] }) {
  return (
    <Table.ScrollContainer minWidth={340}>
      <Table>
        <Table.Thead>
          <Table.Tr><Table.Th>Path</Table.Th><Table.Th>Size</Table.Th><Table.Th>Mode</Table.Th></Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {files.map((file) => (
            <Table.Tr key={file.path}>
              <Table.Td><Code>{file.path}</Code></Table.Td>
              <Table.Td>{file.size.toLocaleString()} B</Table.Td>
              <Table.Td><Code>{file.mode.toString(8).padStart(4, "0")}</Code></Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
