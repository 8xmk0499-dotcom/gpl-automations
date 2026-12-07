import crypto from 'crypto';
import defaultSanityConfig from '../../../data/deployment-sanity-config.json';
import defaultLeadFormConfigJson from '../../../data/lead-form-urls.json';
import {
  AutomationDefinition,
  AutomationExportFormat,
  AutomationSummaryMetric,
  ExportedFile,
  SavedAutomationReport,
} from '../../lib/automations/types';
import { formatIstDateTime, formatIstFileTimestamp } from '../../utils/date-format';
import type { FormFieldMap, TestUserPayload } from '../deployment-sanity-check/lib/types';
import { normalizeAndDeduplicateUrls } from '../ssl-domain-expiry';
import {
  buildLeadFormCsvString,
  buildLeadFormExcelBuffer,
  buildLeadFormHtmlString,
  buildLeadFormSummary,
} from './reporters';
import { expandLeadFormTargets, runLeadFormBatch } from './runner';
import type {
  LeadFormConfig,
  LeadFormResult,
  LeadFormSettings,
  LeadFormSummary,
  LeadFormTarget,
} from './types';

function cleanTestUser(raw: unknown): TestUserPayload {
  const defaults = defaultSanityConfig.testUser as TestUserPayload;
  if (!raw || typeof raw !== 'object') return { ...defaults };
  const candidate = raw as Partial<TestUserPayload>;
  return {
    fullName:
      typeof candidate.fullName === 'string' && candidate.fullName.trim()
        ? candidate.fullName.trim()
        : defaults.fullName,
    email:
      typeof candidate.email === 'string' && candidate.email.trim()
        ? candidate.email.trim()
        : defaults.email,
    phone:
      typeof candidate.phone === 'string' && candidate.phone.trim()
        ? candidate.phone.trim()
        : defaults.phone,
    countryCode:
      typeof candidate.countryCode === 'string' && candidate.countryCode.trim()
        ? candidate.countryCode.trim()
        : defaults.countryCode,
    country:
      typeof candidate.country === 'string' && candidate.country.trim()
        ? candidate.country.trim()
        : defaults.country,
    city:
      typeof candidate.city === 'string' && candidate.city.trim()
        ? candidate.city.trim()
        : defaults.city,
    message:
      typeof candidate.message === 'string' && candidate.message.trim()
        ? candidate.message.trim()
        : defaults.message,
    consent:
      typeof candidate.consent === 'boolean' ? candidate.consent : defaults.consent,
    property:
      typeof candidate.property === 'string' && candidate.property.trim()
        ? candidate.property.trim()
        : defaults.property,
  };
}

function cleanSettings(raw: unknown): LeadFormSettings {
  const defaults = defaultLeadFormConfigJson.settings as LeadFormSettings;
  if (!raw || typeof raw !== 'object') return { ...defaults };
  const s = raw as Partial<LeadFormSettings>;
  const delayNum = Number(s.betweenUrlDelaySeconds ?? defaults.betweenUrlDelaySeconds);
  return {
    testDoubleSubmitButtonCheck:
      typeof s.testDoubleSubmitButtonCheck === 'boolean'
        ? s.testDoubleSubmitButtonCheck
        : defaults.testDoubleSubmitButtonCheck,
    rotateTestDataPerUrl:
      typeof s.rotateTestDataPerUrl === 'boolean'
        ? s.rotateTestDataPerUrl
        : defaults.rotateTestDataPerUrl,
    rotateEmailOnlyPerUrl:
      typeof s.rotateEmailOnlyPerUrl === 'boolean'
        ? s.rotateEmailOnlyPerUrl
        : defaults.rotateEmailOnlyPerUrl,
    betweenUrlDelaySeconds: Number.isFinite(delayNum) ? Math.max(0, Math.min(120, delayNum)) : 3,
  };
}

export function buildLeadFormMetrics(summary: LeadFormSummary): AutomationSummaryMetric[] {
  return [
    { label: 'Total Forms', value: summary.totalTargets, tone: 'neutral' },
    {
      label: 'Passed',
      value: summary.passedTargets,
      tone: summary.passedTargets === summary.totalTargets ? 'success' : 'warning',
    },
    {
      label: 'Failed',
      value: summary.failedTargets,
      tone: summary.failedTargets > 0 ? 'danger' : 'success',
    },
    {
      label: 'API Success',
      value: `${summary.apiSuccessCount}/${summary.totalTargets}`,
      tone: summary.apiSuccessCount === summary.totalTargets ? 'success' : 'warning',
    },
    {
      label: 'Payload Passed',
      value: `${summary.payloadPassedCount}/${summary.totalTargets}`,
      tone: summary.payloadPassedCount === summary.totalTargets ? 'success' : 'warning',
    },
  ];
}

export function assembleLeadFormReport(
  results: LeadFormResult[],
  startedDate: Date,
  triggeredBy: 'dashboard' | 'api' | 'cron' = 'dashboard',
  urlsUsed?: string[],
  settingsUsed?: LeadFormSettings
): SavedAutomationReport<LeadFormResult, LeadFormSummary> {
  const completedDate = new Date();
  const sortedResults = [...results]
    .sort((a, b) => a.srNo - b.srNo)
    .map((item, idx) => ({ ...item, srNo: idx + 1 }));

  const generatedAt = formatIstDateTime(completedDate);
  const summary = buildLeadFormSummary(sortedResults, generatedAt);
  const shortHex = crypto.randomBytes(2).toString('hex');
  const runId = `${formatIstFileTimestamp(completedDate)}_${shortHex}`;

  return {
    version: 1,
    runId,
    automationId: 'lead-form-submission',
    automationName: 'Lead Form Submission',
    startedAt: startedDate.toISOString(),
    completedAt: completedDate.toISOString(),
    runDateTimeIst: generatedAt,
    durationMs: Math.max(0, completedDate.getTime() - startedDate.getTime()),
    status: summary.failedTargets > 0 ? 'completed_with_issues' : 'completed',
    triggeredBy,
    totalItems: sortedResults.length,
    metrics: buildLeadFormMetrics(summary),
    summary,
    results: sortedResults,
    configUsed: urlsUsed
      ? { urlCount: urlsUsed.length, urls: urlsUsed, settings: settingsUsed }
      : undefined,
  };
}

export const leadFormSubmissionAutomation: AutomationDefinition<
  LeadFormConfig,
  LeadFormResult,
  LeadFormSummary
> = {
  id: 'lead-form-submission',
  name: 'Lead Form Submission',
  shortName: 'Lead Form Suite',
  description:
    'Runs the full multi-URL lead form submission suite (sticky, popup, on-page, and homepage nav forms), validates API payload formData, compares thank-you IDs, and supports URL filter/limit/override and per-URL data rotation.',
  category: 'Lead Funnel & CRM QA',
  icon: 'globe',
  status: 'active',
  exportFormats: ['xlsx', 'html', 'csv', 'json'],
  supportsBatchRun: true,
  supportsConfigEdit: true,

  async getDefaultConfig(): Promise<LeadFormConfig> {
    const rawUrls = Array.isArray(defaultLeadFormConfigJson.urls)
      ? defaultLeadFormConfigJson.urls
      : [];
    return {
      urls: normalizeAndDeduplicateUrls(rawUrls),
      settings: cleanSettings(defaultLeadFormConfigJson.settings),
      testUser: cleanTestUser(defaultSanityConfig.testUser),
      fieldMap: defaultSanityConfig.fieldMap as FormFieldMap,
    };
  },

  validateConfig(raw: unknown): LeadFormConfig {
    let candidateUrls: string[] = [];
    const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

    if (Array.isArray(raw)) {
      candidateUrls = raw.map(String);
    } else if (Array.isArray(obj.urls)) {
      candidateUrls = obj.urls.map(String);
    } else if (typeof obj.urlsText === 'string') {
      candidateUrls = obj.urlsText.split(/\r?\n/);
    }

    const cleanedUrls = normalizeAndDeduplicateUrls(candidateUrls);
    if (cleanedUrls.length === 0) {
      throw new Error('Please provide at least one valid http:// or https:// URL.');
    }

    return {
      urls: cleanedUrls,
      settings: cleanSettings(obj.settings),
      testUser: cleanTestUser(obj.testUser),
      fieldMap:
        (obj.fieldMap as FormFieldMap | undefined) ||
        (defaultSanityConfig.fieldMap as FormFieldMap),
    };
  },

  async run(config, options) {
    const startedAt = new Date();
    const cleanedUrls = normalizeAndDeduplicateUrls(config.urls);
    const targets = expandLeadFormTargets(cleanedUrls);
    const results = await runLeadFormBatch(
      targets,
      config.testUser,
      config.fieldMap,
      config.settings
    );
    return assembleLeadFormReport(
      results,
      startedAt,
      options?.triggeredBy || 'dashboard',
      cleanedUrls,
      config.settings
    );
  },

  buildMetrics: buildLeadFormMetrics,

  async exportReport(
    report: SavedAutomationReport<LeadFormResult, LeadFormSummary>,
    format: AutomationExportFormat
  ): Promise<ExportedFile> {
    const baseName = `lead-form-submission-${report.runId}`;

    if (format === 'xlsx') {
      const buffer = await buildLeadFormExcelBuffer(report.results);
      return {
        body: buffer,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        filename: `${baseName}.xlsx`,
      };
    }

    if (format === 'html') {
      const html = buildLeadFormHtmlString(report.results, report.summary, report.runId);
      return {
        body: html,
        contentType: 'text/html; charset=utf-8',
        filename: `${baseName}.html`,
      };
    }

    if (format === 'csv') {
      return {
        body: buildLeadFormCsvString(report.results),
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

export type {
  LeadFormConfig,
  LeadFormResult,
  LeadFormSettings,
  LeadFormSummary,
  LeadFormTarget,
};
