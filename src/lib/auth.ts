import crypto from 'crypto';
import { cookies } from 'next/headers';

export const AUTH_COOKIE_NAME = 'gpl_automations_session';

export function isAuthEnabled(): boolean {
  return Boolean(process.env.DASHBOARD_PASSWORD && process.env.DASHBOARD_PASSWORD.trim().length > 0);
}

function getAuthSecret(): string {
  return process.env.DASHBOARD_PASSWORD || 'gpl-default-dev-secret';
}

export function createSessionToken(): string {
  const secret = getAuthSecret();
  return crypto
    .createHmac('sha256', secret)
    .update('gpl-automations-authenticated')
    .digest('hex');
}

export async function isRequestAuthenticated(): Promise<boolean> {
  if (!isAuthEnabled()) {
    return true;
  }
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  if (!token) return false;
  const expected = createSessionToken();
  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}
