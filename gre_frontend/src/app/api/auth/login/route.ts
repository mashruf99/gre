import { NextRequest, NextResponse } from 'next/server';
import {
  backendFetch,
  errorMessage,
  identityHeaders,
  type AuthPayload,
} from '@/lib/server/backend';
import { checkApproval, sessionCookie } from '@/lib/server/approval';

export async function POST(request: NextRequest) {
  try {
    const { email, password } = await request.json();

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    const identity = identityHeaders(request);

    const login = await backendFetch('/api/auth/local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...identity },
      body: JSON.stringify({ identifier: email, password }),
    });

    const data = login.body as AuthPayload;

    if (!login.ok) {
      return NextResponse.json(
        { error: errorMessage(login.body, 'Login failed') },
        { status: login.status }
      );
    }

    // ─── Approval gate ───
    // Shared with the Google callback, which has to apply exactly the same
    // rule. See lib/server/approval.ts for why it fails closed.
    const approval = await checkApproval(data.jwt, identity);

    if (!approval.ok) {
      return NextResponse.json({ error: approval.error }, { status: approval.status });
    }

    const response = NextResponse.json({ user: data.user });
    response.cookies.set(sessionCookie(data.jwt));

    return response;
  } catch (err) {
    console.error('[login] error:', err);
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 });
  }
}
