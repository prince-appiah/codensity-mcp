import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { type ApiClient, ApiError } from "../api-client.js";
import { days, featureKey, projectSlug, workspaceSlug } from "./inputs.js";
import { toolResult } from "./tool-result.js";

const projectPeriod = z.object({ workspaceSlug, projectSlug, days });

export function registerAnalyticsTools(server: McpServer, api: ApiClient): void {
  server.registerTool(
    "project_summary",
    {
      description:
        "Returns a project's totals over the last given number of days: calls, energy use in kWh, CO2e in grams and the number of features.",
      inputSchema: projectPeriod,
    },
    ({ workspaceSlug, projectSlug, days }) =>
      toolResult(async () => ({
        summary: await api.get(`/analytics/projects/${projectSlug}/summary`, {
          orgSlug: workspaceSlug,
          days: String(days),
        }),
      })),
  );

  server.registerTool(
    "top_features",
    {
      description:
        "Returns the features in a project with the highest CO2e over the last given number of days, highest first, with each feature's name, key, energy use in kWh and CO2e in grams.",
      inputSchema: projectPeriod.extend({
        limit: z.number().int().min(1).max(50).default(10).describe("Number of features to return"),
      }),
    },
    ({ workspaceSlug, projectSlug, days, limit }) =>
      toolResult(async () => ({
        topFeatures: (
          await api.get<unknown[]>(`/analytics/projects/${projectSlug}/rankings`, {
            orgSlug: workspaceSlug,
            days: String(days),
          })
        ).slice(0, limit),
      })),
  );

  server.registerTool(
    "unused_features",
    {
      description: "Returns the features in a project that had no calls over the last given number of days.",
      inputSchema: projectPeriod,
    },
    ({ workspaceSlug, projectSlug, days }) =>
      toolResult(async () => ({
        unusedFeatures: await api.get(`/analytics/projects/${projectSlug}/dead-features`, {
          orgSlug: workspaceSlug,
          days: String(days),
        }),
      })),
  );

  server.registerTool(
    "feature_impact",
    {
      description:
        "Returns one feature's daily calls and execution times, and its daily energy use in kWh and CO2e in grams, over the last given number of days.",
      inputSchema: projectPeriod.extend({ featureKey }),
    },
    ({ workspaceSlug, projectSlug, featureKey, days }) =>
      toolResult(async () => {
        const query = { orgSlug: workspaceSlug, projectSlug, days: String(days) };
        const [usage, sustainability] = await Promise.allSettled([
          api.get(`/analytics/features/${featureKey}/usage`, query),
          api.get(`/analytics/features/${featureKey}/sustainability`, query),
        ]);
        if (usage.status === "rejected") throw usage.reason;
        if (sustainability.status === "fulfilled") return { usage: usage.value, sustainability: sustainability.value };
        // Sustainability is plan-gated, so the usage the plan allows is still returned.
        if (!(sustainability.reason instanceof ApiError)) throw sustainability.reason;
        return { usage: usage.value, sustainabilityError: sustainability.reason.message };
      }),
  );
}
