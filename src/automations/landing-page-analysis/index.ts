import crypto from 'crypto';
import defaultLandingPageUrlsJson from '../../../data/landing-page-urls.json';
import {
  AutomationDefinition,
  AutomationExportFormat,
  AutomationSummaryMetric,
  ExportedFile,
  SavedAutomationReport,
} from '../../lib/automations/types';
import { formatIstDateTime, formatIstFileTimestamp } from '../../utils/date-format';
import { normalizeAndDeduplicateUrls } from '../ssl-domain-expiry';
import { auditLandingPageBatch } from './auditor';
import {
  buildLandingPageCsvString,
  buildLandingPageExcelBuffer,
  buildLandingPageHtmlString,
  buildLandingPageSummary,
} from './reporters';
import {
  LandingPageAnalysisConfig,
  LandingPageAnalysisSummary,
  LandingPageAuditResult,
} from './types';

export const LANDING_PAGE_QUICK_SAMPLE_URLS = [
  'https://www.godrejproperties.com/landing-page/raipur/plotted/godrej-greenvale-estate-intl/',
  'https://www.godrejproperties.com/landing-page/pune/residential/godrej-park-world-2/',
  'https://www.godrejproperties.com/landing-page/pune/residential/the-greenfront-godrej-park-world-2/',
  'https://www.godrejproperties.com/landing-page/pune/residential/godrej-elaris-2/',
  'https://www.godrejproperties.com/landing-page/pune/residential/godrej-UK3/',
];

export function buildLandingPageMetrics(
  summary: LandingPageAnalysisSummary
): AutomationSummaryMetric[] {
  return [
    { label: 'Total Pages', value: summary.totalPages, tone: 'neutral' },
    {
      label: 'Fully Passing',
      value: summary.fullyPassingPages,
      tone: summary.fullyPassingPages === summary.totalPages ? 'success' : 'warning',
    },
    {
      label: 'GTM-M7T2KZD',
      value: `${summary.gtmPassedPages}/${summary.totalPages}`,
      tone: summary.gtmPassedPages === summary.totalPages ? 'success' : 'danger',
    },
    {
      label: 'Monotype',
      value: `${summary.monotypePassedPages}/${summary.totalPages}`,
      tone: summary.monotypePassedPages === summary.totalPages ? 'success' : 'danger',
    },
    {
      label: 'Forms Passed',
      value: `${summary.formPassedPages}/${summary.totalPages}`,
      tone: summary.formPassedPages > 0 ? 'success' : 'warning',
    },
    {
      label: 'Avg Speed (D/M)',
      value: `${summary.avgDesktopSpeed}/${summary.avgMobileSpeed}`,
      tone:
        summary.avgDesktopSpeed >= 80 && summary.avgMobileSpeed >= 70 ? 'success' : 'warning',
    },
  ];
}

export function assembleLandingPageReport(
  results: LandingPageAuditResult[],
  startedDate: Date,
  triggeredBy: 'dashboard' | 'api' | 'cron' = 'dashboard',
  urlsUsed?: string[],
  submitForms: boolean = true,
  automationMeta?: {
    automationId: string;
    automationName: string;
    includeBeaconClarityGclidIp?: boolean;
  }
): SavedAutomationReport<LandingPageAuditResult, LandingPageAnalysisSummary> {
  const completedDate = new Date();
  const sortedResults = [...results]
    .sort((a, b) => a.srNo - b.srNo)
    .map((item, idx) => ({ ...item, srNo: idx + 1 }));

  const generatedAt = formatIstDateTime(completedDate);
  const summary = buildLandingPageSummary(sortedResults, generatedAt, {
    includeBeaconClarityGclidIp: automationMeta?.includeBeaconClarityGclidIp,
  });

  const hasIssues =
    summary.httpFailedPages > 0 ||
    summary.passwordProtectedPages > 0 ||
    summary.gtmPassedPages < summary.totalPages ||
    summary.monotypePassedPages < summary.totalPages;

  const shortHex = crypto.randomBytes(2).toString('hex');
  const runId = `${formatIstFileTimestamp(completedDate)}_${shortHex}`;
  const automationId = automationMeta?.automationId || 'landing-page-analysis';
  const automationName = automationMeta?.automationName || 'Landing Page Analysis';

  return {
    version: 1,
    runId,
    automationId,
    automationName,
    startedAt: startedDate.toISOString(),
    completedAt: completedDate.toISOString(),
    runDateTimeIst: generatedAt,
    durationMs: Math.max(0, completedDate.getTime() - startedDate.getTime()),
    status: hasIssues ? 'completed_with_issues' : 'completed',
    triggeredBy,
    totalItems: sortedResults.length,
    metrics: buildLandingPageMetrics(summary),
    summary,
    results: sortedResults,
    configUsed: urlsUsed
      ? { urlCount: urlsUsed.length, urls: urlsUsed, submitForms }
      : { submitForms },
  };
}

export interface LandingPageAutomationOptions {
  id: string;
  name: string;
  shortName: string;
  description: string;
  includeBeaconClarityGclidIp?: boolean;
  defaultUrlsData?: { urls?: unknown };
}

export function createLandingPageAnalysisAutomation(
  options: LandingPageAutomationOptions
): AutomationDefinition<
  LandingPageAnalysisConfig,
  LandingPageAuditResult,
  LandingPageAnalysisSummary
> {
  const includeBeaconClarityGclidIp = options.includeBeaconClarityGclidIp !== false;
  const defaultUrlsSource = options.defaultUrlsData ?? defaultLandingPageUrlsJson;

  return {
    id: options.id,
    name: options.name,
    shortName: options.shortName,
    description: options.description,
    category: 'Landing Page QA',
    icon: 'file-spreadsheet',
    status: 'active',
    exportFormats: ['xlsx', 'html', 'csv', 'json'],
    supportsBatchRun: true,
    supportsConfigEdit: true,

    async getDefaultConfig(): Promise<LandingPageAnalysisConfig> {
      const raw = Array.isArray((defaultUrlsSource as { urls?: unknown[] }).urls)
        ? (defaultUrlsSource as { urls: unknown[] }).urls.map(String)
        : [];
      return {
        urls: normalizeAndDeduplicateUrls(raw),
        submitForms: true,
      };
    },

    validateConfig(raw: unknown): LandingPageAnalysisConfig {
      let candidateUrls: string[] = [];
      let submitForms = true;

      if (Array.isArray(raw)) {
        candidateUrls = raw.map(String);
      } else if (raw && typeof raw === 'object') {
        const obj = raw as {
          urls?: unknown[];
          urlsText?: string;
          submitForms?: boolean;
        };
        if (Array.isArray(obj.urls)) {
          candidateUrls = obj.urls.map(String);
        } else if (typeof obj.urlsText === 'string') {
          candidateUrls = obj.urlsText.split(/\r?\n/);
        }
        if (typeof obj.submitForms === 'boolean') {
          submitForms = obj.submitForms;
        }
      }

      const cleaned = normalizeAndDeduplicateUrls(candidateUrls);
      if (cleaned.length === 0) {
        throw new Error('Please provide at least one valid http:// or https:// URL.');
      }
      return { urls: cleaned, submitForms };
    },

    async run(config, runOptions) {
      const startedAt = new Date();
      const cleanedUrls = normalizeAndDeduplicateUrls(config.urls);
      const submitForms = config.submitForms !== false;
      const results = await auditLandingPageBatch(cleanedUrls, 1, {
        submitForms,
        includeBeaconClarityGclidIp,
      });
      return assembleLandingPageReport(
        results,
        startedAt,
        runOptions?.triggeredBy || 'dashboard',
        cleanedUrls,
        submitForms,
        {
          automationId: options.id,
          automationName: options.name,
          includeBeaconClarityGclidIp,
        }
      );
    },

    buildMetrics: buildLandingPageMetrics,

    async exportReport(
      report: SavedAutomationReport<LandingPageAuditResult, LandingPageAnalysisSummary>,
      format: AutomationExportFormat
    ): Promise<ExportedFile> {
      const baseName = `${options.id}-${report.runId}`;
      const exportOptions = { includeBeaconClarityGclidIp };

      if (format === 'xlsx') {
        const buffer = await buildLandingPageExcelBuffer(report.results, exportOptions);
        return {
          body: buffer,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          filename: `${baseName}.xlsx`,
        };
      }

      if (format === 'html') {
        const html = buildLandingPageHtmlString(
          report.results,
          report.summary,
          report.runId,
          exportOptions
        );
        return {
          body: html,
          contentType: 'text/html; charset=utf-8',
          filename: `${baseName}.html`,
        };
      }

      if (format === 'csv') {
        return {
          body: buildLandingPageCsvString(report.results, exportOptions),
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
}

export const landingPageAnalysisAutomation = createLandingPageAnalysisAutomation({
  id: 'landing-page-analysis',
  name: 'Landing Page Analysis',
  shortName: 'LP Go Live Check',
  description:
    'Complete 20-column GPL landing page audit via headless Chromium: cache-busting (?busted=), HTTP 200, password gates, GTM-M7T2KZD & other GTM tags, Salesforce Beacon, Microsoft Clarity, Monotype GI Sans, live form submission + GCLID/IP payload & API response, SEO metadata, and Page Speed.',
});

export type {
  LandingPageAnalysisConfig,
  LandingPageAnalysisSummary,
  LandingPageAuditResult,
};
