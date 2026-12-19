import { createMcpProtectedRequestHandler } from "@better-auth/mcp";
import {
  type AuthInfo,
  bearerAuthChallengeResponse,
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  type McpRequestContext,
  OAuthError,
  OAuthErrorCode,
  originValidationResponse,
} from "@modelcontextprotocol/server";

import { createApiClient } from "./api-client.js";
import type { McpConfig } from "./config.js";
import { buildServer } from "./server.js";

type RequestHandler = (request: Request) => Response | Promise<Response>;

const READ_SCOPE = "codensity:read";
const ACCESS_TOKEN_TYPE = "at+jwt";
const PROTECTED_RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";
const AUTHORIZATION_SERVER_METADATA_PATH = "/.well-known/oauth-authorization-server";
const UPSTREAM_TIMEOUT_MS = 5000;

function accessTokenOf(request: Request): string {
  return (request.headers.get("authorization") ?? "").replace(/^\S+\s+/, "");
}

function verifiedAccessToken({ authInfo }: McpRequestContext): string {
  if (!authInfo) throw new Error("MCP request reached the server without a verified access token");
  return authInfo.token;
}

async function proxyJson(url: string): Promise<Response> {
  try {
    const upstream = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!upstream.ok) throw new Error(`Upstream answered ${upstream.status}`);
    return Response.json(await upstream.json());
  } catch {
    return Response.json({ error: "Authorization server metadata is unavailable" }, { status: 502 });
  }
}

export function createHttpHandler(config: McpConfig): (request: Request) => Promise<Response> {
  const resourceUrl = new URL(config.resourceUrl);
  const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(resourceUrl);

  const resourceMetadata = {
    resource: config.resourceUrl,
    authorization_servers: [config.issuer],
    scopes_supported: [READ_SCOPE],
    bearer_methods_supported: ["header"],
  };

  const authorizationServerMetadataUrl = `${config.apiUrl}${AUTHORIZATION_SERVER_METADATA_PATH}${new URL(config.issuer).pathname}`;

  const mcpHandler = createMcpHandler(
    (context) => buildServer(createApiClient({ apiUrl: config.apiUrl, accessToken: verifiedAccessToken(context) })),
    { onerror: (error) => console.error("MCP request failed:", error) },
  );

  const protectedMcp = createMcpProtectedRequestHandler(
    {
      issuer: config.issuer,
      audience: config.resourceUrl,
      jwksUrl: config.jwksUrl,
      requiredScopes: [READ_SCOPE],
      jwtVerifyOptions: { typ: ACCESS_TOKEN_TYPE, requiredClaims: ["azp"] },
    },
    (request, claims) => {
      if (claims.cnf !== undefined) {
        const error = new OAuthError(OAuthErrorCode.InvalidToken, "Only bearer access tokens are accepted");
        return bearerAuthChallengeResponse(error, { requiredScopes: [READ_SCOPE], resourceMetadataUrl });
      }

      const authInfo: AuthInfo = {
        token: accessTokenOf(request),
        clientId: String(claims.azp),
        scopes: String(claims.scope).split(" "),
        expiresAt: claims.exp,
      };

      return mcpHandler.fetch(request, { authInfo });
    },
  );

  const routes: Record<string, RequestHandler> = {
    [new URL(resourceMetadataUrl).pathname]: () => Response.json(resourceMetadata),
    [PROTECTED_RESOURCE_METADATA_PATH]: () => Response.json(resourceMetadata),
    [AUTHORIZATION_SERVER_METADATA_PATH]: () => proxyJson(authorizationServerMetadataUrl),
    [resourceUrl.pathname]: (request) =>
      originValidationResponse(request, [resourceUrl.hostname]) ?? protectedMcp(request),
  };

  return async (request) => {
    const route = routes[new URL(request.url).pathname];
    return route ? route(request) : new Response("Not found", { status: 404 });
  };
}
