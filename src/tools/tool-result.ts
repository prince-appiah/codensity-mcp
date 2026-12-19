import type { CallToolResult } from "@modelcontextprotocol/server";

import { ApiError } from "../api-client.js";

export async function toolResult(load: () => Promise<Record<string, unknown>>): Promise<CallToolResult> {
  try {
    const result = await load();
    return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { isError: true, content: [{ type: "text", text: error.message }] };
  }
}
