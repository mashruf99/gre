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
    return NextResponse.json({ user: null }, { status: 200 });
  }

  return NextResponse.json(result.body);
}
