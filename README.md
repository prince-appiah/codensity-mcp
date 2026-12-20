# @codensity/mcp

A remote MCP server that gives coding assistants read-only access to your Codensity workspaces, projects and feature metrics.

## Environment

| Variable             | Required | Example                     |
| -------------------- | -------- | --------------------------- |
| `CODENSITY_API_URL`  | yes      | `http://localhost:3000`     |
| `CODENSITY_AUTH_URL` | no       | `http://localhost:3001`     |
| `MCP_RESOURCE_URL`   | yes      | `http://localhost:3100/mcp` |
| `PORT`               | no       | `3100` (default)            |

`CODENSITY_AUTH_URL` is the origin that signs users in, when it differs from the API's. It defaults to `CODENSITY_API_URL`.

`MCP_RESOURCE_URL` is the public URL of this server's `/mcp` endpoint.

## How it's built

### Sign-in

- OAuth 2.1 with PKCE.
- The assistant identifies itself with a client metadata document.
- The user approves it on a consent page.
- The assistant receives a short-lived access token issued for this server only.

### Token checks

- Every request verifies the token's signature, issuer, audience, type and `codensity:read` scope.
<!-- - Session tokens and DPoP-bound tokens are refused. -->
- A request without a token gets a 401 that points to the protected-resource metadata, so assistants discover how to sign in on their own.

### Read-only by design

- The server never writes.
- The API limits these tokens to the read routes the tools use.
- The API checks on every request that the user hasn't disconnected the assistant.

### Tools

- Seven small tools over the public API.
- Every input is validated.
- Every tool returns the same JSON result shape.
- API errors, such as a plan limit, come back as plain messages instead of failures.

### Stateless

- No sessions or storage.
- The user's token is passed straight to the API, so the API stays the only authority on what they can see.

### Tests

- The security paths: wrong audience, missing scope, DPoP, foreign origin.
- Every tool against a fake API.

## Build and start

```sh
pnpm install
pnpm build
CODENSITY_API_URL=http://localhost:3000 MCP_RESOURCE_URL=http://localhost:3100/mcp pnpm start
```

## Contributing

This repository is a read-only mirror. Open an issue rather than a pull request.

## License

MIT
