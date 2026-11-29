/** Calls the backend through the Next.js proxy, which attaches the session cookie. */
export async function apiFetch(path: string, options: RequestInit = {}) {
  return fetch(`/api/proxy${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

/** Strapi answers with `{ error: { message } }`; custom handlers with `{ error: "..." }`. */
export function messageOf(body: unknown, fallback: string): string {
  if (body && typeof body === 'object' && 'error' in body) {
    const e = (body as { error: unknown }).error;
    if (typeof e === 'string' && e) return e;
    if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') {
      return (e as { message: string }).message;
    }
  }
  return fallback;
}

/** apiFetch that parses JSON and throws an ApiError with a readable message on failure. */
export async function apiJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, options);
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Empty or non-JSON body.
  }
  if (!res.ok) throw new ApiError(messageOf(body, `Request failed (${res.status})`), res.status);
  return body as T;
}
