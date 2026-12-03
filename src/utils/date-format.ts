import { ExpiryStatus } from '../types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats a Date into an explicit date + timestamp string in UTC,
 * e.g. "2027-05-14 23:59:59 UTC (14 May 2027)".
 */
export function formatDateTimeUtc(date: Date): string {
  if (Number.isNaN(date.getTime())) {
    return 'Invalid Date';
  }
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  const monName = MONTHS[date.getUTCMonth()];

  return `${dd}-${monName}-${yyyy} ${hh}:${min}:${ss} UTC`;
}

/**
 * Formats a Date into local system timestamp for report generation metadata.
 */
export function formatLocalTimestamp(date: Date = new Date()): string {
  return date.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    hour12: true,
  });
}

/**
 * Formats a Date in IST (Asia/Kolkata) consistently across local laptops and Vercel UTC servers.
 */
export function formatIstDateTime(date: Date = new Date()): string {
  const formatted = date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  return `${formatted} IST`;
}

/**
 * Returns a filesystem-safe IST timestamp string (YYYY-MM-DD_HH-mm-ss) for Run IDs & export filenames.
 */
export function formatIstFileTimestamp(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}_${get('hour')}-${get('minute')}-${get('second')}`;
}

/**
 * Computes whole days remaining from now until the target expiry date.
 */
export function computeDaysRemaining(expiryDate: Date, now: Date = new Date()): number {
  const diffMs = expiryDate.getTime() - now.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Categorizes expiry urgency based on days remaining.
 */
export function classifyExpiryStatus(
  daysRemaining: number | null,
  hasError: boolean = false,
  soonThresholdDays: number = 30,
  criticalThresholdDays: number = 7
): ExpiryStatus {
  if (hasError || daysRemaining === null) {
    return 'error';
  }
  if (daysRemaining < 0) {
    return 'expired';
  }
  if (daysRemaining <= criticalThresholdDays) {
    return 'critical';
  }
  if (daysRemaining <= soonThresholdDays) {
    return 'expiring_soon';
  }
  return 'valid';
}
