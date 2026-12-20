export interface McpConfig {
  apiUrl: string;
  resourceUrl: string;
  issuer: string;
  jwksUrl: string;
  port: number;
}

const DEFAULT_PORT = 3100;

function readUrl(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is not set`);
  if (!URL.canParse(value)) throw new Error(`${name} is not a valid URL`);
  return value;
}

function readPort(env: NodeJS.ProcessEnv): number {
  const port = Number(env.PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port)) throw new Error("PORT must be a whole number");
  return port;
}

export function readConfig(env: NodeJS.ProcessEnv): McpConfig {
  const apiUrl = new URL(readUrl(env, "CODENSITY_API_URL")).origin;
  const authUrl = env.CODENSITY_AUTH_URL ? new URL(readUrl(env, "CODENSITY_AUTH_URL")).origin : apiUrl;
  const resourceUrl = readUrl(env, "MCP_RESOURCE_URL");

  return {
    apiUrl,
    resourceUrl,
    issuer: `${authUrl}/api/auth`,
    jwksUrl: `${apiUrl}/api/auth/jwks`,
    port: readPort(env),
  };
}
