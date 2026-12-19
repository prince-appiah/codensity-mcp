export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ApiClient {
  get<T>(path: string, query: Record<string, string>): Promise<T>;
}

interface ApiResponseBody<T> {
  success?: boolean;
  data?: T;
  error?: { message?: string };
}

const UNREACHABLE_MESSAGE = "Codensity could not be reached. Try again shortly.";

export function createApiClient(options: { apiUrl: string; accessToken: string }): ApiClient {
  return {
    async get<T>(path: string, query: Record<string, string>): Promise<T> {
      const url = new URL(`/api/v1${path}`, options.apiUrl);
      url.search = new URLSearchParams(query).toString();

      const response = await fetch(url, {
        headers: { authorization: `Bearer ${options.accessToken}`, accept: "application/json" },
      }).catch(() => undefined);
      const body = (await response?.json().catch(() => undefined)) as ApiResponseBody<T> | undefined;

      if (!response || !body) throw new ApiError(502, UNREACHABLE_MESSAGE);
      if (!response.ok || body.success !== true) {
        throw new ApiError(response.status, body.error?.message ?? UNREACHABLE_MESSAGE);
      }

      return body.data as T;
    },
  };
}
