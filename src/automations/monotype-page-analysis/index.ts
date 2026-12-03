import crypto from 'crypto';
import defaultMonotypeUrlsJson from '../../../data/monotype-urls.json';
import {
  AutomationDefinition,
  AutomationExportFormat,
  AutomationSummaryMetric,
  ExportedFile,
  SavedAutomationReport,
} from '../../lib/automations/types';
import { formatIstDateTime, formatIstFileTimestamp } from '../../utils/date-format';
import { normalizeAndDeduplicateUrls } from '../ssl-domain-expiry';
import { checkMonotypeBatch } from './checks';
import {
  buildMonotypeCsvString,
  buildMonotypeExcelBuffer,
  buildMonotypeHtmlString,
  buildMonotypeSummary,
} from './reporters';
import { MonotypeConfig, MonotypePageResult, MonotypeSummary } from './types';

export const MONOTYPE_QUICK_SAMPLE_URLS = [
  'https://www.godrejproperties.com/landing-page/raipur/plotted/godrej-greenvale-estate-intl/',
  'https://www.godrejproperties.com/landing-page/pune/residential/godrej-park-world-2/',
  'https://www.godrejproperties.com/landing-page/pune/residential/the-greenfront-godrej-park-world-2/',
  'https://www.godrejproperties.com/landing-page/pune/residential/godrej-elaris-2/',
  'https://www.godrejproperties.com/landing-page/pune/residential/godrej-UK3/',
];

export function buildMonotypeMetrics(summary: MonotypeSummary): AutomationSummaryMetric[] {
  const httpFailTone = summary.httpFailedPages > 0 ? 'danger' : 'success';
  const passwordTone = summary.passwordProtectedPages > 0 ? 'warning' : 'success';
  const monotypeTone = summary.monotypeFailedPages > 0 ? 'danger' : 'success';

  return [
    { label: 'Total Pages', value: summary.totalPages, tone: 'neutral' },
    {
      label: 'Fully Passing',
      value: summary.fullyPassingPages,
      tone: summary.fullyPassingPages === summary.totalPages ? 'success' : 'warning',
    },
    { label: 'HTTP 200', value: summary.httpOkPages, tone: httpFailTone },
    {
      label: 'Password Protected',
      value: summary.passwordProtectedPages,
      tone: passwordTone,
    },
    { label: 'Monotype Passed', value: summary.monotypePassedPages, tone: monotypeTone },
    { label: 'Monotype Failed', value: summary.monotypeFailedPages, tone: monotypeTone },
  ];
}

export function assembleMonotypeReport(
  results: MonotypePageResult[],
  startedDate: Date,
  triggeredBy: 'dashboard' | 'api' | 'cron' = 'dashboard',
  urlsUsed?: string[]
): SavedAutomationReport<MonotypePageResult, MonotypeSummary> {
  const completedDate = new Date();
  const sortedResults = [...results]
    .sort((a, b) => a.srNo - b.srNo)
    .map((item, idx) => ({ ...item, srNo: idx + 1 }));

  const generatedAt = formatIstDateTime(completedDate);
  const summary = buildMonotypeSummary(sortedResults, generatedAt);

  const hasIssues =
    summary.httpFailedPages > 0 ||
    summary.passwordProtectedPages > 0 ||
    summary.monotypeFailedPages > 0;

  const shortHex = crypto.randomBytes(2).toString('hex');
  const runId = `${formatIstFileTimestamp(completedDate)}_${shortHex}`;

  return {
    version: 1,
    runId,
    automationId: 'monotype-page-analysis',
    automationName: 'LP Monotype & Page Analysis',
    startedAt: startedDate.toISOString(),
    completedAt: completedDate.toISOString(),
    runDateTimeIst: generatedAt,
    durationMs: Math.max(0, completedDate.getTime() - startedDate.getTime()),
    status: hasIssues ? 'completed_with_issues' : 'completed',
    triggeredBy,
    totalItems: sortedResults.length,
    metrics: buildMonotypeMetrics(summary),
    summary,
    results: sortedResults,
    configUsed: urlsUsed ? { urlCount: urlsUsed.length, urls: urlsUsed } : undefined,
  };
}

export const monotypePageAnalysisAutomation: AutomationDefinition<
  MonotypeConfig,
  MonotypePageResult,
  MonotypeSummary
> = {
  id: 'monotype-page-analysis',
  name: 'LP Monotype & Page Analysis',
  shortName: 'Monotype Check',
  description:
    'Audits GPL landing pages using headless Chromium with cache-busting (?busted=), HTTP 200 status, password protection checks, and strict Monotype GI Sans typography validation.',
  category: 'Page Quality & Typography',
  icon: 'activity',
  status: 'active',
  exportFormats: ['xlsx', 'html', 'csv', 'json'],
  supportsBatchRun: true,
  supportsConfigEdit: true,

  async getDefaultConfig(): Promise<MonotypeConfig> {
    const raw = Array.isArray((defaultMonotypeUrlsJson as { urls?: string[] }).urls)
      ? (defaultMonotypeUrlsJson as { urls: string[] }).urls
      : [];
    return {
      urls: normalizeAndDeduplicateUrls(raw),
    };
  },

  validateConfig(raw: unknown): MonotypeConfig {
    let candidateUrls: string[] = [];
    if (Array.isArray(raw)) {
      candidateUrls = raw.map(String);
    } else if (raw && typeof raw === 'object' && Array.isArray((raw as MonotypeConfig).urls)) {
      candidateUrls = (raw as MonotypeConfig).urls.map(String);
    } else if (
      raw &&
      typeof raw === 'object' &&
      typeof (raw as { urlsText?: string }).urlsText === 'string'
    ) {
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
    const results = await checkMonotypeBatch(cleanedUrls, 1);
    return assembleMonotypeReport(
      results,
      startedAt,
      options?.triggeredBy || 'dashboard',
      cleanedUrls
    );
  },

  buildMetrics: buildMonotypeMetrics,

  async exportReport(
    report: SavedAutomationReport<MonotypePageResult, MonotypeSummary>,
    format: AutomationExportFormat
  ): Promise<ExportedFile> {
    const baseName = `monotype-analysis-${report.runId}`;

    if (format === 'xlsx') {
      const buffer = await buildMonotypeExcelBuffer(report.results);
      return {
        body: buffer,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename: `${baseName}.xlsx`,
      };
    }

    if (format === 'html') {
      const html = buildMonotypeHtmlString(report.results, report.summary, report.runId);
      return {
        body: html,
        contentType: 'text/html; charset=utf-8',
        filename: `${baseName}.html`,
      };
    }

    if (format === 'csv') {
      return {
        body: buildMonotypeCsvString(report.results),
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

export type { MonotypeConfig, MonotypePageResult, MonotypeSummary };
