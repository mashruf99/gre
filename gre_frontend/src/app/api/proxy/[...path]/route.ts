import { NextRequest, NextResponse } from 'next/server';
import { backendFetch, identityHeaders } from '@/lib/server/backend';

/**
 * Allowed backend routes.
 *
 * This proxy attaches the caller's JWT to whatever path it is given, so
 * without a list every logged-in browser can reach every Strapi route with
 * its own credentials — leaving authorization entirely to the permission rows
 * in the database. Each entry is anchored and matched against the joined,
 * already-validated path.
 */
const ALLOWED_PATHS: RegExp[] = [
  /^study\/[a-zA-Z0-9\-_/]+$/,
  /^user\/change-password-custom$/,
  /^auth\/forgot-password$/,
  /^auth\/reset-password$/,
  /^auth\/send-email-confirmation$/,
];

/**
 * Catch-all params arrive URL-decoded, so a segment can still contain "..",
 * a slash or a backslash. fetch() normalises those, which would walk out of
 * /api and reach /admin, /uploads and anything else mounted on the backend.
 */
function hasUnsafeSegment(path: string[]): boolean {
  return path.some(
    (segment) =>
      segment === '' ||
      segment === '.' ||
      segment === '..' ||
      segment.includes('/') ||
      segment.includes('\\') ||
      segment.includes('\0')
  );
}

async function handler(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;

  if (!Array.isArray(path) || path.length === 0 || hasUnsafeSegment(path)) {
    return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
  }

  const joined = path.join('/');

  if (!ALLOWED_PATHS.some((pattern) => pattern.test(joined))) {
    console.warn(`[proxy] blocked path: ${joined}`);
    return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  }

  const jwt = request.cookies.get('jwt')?.value;
  const headers: Record<string, string> = { ...identityHeaders(request) };

  if (jwt) headers['Authorization'] = `Bearer ${jwt}`;

  let body: string | undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    body = await request.text();
    headers['Content-Type'] = 'application/json';
  }

  const result = await backendFetch(`/api/${joined}${request.nextUrl.search}`, {
    method: request.method,
    headers,
    body,
  });

  return NextResponse.json(result.body, { status: result.status });
}

export { handler as GET, handler as POST, handler as PUT, handler as DELETE };
