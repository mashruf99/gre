import type { NextRequest } from 'next/server';

/**
 * Server-only helpers for talking to Strapi.
 *
 * API_URL is read without the NEXT_PUBLIC_ prefix so the backend origin stops
 * being inlined into the browser bundle. NEXT_PUBLIC_API_URL stays as a
 * fallback so an environment that has not been migrated yet keeps working.
 */
export const API_URL = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL;

if (!API_URL) {
  // Fail loudly at module load rather than producing fetch("undefined/api/…").
  throw new Error('API_URL (or NEXT_PUBLIC_API_URL) is not set');
}

const INTERNAL_SECRET = process.env.INTERNAL_API_SECRET;

/**
 * Headers that let the backend rate-limiter see the real client.
 *
 * Strapi only trusts X-Forwarded-For when X-Internal-Secret matches, because
 * it is also reachable directly. Without these every proxied request is keyed
 * on this server's own address, so all users share one bucket.
 */
export function identityHeaders(request: NextRequest): Record<string, string> {
  const headers: Record<string, string> = {};

  const forwarded =
    request.headers.get('x-forwarded-for') ??
    request.headers.get('x-real-ip') ??
    '';

  if (forwarded) headers['x-forwarded-for'] = forwarded;
  if (INTERNAL_SECRET) headers['x-internal-secret'] = INTERNAL_SECRET;

  return headers;
}

/** Shape every backend failure into one predictable JSON body. */
export type BackendResult = {
  ok: boolean;
  status: number;
  body: unknown;
};

/**
 * Call the backend and always come back with parsed-or-wrapped content.
 *
 * Strapi can answer with text/plain (the rate limiter does) or an HTML error
 * page, and the host can be unreachable. Callers must never see those as a
 * thrown exception, because an unhandled throw here becomes a 500 HTML page
 * that the browser's res.json() then chokes on.
 */
export async function backendFetch(
  path: string,
  init: RequestInit = {}
): Promise<BackendResult> {
  let res: Response;

  try {
    res = await fetch(`${API_URL}${path}`, init);
  } catch (err) {
    console.error(`[backend] unreachable: ${path}`, err);
    return { ok: false, status: 502, body: { error: 'Backend unreachable' } };
  }

  const text = await res.text();
  const contentType = res.headers.get('content-type') ?? '';

  if (contentType.includes('json')) {
    try {
      return { ok: res.ok, status: res.status, body: text ? JSON.parse(text) : {} };
    } catch {
      return { ok: false, status: 502, body: { error: 'Malformed response from backend' } };
    }
  }

  // Non-JSON: surface the message without letting a full HTML page through.
  return {
    ok: res.ok,
    status: res.status,
    body: { error: text.slice(0, 300) || `Request failed (${res.status})` },
  };
}

/** Strapi answers with `{ error: { message } }`; our custom controllers with `{ error: "..." }`. */
export function errorMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object' && 'error' in body) {
    const error = (body as { error: unknown }).error;
    if (typeof error === 'string' && error) return error;
    if (
      error &&
      typeof error === 'object' &&
      'message' in error &&
      typeof (error as { message: unknown }).message === 'string'
    ) {
      return (error as { message: string }).message;
    }
  }
  return fallback;
}

export type AuthPayload = { jwt: string; user: unknown };
export type ProfilePayload = { user?: { approvalStatus?: string } };
