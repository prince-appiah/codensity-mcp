import { createRequire } from "node:module";

import { McpServer } from "@modelcontextprotocol/server";

import type { ApiClient } from "./api-client.js";
import { registerAnalyticsTools } from "./tools/analytics-tools.js";
import { registerProjectTools } from "./tools/project-tools.js";

const { version } = createRequire(import.meta.url)("../package.json") as { version: string };

export function buildServer(api: ApiClient): McpServer {
  const server = new McpServer({ name: "codensity", version });
  registerProjectTools(server, api);
  registerAnalyticsTools(server, api);

  return server;
}
