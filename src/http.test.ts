import { createHash } from "node:crypto";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { type CryptoKey, calculateJwkThumbprint, exportJWK, generateKeyPair, type JWTPayload, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { readConfig } from "./config.js";
import { createHttpHandler } from "./http.js";

const config = readConfig({
  CODENSITY_API_URL: "http://localhost:3000",
  MCP_RESOURCE_URL: "http://localhost:3100/mcp",
});
const authorizationServerMetadataUrl = "http://localhost:3000/.well-known/oauth-authorization-server/api/auth";
const authorizationServerMetadata = {
  issuer: config.issuer,
  authorization_endpoint: `${config.issuer}/oauth2/authorize`,
};
const workspacesUrl = "http://localhost:3000/api/v1/organizations/mine";
const handler = createHttpHandler(config);

let privateKey: CryptoKey;
let jwks: { keys: unknown[] };

beforeAll(async () => {
  const keys = await generateKeyPair("ES256");
  privateKey = keys.privateKey;
  jwks = { keys: [{ ...(await exportJWK(keys.publicKey)), kid: "test-key", alg: "ES256" }] };
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === config.jwksUrl) return Response.json(jwks);
      if (url === workspacesUrl) {
        return Response.json({ success: true, data: [{ slug: "acme", name: "Acme", plan: "team", myRole: "owner" }] });
      }
      if (url === authorizationServerMetadataUrl) return Response.json(authorizationServerMetadata);
      return new Response("unavailable", { status: 503 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function signToken(claims: JWTPayload, header: { typ?: string } = { typ: "at+jwt" }) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", kid: "test-key", ...header })
    .setIssuer(config.issuer)
    .setSubject("user-1")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
}

function validToken(overrides: JWTPayload = {}) {
  return signToken({ aud: config.resourceUrl, azp: "client-1", scope: "codensity:read offline_access", ...overrides });
}

async function connectClient(token: string) {
  const transport = new StreamableHTTPClientTransport(new URL(config.resourceUrl), {
    fetch: (url, init) => handler(new Request(url, init)),
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

async function dpopBoundRequestHeaders() {
  const { privateKey: proofKey, publicKey } = await generateKeyPair("ES256");
  const publicJwk = await exportJWK(publicKey);
  const token = await validToken({ cnf: { jkt: await calculateJwkThumbprint(publicJwk) } });
  const proof = await new SignJWT({
    htm: "POST",
    htu: config.resourceUrl,
    jti: crypto.randomUUID(),
    ath: createHash("sha256").update(token).digest("base64url"),
  })
    .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk: publicJwk })
    .setIssuedAt()
    .sign(proofKey);
  return { token, proof };
}

function postMcp(token?: string, headers: Record<string, string> = {}) {
  return handler(
    new Request(config.resourceUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }),
  );
}

describe("MCP endpoint", () => {
  it("answers 401 with the protected-resource metadata URL when no token is sent", async () => {
    const response = await postMcp();

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      'resource_metadata="http://localhost:3100/.well-known/oauth-protected-resource/mcp"',
    );
  });

  it("answers 401 for a token issued for another audience", async () => {
    const response = await postMcp(await validToken({ aud: "http://localhost:3000" }));

    expect(response.status).toBe(401);
  });

  it("answers 401 for a session-style token", async () => {
    const sessionToken = await signToken({ aud: config.resourceUrl, scope: "codensity:read" }, {});

    const response = await postMcp(sessionToken);

    expect(response.status).toBe(401);
  });

  it("answers 401 invalid_token for a DPoP-bound token sent with a valid proof", async () => {
    const { token, proof } = await dpopBoundRequestHeaders();

    const response = await postMcp(undefined, { authorization: `DPoP ${token}`, dpop: proof });

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toMatch(/^Bearer error="invalid_token"/);
  });

  it("answers 403 insufficient_scope for a token without codensity:read", async () => {
    const response = await postMcp(await validToken({ scope: "offline_access" }));

    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toContain('error="insufficient_scope"');
  });

  it("answers 403 for a browser request from another origin", async () => {
    const response = await postMcp(await validToken(), { origin: "https://attacker.example" });

    expect(response.status).toBe(403);
  });

  it("lists all seven tools for a valid token", async () => {
    const client = await connectClient(await validToken());

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "feature_impact",
      "list_features",
      "list_projects",
      "list_workspaces",
      "project_summary",
      "top_features",
      "unused_features",
    ]);
    await client.close();
  });

  it("calls the API with the same access token", async () => {
    const token = await validToken();
    const client = await connectClient(token);

    const result = await client.callTool({ name: "list_workspaces", arguments: {} });

    expect(result.structuredContent).toEqual({
      workspaces: [{ slug: "acme", name: "Acme", plan: "team", myRole: "owner" }],
    });
    const apiCall = vi.mocked(fetch).mock.calls.find(([input]) => String(input) === workspacesUrl);
    expect(new Headers(apiCall?.[1]?.headers).get("authorization")).toBe(`Bearer ${token}`);
    await client.close();
  });
});

describe("discovery", () => {
  it("serves the same protected-resource metadata at both well-known paths", async () => {
    const pathInserted = await handler(new Request("http://localhost:3100/.well-known/oauth-protected-resource/mcp"));
    const root = await handler(new Request("http://localhost:3100/.well-known/oauth-protected-resource"));

    const metadata = await pathInserted.json();
    expect(metadata).toEqual({
      resource: config.resourceUrl,
      authorization_servers: [config.issuer],
      scopes_supported: ["codensity:read"],
      bearer_methods_supported: ["header"],
    });
    expect(await root.json()).toEqual(metadata);
  });

  it("proxies the authorization server metadata", async () => {
    const response = await handler(new Request("http://localhost:3100/.well-known/oauth-authorization-server"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(authorizationServerMetadata);
  });
});
