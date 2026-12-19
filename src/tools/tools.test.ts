import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type ApiClient, ApiError, createApiClient } from "../api-client.js";
import { buildServer } from "../server.js";

const responses: Record<string, unknown> = {
  "/organizations/mine": [
    { id: "org-1", slug: "acme", name: "Acme", plan: "team", myRole: "owner", subscription: null, entitlements: {} },
  ],
  "/projects": [
    { id: "project-1", organizationId: "org-1", slug: "web", name: "Web", description: null, environments: [] },
  ],
  "/projects/web/features": [
    { id: "feature-1", projectId: "project-1", key: "checkout-flow", name: "Checkout Flow", status: "active" },
  ],
  "/analytics/projects/web/summary": { totalCalls: 12, totalCo2Grams: 1.5 },
  "/analytics/projects/web/rankings": [
    { featureKey: "checkout-flow", totalEnergyKwh: 0.002, totalCo2Grams: 0.8 },
    { featureKey: "search", totalEnergyKwh: 0.001, totalCo2Grams: 0.4 },
  ],
  "/analytics/projects/web/dead-features": [{ featureKey: "old-banner" }],
  "/analytics/features/checkout-flow/usage": [{ date: "2026-12-17", totalCalls: 12 }],
  "/analytics/features/checkout-flow/sustainability": [{ date: "2026-12-17", co2Grams: 1.5 }],
};

const get = vi.fn<(path: string, query: Record<string, string>) => Promise<unknown>>();
let client: Client;

async function callTool(name: string, args: Record<string, unknown> = {}) {
  return client.callTool({ name, arguments: args });
}

beforeEach(async () => {
  get.mockReset();
  get.mockImplementation(async (path) => responses[path]);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await buildServer({ get } as ApiClient).connect(serverTransport);
  client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(clientTransport);
});

describe("project tools", () => {
  it("list_workspaces lists the user's workspaces", async () => {
    const result = await callTool("list_workspaces");

    expect(get).toHaveBeenCalledWith("/organizations/mine", {});
    expect(result.structuredContent).toEqual({
      workspaces: responses["/organizations/mine"],
    });
    expect(result.content).toEqual([{ type: "text", text: JSON.stringify(result.structuredContent) }]);
  });

  it("list_projects passes the workspace as orgSlug", async () => {
    const result = await callTool("list_projects", { workspaceSlug: "acme" });

    expect(get).toHaveBeenCalledWith("/projects", { orgSlug: "acme" });
    expect(result.structuredContent).toEqual({ projects: responses["/projects"] });
  });

  it("list_features reads the project's features", async () => {
    const result = await callTool("list_features", { workspaceSlug: "acme", projectSlug: "web" });

    expect(get).toHaveBeenCalledWith("/projects/web/features", { orgSlug: "acme" });
    expect(result.structuredContent).toEqual({ features: responses["/projects/web/features"] });
  });

  it("rejects a project slug that is not a slug", async () => {
    const result = await callTool("list_features", { workspaceSlug: "acme", projectSlug: "../admin" });

    expect(result.isError).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });
});

describe("analytics tools", () => {
  it("project_summary defaults to 30 days", async () => {
    const result = await callTool("project_summary", { workspaceSlug: "acme", projectSlug: "web" });

    expect(get).toHaveBeenCalledWith("/analytics/projects/web/summary", { orgSlug: "acme", days: "30" });
    expect(result.structuredContent).toEqual({ summary: responses["/analytics/projects/web/summary"] });
  });

  it("top_features returns the highest-CO2e features up to the limit", async () => {
    const result = await callTool("top_features", { workspaceSlug: "acme", projectSlug: "web", days: 7, limit: 1 });

    expect(get).toHaveBeenCalledWith("/analytics/projects/web/rankings", { orgSlug: "acme", days: "7" });
    expect(result.structuredContent).toEqual({
      topFeatures: [{ featureKey: "checkout-flow", totalEnergyKwh: 0.002, totalCo2Grams: 0.8 }],
    });
  });

  it("top_features rejects a limit above 50", async () => {
    const result = await callTool("top_features", { workspaceSlug: "acme", projectSlug: "web", limit: 51 });

    expect(result.isError).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });

  it("project_summary rejects more than 365 days", async () => {
    const result = await callTool("project_summary", { workspaceSlug: "acme", projectSlug: "web", days: 366 });

    expect(result.isError).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });

  it("unused_features reads the project's unused features", async () => {
    const result = await callTool("unused_features", { workspaceSlug: "acme", projectSlug: "web", days: 90 });

    expect(get).toHaveBeenCalledWith("/analytics/projects/web/dead-features", { orgSlug: "acme", days: "90" });
    expect(result.structuredContent).toEqual({ unusedFeatures: responses["/analytics/projects/web/dead-features"] });
  });

  it("feature_impact merges usage and sustainability into one result", async () => {
    const result = await callTool("feature_impact", {
      workspaceSlug: "acme",
      projectSlug: "web",
      featureKey: "checkout-flow",
      days: 14,
    });

    const query = { orgSlug: "acme", projectSlug: "web", days: "14" };
    expect(get).toHaveBeenCalledWith("/analytics/features/checkout-flow/usage", query);
    expect(get).toHaveBeenCalledWith("/analytics/features/checkout-flow/sustainability", query);
    expect(result.structuredContent).toEqual({
      usage: responses["/analytics/features/checkout-flow/usage"],
      sustainability: responses["/analytics/features/checkout-flow/sustainability"],
    });
  });

  it("feature_impact keeps the usage when the plan does not include sustainability", async () => {
    get.mockImplementation(async (path) => {
      if (path.endsWith("/sustainability")) throw new ApiError(403, "This feature requires the team plan");
      return responses[path];
    });

    const result = await callTool("feature_impact", {
      workspaceSlug: "acme",
      projectSlug: "web",
      featureKey: "checkout-flow",
    });

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({
      usage: responses["/analytics/features/checkout-flow/usage"],
      sustainabilityError: "This feature requires the team plan",
    });
  });

  it("feature_impact fails when the usage cannot be read", async () => {
    get.mockImplementation(async (path) => {
      if (path.endsWith("/usage")) throw new ApiError(404, "Feature not found");
      return responses[path];
    });

    const result = await callTool("feature_impact", {
      workspaceSlug: "acme",
      projectSlug: "web",
      featureKey: "checkout-flow",
    });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "Feature not found" }]);
  });
});

describe("API errors", () => {
  it("returns the plan message when the plan does not include the feature", async () => {
    get.mockRejectedValue(new ApiError(403, "This feature requires the team plan"));

    const result = await callTool("unused_features", { workspaceSlug: "acme", projectSlug: "web" });

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "This feature requires the team plan" }]);
  });

  it("returns the API's message for a banned account", async () => {
    get.mockRejectedValue(new ApiError(403, "Your account has been suspended. Contact support."));

    const result = await callTool("list_workspaces");

    expect(result.isError).toBe(true);
    expect(result.content).toEqual([{ type: "text", text: "Your account has been suspended. Contact support." }]);
  });
});

describe("API client", () => {
  const api = createApiClient({ apiUrl: "http://localhost:3000", accessToken: "token-1" });

  function respondWith(response: () => Response | Promise<Response>) {
    const fetchMock = vi.fn(async () => response());
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends the access token and returns the unwrapped data", async () => {
    const fetchMock = respondWith(() => Response.json({ success: true, data: [{ slug: "web" }] }));

    const projects = await api.get("/projects", { orgSlug: "acme" });

    expect(projects).toEqual([{ slug: "web" }]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("http://localhost:3000/api/v1/projects?orgSlug=acme");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer token-1");
  });

  it("throws an ApiError carrying the API's status and message", async () => {
    respondWith(() =>
      Response.json(
        { success: false, error: { code: 403, message: "This feature requires the team plan" } },
        { status: 403 },
      ),
    );

    const failure = await api.get("/projects", { orgSlug: "acme" }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 403, message: "This feature requires the team plan" });
  });

  it("answers 502 with a plain message when the API cannot be reached", async () => {
    respondWith(() => {
      throw new TypeError("fetch failed");
    });

    const failure = await api.get("/projects", { orgSlug: "acme" }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 502, message: "Codensity could not be reached. Try again shortly." });
  });
});
