import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { API_BASE_PATH, type ApiErrorBody } from "@air/shared";
import type { Database } from "./db/client";
import { LocalBundleStorage, type BundleStorage } from "./bundles/storage";
import { importRoutes } from "./routes/imports";
import { SkillImportService } from "./services/skill-import-service";
import { AppError } from "./errors";
import { InstructionRepository } from "./repositories/instruction-repository";
import { ProjectRepository } from "./repositories/project-repository";
import { instructionRoutes } from "./routes/instructions";
import { dashboardRoutes } from "./routes/dashboard";
import { exportRoutes } from "./routes/exports";
import { projectRoutes } from "./routes/projects";
import { DashboardService } from "./services/dashboard-service";
import { ExportService } from "./services/export-service";
import { InstructionService } from "./services/instruction-service";
import { ProjectService } from "./services/project-service";

export interface AppOptions {
  db: Database;
  corsOrigin?: string[];
  log?: boolean;
  bundleStorage?: BundleStorage;
}

export function createApp({ db, corsOrigin = [], log = false, bundleStorage = new LocalBundleStorage() }: AppOptions) {
  const api = new Hono();

  const instructionRepo = new InstructionRepository(db);
  const projectRepo = new ProjectRepository(db);
  const instructionService = new InstructionService(instructionRepo, bundleStorage);
  const projectService = new ProjectService(projectRepo, instructionRepo);
  const exportService = new ExportService(instructionRepo, projectService, bundleStorage);
  const dashboardService = new DashboardService(instructionRepo, projectRepo);

  api.get("/health", (c) => c.json({ ok: true }));
  api.route("/imports", importRoutes(new SkillImportService(instructionRepo, bundleStorage)));
  api.route("/instructions", instructionRoutes(instructionService));
  api.route("/projects", projectRoutes(projectService));
  api.route("/exports", exportRoutes(exportService));
  api.route("/dashboard", dashboardRoutes(dashboardService));

  const app = new Hono();
  if (log) app.use(logger());
  if (corsOrigin.length) app.use("/api/*", cors({ origin: corsOrigin }));

  app.route(API_BASE_PATH, api);

  app.notFound((c) => c.json<ApiErrorBody>({ error: { code: "NOT_FOUND", message: "Route not found" } }, 404));
  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json<ApiErrorBody>(
        { error: { code: err.code, message: err.message, details: err.details } },
        err.status,
      );
    }
    console.error(err);
    return c.json<ApiErrorBody>({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } }, 500);
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
