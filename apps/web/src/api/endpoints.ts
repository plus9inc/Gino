import type {
  BundleInfo,
  CreateInstructionInput,
  CreateProjectInput,
  CreateVersionInput,
  Dashboard,
  DiffResult,
  ExportFormat,
  ExportRequest,
  ExportResult,
  InstructionDetail,
  InstructionListQuery,
  InstructionVersion,
  Project,
  ProjectInstruction,
  ProjectInstructionLinkInput,
  ProjectSummary,
  SkillImportPreview,
  UpdateInstructionInput,
  UpdateProjectInput,
} from "@air/schema";
import { API_BASE_PATH } from "@air/shared";
import { api, apiResponse, qs } from "./client";

const bundlePath = (id: string, version: string) => `/instructions/${id}/versions/${encodeURIComponent(version)}/bundle`;

export const endpoints = {
  importSkill: ({ file, version, changeSummary, dryRun }: {
    file: File; version?: string; changeSummary?: string; dryRun?: boolean;
  }) => {
    const form = new FormData();
    form.set("file", file);
    if (version) form.set("version", version);
    if (changeSummary) form.set("changeSummary", changeSummary);
    return api<SkillImportPreview>("POST", `/imports/skill${dryRun ? "?dryRun=1" : ""}`, form);
  },
  bundleInfo: (id: string, version: string) => api<BundleInfo | null>("GET", `${bundlePath(id, version)}?manifest=1`),
  bundleUrl: (id: string, version: string) => `${API_BASE_PATH}${bundlePath(id, version)}`,

  dashboard: () => api<Dashboard>("GET", "/dashboard"),

  listInstructions: (q: InstructionListQuery) => api<InstructionDetail[]>("GET", `/instructions${qs({ ...q })}`),
  getInstruction: (id: string) => api<InstructionDetail>("GET", `/instructions/${id}`),
  createInstruction: (input: CreateInstructionInput) => api<InstructionDetail>("POST", "/instructions", input),
  updateInstruction: (id: string, input: UpdateInstructionInput) =>
    api<InstructionDetail>("PUT", `/instructions/${id}`, input),
  deleteInstruction: (id: string) => api<void>("DELETE", `/instructions/${id}`),

  listVersions: (id: string) => api<InstructionVersion[]>("GET", `/instructions/${id}/versions`),
  createVersion: (id: string, input: CreateVersionInput) =>
    api<InstructionVersion>("POST", `/instructions/${id}/versions`, input),
  diff: (id: string, from: string, to: string) =>
    api<DiffResult & { meta: string }>("GET", `/instructions/${id}/diff${qs({ from, to })}`),

  listProjects: () => api<ProjectSummary[]>("GET", "/projects"),
  getProject: (id: string) => api<Project>("GET", `/projects/${id}`),
  createProject: (input: CreateProjectInput) => api<Project>("POST", "/projects", input),
  updateProject: (id: string, input: UpdateProjectInput) => api<Project>("PUT", `/projects/${id}`, input),
  deleteProject: (id: string) => api<void>("DELETE", `/projects/${id}`),
  listProjectInstructions: (id: string) => api<ProjectInstruction[]>("GET", `/projects/${id}/instructions`),
  linkProjectInstruction: (id: string, input: ProjectInstructionLinkInput) =>
    api<ProjectInstruction[]>("POST", `/projects/${id}/instructions`, input),
  unlinkProjectInstruction: (id: string, instructionId: string) =>
    api<void>("DELETE", `/projects/${id}/instructions/${instructionId}`),

  exportFormats: () => api<Array<{ format: ExportFormat; label: string }>>("GET", "/exports/formats"),
  exportZip: (input: ExportRequest) => apiResponse("POST", "/exports", { ...input, format: "claude-skill" }),
  export: (input: ExportRequest) => api<ExportResult>("POST", "/exports", input),
};
