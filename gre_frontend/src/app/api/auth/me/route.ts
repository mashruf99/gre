import { NextRequest, NextResponse } from 'next/server';
import { backendFetch, identityHeaders } from '@/lib/server/backend';

export async function GET(request: NextRequest) {
  const jwt = request.cookies.get('jwt')?.value;

  if (!jwt) {
    return NextResponse.json({ user: null }, { status: 200 });
  }

  const result = await backendFetch('/api/my-profile', {
    headers: { Authorization: `Bearer ${jwt}`, ...identityHeaders(request) },
  });

  if (!result.ok) {
    const res = NextResponse.json({ user: null }, { status: 200 });
    // A dead session: drop the cookie so the next page does not try it again.
    if (result.status === 401) res.cookies.delete('jwt');
    return res;
  }

  return NextResponse.json(result.body);
}
