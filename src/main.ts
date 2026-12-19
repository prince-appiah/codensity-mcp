import { createServer } from "node:http";

import { toNodeHandler } from "@modelcontextprotocol/node";

import { readConfig } from "./config.js";
import { createHttpHandler } from "./http.js";

const config = readConfig(process.env);
const handler = toNodeHandler({ fetch: createHttpHandler(config) }, { onerror: console.error });

createServer((request, response) => void handler(request, response)).listen(config.port, () => {
  console.log(`Codensity MCP server listening on port ${config.port}`);
});
