import { NextRequest, NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAME,
  createSessionToken,
  isAuthEnabled,
  isRequestAuthenticated,
} from '../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    authEnabled: isAuthEnabled(),
    authenticated: await isRequestAuthenticated(),
  });
}

export async function POST(req: NextRequest) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ ok: true, authenticated: true });
  }

  try {
    const body = (await req.json()) as { password?: string };
    if (!body?.password || body.password !== process.env.DASHBOARD_PASSWORD) {
      return NextResponse.json({ error: 'Invalid password' }, { status: 401 });
    }

    const res = NextResponse.json({ ok: true, authenticated: true });
    res.cookies.set(AUTH_COOKIE_NAME, createSessionToken(), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 14, // 14 days
    });
    return res;
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(AUTH_COOKIE_NAME);
  return res;
}
