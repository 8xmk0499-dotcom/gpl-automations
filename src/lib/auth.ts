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

export function createReportShareToken(
  automationId: string,
  runId: string,
  expiresAtMs: number = Date.now() + 7 * 24 * 60 * 60 * 1000
): string {
  const payload = `${automationId}:${runId}:${expiresAtMs}`;
  const sig = crypto.createHmac('sha256', getAuthSecret()).update(payload).digest('base64url');
  return `${expiresAtMs}.${sig}`;
}

export function verifyReportShareToken(
  token: string,
  automationId: string,
  runId: string
): boolean {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;
  const expStr = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expiresAtMs = Number(expStr);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs < Date.now()) {
    return false;
  }
  const payload = `${automationId}:${runId}:${expiresAtMs}`;
  const expectedSig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(payload)
    .digest('base64url');
  try {
    return crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig));
  } catch {
    return false;
  }
}
