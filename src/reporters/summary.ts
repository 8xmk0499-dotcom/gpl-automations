import { PageCheckResult, ReportSummary } from '../types';
import { formatLocalTimestamp } from '../utils/date-format';

export function buildReportSummary(results: PageCheckResult[]): ReportSummary {
  const summary: ReportSummary = {
    generatedAt: formatLocalTimestamp(new Date()),
    totalPages: results.length,
    sslHealthy: 0,
    sslExpiringSoon: 0,
    sslCriticalOrExpired: 0,
    sslErrors: 0,
    domainHealthy: 0,
    domainExpiringSoon: 0,
    domainCriticalOrExpired: 0,
    domainErrors: 0,
  };

  for (const row of results) {
    switch (row.ssl.status) {
      case 'valid':
        summary.sslHealthy++;
        break;
      case 'expiring_soon':
        summary.sslExpiringSoon++;
        break;
      case 'critical':
      case 'expired':
        summary.sslCriticalOrExpired++;
        break;
      case 'error':
        summary.sslErrors++;
        break;
    }

    switch (row.domain.status) {
      case 'valid':
        summary.domainHealthy++;
        break;
      case 'expiring_soon':
        summary.domainExpiringSoon++;
        break;
      case 'critical':
      case 'expired':
        summary.domainCriticalOrExpired++;
        break;
      case 'error':
        summary.domainErrors++;
        break;
    }
  }

  return summary;
}
