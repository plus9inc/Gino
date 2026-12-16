import type { ExportFormat, ExportResult, InstructionContent, Scope, Status } from "@air/schema";

/** Exporterに渡す、Canonical Instruction の1件 */
export interface ExportItem {
  name: string;
  displayName: string;
  description: string;
  scope: Scope;
  status: Status;
  version: string;
  content: InstructionContent;
  bundle?: ExportFile[];
}

export interface ExportInput {
  /** Project Profile からのExportの場合のProject情報 */
  project?: { name: string; description: string };
  items: ExportItem[];
  /** 出力に埋め込む生成日時 (テストで固定するため注入可能) */
  generatedAt?: Date;
}

export interface ExportFile {
  path: string;
  content: string | Uint8Array;
  mode: number;
}

export interface FileExportResult {
  format: ExportFormat;
  filename: string;
  mimeType: string;
  files: ExportFile[];
}

export interface Exporter {
  readonly format: ExportFormat;
  readonly label: string;
  export(input: ExportInput): ExportResult | FileExportResult;
}
