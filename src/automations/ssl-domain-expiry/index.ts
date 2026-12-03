import crypto from 'crypto';
import defaultUrlsJson from '../../../data/urls.json';
import {
  clearDomainCache,
  extractRegistrableDomain,
  getDomainExpiry,
} from '../../checkers/domain-checker';
import { getSslExpiry } from '../../checkers/ssl-checker';
import { buildExcelBuffer } from '../../reporters/excel-reporter';
import { buildHtmlReportString } from '../../reporters/html-reporter';
import { buildReportSummary } from '../../reporters/summary';
import { DomainExpiryDetails, PageCheckResult, ReportSummary, SslExpiryDetails } from '../../types';
import { formatIstDateTime, formatIstFileTimestamp } from '../../utils/date-format';
import { normalizeUrl } from '../../utils/url-loader';
import {
  AutomationDefinition,
  AutomationExportFormat,
  AutomationSummaryMetric,
  ExportedFile,
  SavedAutomationReport,
} from '../../lib/automations/types';

export interface SslDomainConfig {
  urls: string[];
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function normalizeAndDeduplicateUrls(rawUrls: string[]): string[] {
  const seen = new Set<string>();
  const valid: string[] = [];

  for (const item of rawUrls) {
    const trimmed = String(item || '').trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const normalized = normalizeUrl(trimmed);
    if (!normalized) continue;
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
      if (!seen.has(normalized)) {
        seen.add(normalized);
        valid.push(normalized);
      }
    } catch {
      // Ignore invalid URL strings
    }
  }

  return valid;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), items.length || 1);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

async function probeHttpPage(
  targetUrl: string,
  timeoutMs: number = 6000
): Promise<{ resolvedUrl: string; httpStatus: number | null }> {
  const attempt = async (method: 'HEAD' | 'GET') => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(targetUrl, {
        method,
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        },
      });
      // Cancel body stream quickly so we don't download full HTML/assets
      try {
        await res.body?.cancel();
      } catch {
        // Ignore stream cancel errors
      }
      return {
        resolvedUrl: res.url || targetUrl,
        httpStatus: res.status,
      };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const headRes = await attempt('HEAD');
    if (headRes.httpStatus === 405 || headRes.httpStatus === 403 || headRes.httpStatus === 501) {
      return await attempt('GET');
    }
    return headRes;
  } catch {
    try {
      return await attempt('GET');
    } catch {
      return { resolvedUrl: targetUrl, httpStatus: null };
    }
  }
}

/**
 * Checks a batch of URLs using fast Node.js TLS handshakes, lightweight HTTP probes,
 * and RDAP/WHOIS lookups with per-hostname SSL deduplication and per-domain WHOIS deduplication.
 */
export async function checkSslDomainBatch(
  urls: string[],
  startSrNo: number = 1,
  options: { clearCache?: boolean } = {}
): Promise<PageCheckResult[]> {
  if (options.clearCache) {
    clearDomainCache();
  }

  const sslPromises = new Map<string, Promise<SslExpiryDetails>>();
  const domainPromises = new Map<string, Promise<DomainExpiryDetails>>();

  const getSslCached = (hostname: string): Promise<SslExpiryDetails> => {
    const existing = sslPromises.get(hostname);
    if (existing) return existing;
    const p = getSslExpiry(hostname, null, 7_000);
    sslPromises.set(hostname, p);
    return p;
  };

  const getDomainCached = (hostname: string): Promise<DomainExpiryDetails> => {
    const rootDomain = extractRegistrableDomain(hostname);
    const existing = domainPromises.get(rootDomain);
    if (existing) return existing;
    const p = getDomainExpiry(hostname);
    domainPromises.set(rootDomain, p);
    return p;
  };

  const results = await mapWithConcurrency(urls, 8, async (targetUrl, idx) => {
    const srNo = startSrNo + idx;
    const probe = await probeHttpPage(targetUrl, 6_000);

    let hostname = '';
    try {
      hostname = new URL(probe.resolvedUrl).hostname;
    } catch {
      hostname = new URL(targetUrl).hostname;
    }

    const rootDomain = extractRegistrableDomain(hostname);
    const [ssl, domain] = await Promise.all([
      getSslCached(hostname),
      getDomainCached(hostname),
    ]);

    return {
      srNo,
      pageLink: targetUrl,
      resolvedUrl: probe.resolvedUrl,
      hostname,
      rootDomain,
      httpStatus: probe.httpStatus,
      ssl,
      domain,
      checkedAt: new Date().toISOString(),
    } satisfies PageCheckResult;
  });

  return results.sort((a, b) => a.srNo - b.srNo);
}

export function buildSslDomainMetrics(summary: ReportSummary): AutomationSummaryMetric[] {
  const sslIssues = summary.sslExpiringSoon + summary.sslCriticalOrExpired + summary.sslErrors;
  const domainIssues =
    summary.domainExpiringSoon + summary.domainCriticalOrExpired + summary.domainErrors;

  return [
    { label: 'Total URLs', value: summary.totalPages, tone: 'neutral' },
    { label: 'SSL Healthy', value: summary.sslHealthy, tone: 'success' },
    {
      label: 'SSL Attention',
      value: sslIssues,
      tone: summary.sslCriticalOrExpired > 0 || summary.sslErrors > 0 ? 'danger' : sslIssues > 0 ? 'warning' : 'success',
    },
    { label: 'Domain Healthy', value: summary.domainHealthy, tone: 'success' },
    {
      label: 'Domain Attention',
      value: domainIssues,
      tone:
        summary.domainCriticalOrExpired > 0 || summary.domainErrors > 0
          ? 'danger'
          : domainIssues > 0
          ? 'warning'
          : 'success',
    },
  ];
}

export function assembleSslDomainReport(
  results: PageCheckResult[],
  startedDate: Date,
  triggeredBy: 'dashboard' | 'api' | 'cron' = 'dashboard',
  urlsUsed?: string[]
): SavedAutomationReport<PageCheckResult, ReportSummary> {
  const completedDate = new Date();
  const sortedResults = [...results]
    .sort((a, b) => a.srNo - b.srNo)
    .map((item, idx) => ({ ...item, srNo: idx + 1 }));

  const summary = buildReportSummary(sortedResults);
  summary.generatedAt = formatIstDateTime(completedDate);

  const hasIssues =
    summary.sslCriticalOrExpired > 0 ||
    summary.sslErrors > 0 ||
    summary.domainCriticalOrExpired > 0 ||
    summary.domainErrors > 0 ||
    summary.sslExpiringSoon > 0 ||
    summary.domainExpiringSoon > 0;

  const shortHex = crypto.randomBytes(2).toString('hex');
  const runId = `${formatIstFileTimestamp(completedDate)}_${shortHex}`;

  return {
    version: 1,
    runId,
    automationId: 'ssl-domain-expiry',
    automationName: 'SSL & Domain Expiry Monitor',
    startedAt: startedDate.toISOString(),
    completedAt: completedDate.toISOString(),
    runDateTimeIst: formatIstDateTime(completedDate),
    durationMs: Math.max(0, completedDate.getTime() - startedDate.getTime()),
    status: hasIssues ? 'completed_with_issues' : 'completed',
    triggeredBy,
    totalItems: sortedResults.length,
    metrics: buildSslDomainMetrics(summary),
    summary,
    results: sortedResults,
    configUsed: urlsUsed ? { urlCount: urlsUsed.length, urls: urlsUsed } : undefined,
  };
}

function buildCsvString(results: PageCheckResult[]): string {
  const header = [
    'Sr. No.',
    'Page Link',
    'Resolved URL',
    'HTTP Status',
    'SSL Expiry',
    'SSL Status',
    'SSL Days Left',
    'SSL Issuer',
    'Domain Expiry',
    'Domain Status',
    'Domain Days Left',
    'Registrar',
  ];

  const rows = results.map((r) => [
    r.srNo,
    r.pageLink,
    r.resolvedUrl,
    r.httpStatus ?? 'N/A',
    r.ssl.formattedDateTime,
    r.ssl.status,
    r.ssl.daysRemaining ?? 'N/A',
    r.ssl.issuer ?? 'N/A',
    r.domain.formattedDateTime,
    r.domain.status,
    r.domain.daysRemaining ?? 'N/A',
    r.domain.registrar ?? 'N/A',
  ]);

  return [header, ...rows]
    .map((cols) => cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
}

export const sslDomainExpiryAutomation: AutomationDefinition<
  SslDomainConfig,
  PageCheckResult,
  ReportSummary
> = {
  id: 'ssl-domain-expiry',
  name: 'SSL & Domain Expiry Monitor',
  shortName: 'SSL & Domain Expiry',
  description:
    'Audits SSL certificate expiry dates and domain registration expiry via TLS, RDAP, and WHOIS across all configured GPL property URLs.',
  category: 'Infrastructure & Security',
  icon: 'shield-check',
  status: 'active',
  exportFormats: ['xlsx', 'html', 'csv', 'json'],
  supportsBatchRun: true,
  supportsConfigEdit: true,

  async getDefaultConfig(): Promise<SslDomainConfig> {
    const raw = Array.isArray((defaultUrlsJson as { urls?: string[] }).urls)
      ? (defaultUrlsJson as { urls: string[] }).urls
      : [];
    return {
      urls: normalizeAndDeduplicateUrls(raw),
    };
  },

  validateConfig(raw: unknown): SslDomainConfig {
    let candidateUrls: string[] = [];
    if (Array.isArray(raw)) {
      candidateUrls = raw.map(String);
    } else if (raw && typeof raw === 'object' && Array.isArray((raw as SslDomainConfig).urls)) {
      candidateUrls = (raw as SslDomainConfig).urls.map(String);
    } else if (raw && typeof raw === 'object' && typeof (raw as { urlsText?: string }).urlsText === 'string') {
      candidateUrls = (raw as { urlsText: string }).urlsText.split(/\r?\n/);
    }

    const cleaned = normalizeAndDeduplicateUrls(candidateUrls);
    if (cleaned.length === 0) {
      throw new Error('Please provide at least one valid http:// or https:// URL.');
    }
    return { urls: cleaned };
  },

  async run(config, options) {
    const startedAt = new Date();
    const cleanedUrls = normalizeAndDeduplicateUrls(config.urls);
    const results = await checkSslDomainBatch(cleanedUrls, 1, { clearCache: true });
    return assembleSslDomainReport(
      results,
      startedAt,
      options?.triggeredBy || 'dashboard',
      cleanedUrls
    );
  },

  buildMetrics: buildSslDomainMetrics,

  async exportReport(
    report: SavedAutomationReport<PageCheckResult, ReportSummary>,
    format: AutomationExportFormat
  ): Promise<ExportedFile> {
    const baseName = `ssl-domain-expiry-${report.runId}`;

    if (format === 'xlsx') {
      const buffer = await buildExcelBuffer(report.results, report.summary);
      return {
        body: buffer,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename: `${baseName}.xlsx`,
      };
    }

    if (format === 'html') {
      const html = buildHtmlReportString(report.results, report.summary);
      return {
        body: html,
        contentType: 'text/html; charset=utf-8',
        filename: `${baseName}.html`,
      };
    }

    if (format === 'csv') {
      return {
        body: buildCsvString(report.results),
        contentType: 'text/csv; charset=utf-8',
        filename: `${baseName}.csv`,
      };
    }

    return {
      body: JSON.stringify(report, null, 2),
      contentType: 'application/json; charset=utf-8',
      filename: `${baseName}.json`,
    };
  },
};
