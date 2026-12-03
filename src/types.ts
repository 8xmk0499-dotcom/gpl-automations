export type ExpiryStatus = 'valid' | 'expiring_soon' | 'critical' | 'expired' | 'error';

export interface ExpiryDetails {
  /** ISO 8601 UTC timestamp string when available. */
  isoDate: string | null;
  /** Human-readable date and timestamp written to the report columns. */
  formattedDateTime: string;
  /** Days remaining until expiry (negative if already expired). */
  daysRemaining: number | null;
  status: ExpiryStatus;
  source: string;
  error?: string;
}

export interface SslExpiryDetails extends ExpiryDetails {
  subjectCN?: string;
  issuer?: string;
  validFromIso?: string | null;
  protocol?: string;
}

export interface DomainExpiryDetails extends ExpiryDetails {
  registrar?: string;
  registrableDomain: string;
}

export interface PageCheckResult {
  srNo: number;
  pageLink: string;
  resolvedUrl: string;
  hostname: string;
  rootDomain: string;
  httpStatus: number | null;
  ssl: SslExpiryDetails;
  domain: DomainExpiryDetails;
  checkedAt: string;
}

export interface ReportSummary {
  generatedAt: string;
  totalPages: number;
  sslHealthy: number;
  sslExpiringSoon: number;
  sslCriticalOrExpired: number;
  sslErrors: number;
  domainHealthy: number;
  domainExpiringSoon: number;
  domainCriticalOrExpired: number;
  domainErrors: number;
}
