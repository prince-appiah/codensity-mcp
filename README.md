# @codensity/mcp

A remote MCP server that gives coding assistants read-only access to your Codensity workspaces, projects and feature metrics.

## Environment

| Variable            | Required | Example                     |
| ------------------- | -------- | --------------------------- |
| `CODENSITY_API_URL` | yes      | `http://localhost:3000`     |
| `MCP_RESOURCE_URL`  | yes      | `http://localhost:3100/mcp` |
| `PORT`              | no       | `3100` (default)            |

`MCP_RESOURCE_URL` is the public URL of this server's `/mcp` endpoint.

## Build and start

```sh
pnpm install
pnpm build
CODENSITY_API_URL=http://localhost:3000 MCP_RESOURCE_URL=http://localhost:3100/mcp pnpm start
```

## License

MIT
