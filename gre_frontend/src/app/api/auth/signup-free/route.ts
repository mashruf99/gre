import { NextRequest, NextResponse } from 'next/server';
import {
  backendFetch,
  errorMessage,
  identityHeaders,
  type AuthPayload,
} from '@/lib/server/backend';

/**
 * POST /api/auth/signup-free
 *
 * Public signup with no payment. Two server-side steps:
 *   1. Register with Strapi (auto-approved, no admin verification)
 *   2. Immediately log in to obtain a JWT and set it as httpOnly cookie
 *
 * Client only sees the final user object. The JWT never touches the browser.
 *
 * Step 2 is skipped when the backend says the address has to be confirmed
 * first. Logging them in there would defeat the point of asking — and the
 * login would be refused by Strapi anyway, which the browser would show as a
 * failed signup for an account that was in fact created.
 */
export async function POST(request: NextRequest) {
  try {
    const { username, email, password } = await request.json();

    if (!username || !email || !password) {
      return NextResponse.json(
        { error: 'Username, email, and password are required.' },
        { status: 400 }
      );
    }

    // ─── Step 1: create the account (no payment required) ───
    const identity = identityHeaders(request);

    const register = await backendFetch('/api/auth/register-free', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...identity },
      body: JSON.stringify({ username, email, password }),
    });



    if (!register.ok) {
      return NextResponse.json(
        { error: errorMessage(register.body, 'Signup failed') },
        { status: register.status }
      );
    }

    // ─── Verification wanted: stop here, no session ───
    const registered = register.body as { data?: { requiresVerification?: boolean; emailSent?: boolean } };

    if (registered?.data?.requiresVerification) {
      return NextResponse.json({
        requiresVerification: true,
        emailSent: registered.data.emailSent ?? false,
        email,
      });
    }

    // ─── Step 2: immediately log in to issue the JWT cookie ───
    const login = await backendFetch('/api/auth/local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...identity },
      body: JSON.stringify({ identifier: email, password }),
    });

    const loginData = login.body as AuthPayload;

    if (!login.ok) {
      // Registration worked but login didn't — rare, but we surface it clearly.
      return NextResponse.json(
        {
          error:
            'Account created, but automatic login failed. Please log in manually.',
        },
        { status: 500 }
      );
    }

    const response = NextResponse.json({ user: loginData.user });

    response.cookies.set('jwt', loginData.jwt, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 7, // 7 days
    });

    return response;
  } catch (err) {
    console.error('[signup-free] error:', err);
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 });
  }
}
