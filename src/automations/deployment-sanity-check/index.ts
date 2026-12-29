import crypto from 'crypto';
import defaultConfigJson from '../../../data/deployment-sanity-config.json';
import {
  AutomationDefinition,
  AutomationExportFormat,
  AutomationSummaryMetric,
  ExportedFile,
  SavedAutomationReport,
} from '../../lib/automations/types';
import { formatIstDateTime, formatIstFileTimestamp } from '../../utils/date-format';
import type { FormFieldMap, TestUserPayload } from './lib/types';
import { normalizeCanonicalSanityUrl } from './lib/url-helpers';
import {
  buildDeploymentSanityCsvString,
  buildDeploymentSanityExcelBuffer,
  buildDeploymentSanityHtmlString,
  buildDeploymentSanitySummary,
} from './reporters';
import { runDeploymentSanityBatch } from './runner';
import type {
  DeploymentSanityConfig,
  DeploymentSanityResult,
  DeploymentSanitySummary,
  DeploymentSanityTarget,
} from './types';

function cleanTargets(rawTargets: unknown): DeploymentSanityTarget[] {
  if (!Array.isArray(rawTargets)) return [];
  const cleaned: DeploymentSanityTarget[] = [];

  for (let i = 0; i < rawTargets.length; i++) {
    const item = rawTargets[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<DeploymentSanityTarget>;
    const rawUrl = typeof obj.url === 'string' ? obj.url.trim() : '';
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;
    const url = normalizeCanonicalSanityUrl(rawUrl);
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';

    const suite = obj.suite === 'GTM' ? 'GTM' : 'Forms';
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `${suite.toLowerCase()}-${i + 1}`;
    const target: DeploymentSanityTarget = {
      id,
      suite,
      name: name || `${suite} Check ${i + 1}`,
      url,
    };

    if (
      obj.homepageNavForm === 'Get In Touch' ||
      obj.homepageNavForm === 'Request Callback'
    ) {
      target.homepageNavForm = obj.homepageNavForm;
    }
    if (typeof obj.property === 'string' && obj.property.trim()) {
      target.property = obj.property.trim();
    }
    if (Array.isArray(obj.leadIdParamNames) && obj.leadIdParamNames.length > 0) {
      target.leadIdParamNames = obj.leadIdParamNames.map(String).filter(Boolean);
    }
    if (typeof obj.includeTrackingChecks === 'boolean') {
      target.includeTrackingChecks = obj.includeTrackingChecks;
    }
    if (typeof obj.includePayloadAndApiChecks === 'boolean') {
      target.includePayloadAndApiChecks = obj.includePayloadAndApiChecks;
    }
    cleaned.push(target);
  }

  return cleaned;
}

function cleanTestUser(raw: unknown): TestUserPayload {
  const defaults = defaultConfigJson.testUser as TestUserPayload;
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

export function buildDeploymentSanityMetrics(
  summary: DeploymentSanitySummary
): AutomationSummaryMetric[] {
  const metrics: AutomationSummaryMetric[] = [
    { label: 'Total Checks', value: summary.totalChecks, tone: 'neutral' },
    {
      label: 'Passed',
      value: summary.passedChecks,
      tone: summary.passedChecks === summary.totalChecks ? 'success' : 'warning',
    },
    {
      label: 'Failed',
      value: summary.failedChecks,
      tone: summary.failedChecks > 0 ? 'danger' : 'success',
    },
    {
      label: 'GTM Tags',
      value: `${summary.gtmPassed}/${summary.gtmTotal}`,
      tone: summary.gtmPassed === summary.gtmTotal ? 'success' : 'danger',
    },
    {
      label: 'Selected Forms',
      value: `${summary.formsPassed}/${summary.formsTotal}`,
      tone: summary.formsPassed === summary.formsTotal ? 'success' : 'danger',
    },
  ];

  if ((summary.clarityTotal ?? 0) > 0) {
    const clarityPassed = summary.clarityPassed ?? 0;
    const clarityTotal = summary.clarityTotal ?? 0;
    metrics.push({
      label: 'Microsoft Clarity',
      value: `${clarityPassed}/${clarityTotal}`,
      tone: clarityPassed === clarityTotal ? 'success' : 'danger',
    });
  }

  if ((summary.beaconTotal ?? 0) > 0) {
    const beaconPassed = summary.beaconPassed ?? 0;
    const beaconTotal = summary.beaconTotal ?? 0;
    metrics.push({
      label: 'Salesforce Beacon',
      value: `${beaconPassed}/${beaconTotal}`,
      tone: beaconPassed === beaconTotal ? 'success' : 'danger',
    });
  }

  return metrics;
}

export function assembleDeploymentSanityReport(
  results: DeploymentSanityResult[],
  startedDate: Date,
  triggeredBy: 'dashboard' | 'api' | 'cron' = 'dashboard',
  targetsUsed?: DeploymentSanityTarget[],
  automationMeta?: { automationId: string; automationName: string }
): SavedAutomationReport<DeploymentSanityResult, DeploymentSanitySummary> {
  const completedDate = new Date();
  const sortedResults = [...results]
    .sort((a, b) => a.srNo - b.srNo)
    .map((item, idx) => ({ ...item, srNo: idx + 1 }));

  const generatedAt = formatIstDateTime(completedDate);
  const summary = buildDeploymentSanitySummary(sortedResults, generatedAt);
  const shortHex = crypto.randomBytes(2).toString('hex');
  const runId = `${formatIstFileTimestamp(completedDate)}_${shortHex}`;
  const automationId = automationMeta?.automationId || 'deployment-sanity-check';
  const automationName = automationMeta?.automationName || 'Deployment Sanity Check';

  return {
    version: 1,
    runId,
    automationId,
    automationName,
    startedAt: startedDate.toISOString(),
    completedAt: completedDate.toISOString(),
    runDateTimeIst: generatedAt,
    durationMs: Math.max(0, completedDate.getTime() - startedDate.getTime()),
    status: summary.failedChecks > 0 ? 'completed_with_issues' : 'completed',
    triggeredBy,
    totalItems: sortedResults.length,
    metrics: buildDeploymentSanityMetrics(summary),
    summary,
    results: sortedResults,
    configUsed: targetsUsed
      ? { targetCount: targetsUsed.length, targets: targetsUsed }
      : undefined,
  };
}

export interface DeploymentSanityAutomationOptions {
  id: string;
  name: string;
  shortName: string;
  description: string;
  includeTrackingChecks?: boolean;
  includePayloadAndApiChecks?: boolean;
  exportIncludePayloadAndApi?: boolean;
  cooldownOnAkamaiBlock?: boolean;
  pauseAfterEveryN?: number;
  batchPauseRangeMs?: [number, number];
  defaultConfigData?: {
    targets: unknown;
    testUser: unknown;
    fieldMap?: unknown;
  };
}

export function createDeploymentSanityAutomation(
  options: DeploymentSanityAutomationOptions
): AutomationDefinition<
  DeploymentSanityConfig,
  DeploymentSanityResult,
  DeploymentSanitySummary
> {
  const baseConfig = options.defaultConfigData || defaultConfigJson;
  const includeTrackingChecks = options.includeTrackingChecks !== false;
  const includePayloadAndApiChecks = options.includePayloadAndApiChecks !== false;
  const cooldownOnAkamaiBlock = Boolean(options.cooldownOnAkamaiBlock);
  const pauseAfterEveryN = options.pauseAfterEveryN;
  const batchPauseRangeMs = options.batchPauseRangeMs;

  return {
    id: options.id,
    name: options.name,
    shortName: options.shortName,
    description: options.description,
    category: 'Release & Lead Sanity',
    icon: 'bot',
    status: 'active',
    exportFormats: ['xlsx', 'html', 'csv', 'json'],
    supportsBatchRun: true,
    supportsConfigEdit: true,

    async getDefaultConfig(): Promise<DeploymentSanityConfig> {
      const targets = cleanTargets(baseConfig.targets);
      return {
        targets,
        testUser: cleanTestUser(baseConfig.testUser),
        fieldMap: (baseConfig.fieldMap as FormFieldMap | undefined) || (defaultConfigJson.fieldMap as FormFieldMap),
        urls: targets.map((t) => t.url),
      };
    },

    validateConfig(raw: unknown): DeploymentSanityConfig {
      const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      const targets = cleanTargets(obj.targets);
      if (targets.length === 0) {
        throw new Error('Please configure at least one valid GTM or Form sanity check target.');
      }
      return {
        targets,
        testUser: cleanTestUser(obj.testUser),
        fieldMap:
          (obj.fieldMap as FormFieldMap | undefined) ||
          (baseConfig.fieldMap as FormFieldMap | undefined) ||
          (defaultConfigJson.fieldMap as FormFieldMap),
        urls: targets.map((t) => t.url),
      };
    },

    async run(config, runOptions) {
      const startedAt = new Date();
      const targets = cleanTargets(config.targets);
      const results = await runDeploymentSanityBatch(
        targets,
        1,
        config.testUser,
        config.fieldMap,
        {
          includeTrackingChecks,
          includePayloadAndApiChecks,
          cooldownOnAkamaiBlock,
          pauseAfterEveryN,
          batchPauseRangeMs,
        }
      );
      return assembleDeploymentSanityReport(
        results,
        startedAt,
        runOptions?.triggeredBy || 'dashboard',
        targets,
        { automationId: options.id, automationName: options.name }
      );
    },

    buildMetrics: buildDeploymentSanityMetrics,

    async exportReport(
      report: SavedAutomationReport<DeploymentSanityResult, DeploymentSanitySummary>,
      format: AutomationExportFormat
    ): Promise<ExportedFile> {
      const baseName = `${options.id}-${report.runId}`;

      const exportOptions = {
        includePayloadAndApi:
          options.exportIncludePayloadAndApi ?? includePayloadAndApiChecks,
        reportTitle: `${options.name} Report`,
      };

      if (format === 'xlsx') {
        const buffer = await buildDeploymentSanityExcelBuffer(report.results, exportOptions);
        return {
          body: buffer,
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          filename: `${baseName}.xlsx`,
        };
      }

      if (format === 'html') {
        const html = buildDeploymentSanityHtmlString(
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
          body: buildDeploymentSanityCsvString(report.results, exportOptions),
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

export const deploymentSanityCheckAutomation = createDeploymentSanityAutomation({
  id: 'deployment-sanity-check',
  name: 'Deployment Sanity Check',
  shortName: 'Deployment Sanity',
  description:
    'Runs homepage Google Tag Manager (GTM) validation, Microsoft Clarity & Salesforce Beacon tracking checks across every tested page, and selected lead form submission checks (Get In Touch, Request Callback, Vanantara, and Blog GMLR) via headless Chromium.',
  defaultConfigData: defaultConfigJson,
});

export type {
  DeploymentSanityConfig,
  DeploymentSanityResult,
  DeploymentSanitySummary,
  DeploymentSanityTarget,
};
