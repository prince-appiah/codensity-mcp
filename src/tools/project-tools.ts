import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { ApiClient } from "../api-client.js";
import { projectSlug, workspaceSlug } from "./inputs.js";
import { toolResult } from "./tool-result.js";

export function registerProjectTools(server: McpServer, api: ApiClient): void {
  server.registerTool(
    "list_workspaces",
    {
      description:
        "Lists the Codensity workspaces you belong to, with each workspace's slug, name, plan and your role.",
      inputSchema: z.object({}),
    },
    () => toolResult(async () => ({ workspaces: await api.get("/organizations/mine", {}) })),
  );

  server.registerTool(
    "list_projects",
    {
      description: "Lists the projects in a workspace, with each project's slug, name and description.",
      inputSchema: z.object({ workspaceSlug }),
    },
    ({ workspaceSlug }) =>
      toolResult(async () => ({ projects: await api.get("/projects", { orgSlug: workspaceSlug }) })),
  );

  server.registerTool(
    "list_features",
    {
      description: "Lists the features tracked in a project, with each feature's key, name and status.",
      inputSchema: z.object({ workspaceSlug, projectSlug }),
    },
    ({ workspaceSlug, projectSlug }) =>
      toolResult(async () => ({
        features: await api.get(`/projects/${projectSlug}/features`, { orgSlug: workspaceSlug }),
      })),
  );
}
