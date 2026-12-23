import { notFound } from 'next/navigation';
import {
  DeploymentSanityConfig,
  DeploymentSanityResult,
  DeploymentSanitySummary,
} from '@/automations/deployment-sanity-check';
import {
  LandingPageAnalysisConfig,
  LandingPageAnalysisSummary,
  LandingPageAuditResult,
} from '@/automations/landing-page-analysis';
import {
  LeadFormConfig,
  LeadFormResult,
  LeadFormSummary,
} from '@/automations/lead-form-submission';
import {
  MonotypeConfig,
  MonotypePageResult,
  MonotypeSummary,
} from '@/automations/monotype-page-analysis';
import { getAutomationById, listAutomationsPublic } from '@/automations/registry';
import { SslDomainConfig } from '@/automations/ssl-domain-expiry';
import { DeploymentSanityWorkspace } from '@/components/DeploymentSanityWorkspace';
import { LandingPageWorkspace } from '@/components/LandingPageWorkspace';
import { LeadFormWorkspace } from '@/components/LeadFormWorkspace';
import { MonotypeWorkspace } from '@/components/MonotypeWorkspace';
import { ProtectedShell } from '@/components/ProtectedShell';
import { SslDomainWorkspace } from '@/components/SslDomainWorkspace';
import { isAuthEnabled, isRequestAuthenticated } from '@/lib/auth';
import { SavedAutomationReport, SavedReportMeta } from '@/lib/automations/types';
import {
  getAutomationReport,
  getStorageMode,
  listAutomationReports,
  loadAutomationConfig,
} from '@/lib/storage/report-store';
import { PageCheckResult, ReportSummary } from '@/types';

export const dynamic = 'force-dynamic';

export default async function AutomationPage({
  params,
  searchParams,
}: {
  params: Promise<{ automationId: string }>;
  searchParams: Promise<{ runId?: string }>;
}) {
  const { automationId } = await params;
  const { runId } = await searchParams;

  const automation = getAutomationById(automationId);
  if (!automation) {
    notFound();
  }

  const automations = listAutomationsPublic();
  const storageMode = getStorageMode();
  const authEnabled = isAuthEnabled();
  const authenticated = await isRequestAuthenticated();

  let reports: SavedReportMeta[] = [];
  let initialLatestReport: SavedAutomationReport<unknown, Record<string, unknown>> | null = null;
  let urls: string[] = [];
  let submitForms = true;
  let deploymentSanityConfig: DeploymentSanityConfig | null = null;
  let leadFormConfig: LeadFormConfig | null = null;
  let isDefaultConfig = true;

  if (authenticated) {
    reports = await listAutomationReports(automation.id, 100);
    const targetRunId = runId || reports[0]?.runId;
    if (targetRunId) {
      initialLatestReport = await getAutomationReport<unknown, Record<string, unknown>>(
        automation.id,
        targetRunId
      );
    }

    const savedCfg = await loadAutomationConfig<
      | SslDomainConfig
      | MonotypeConfig
      | LandingPageAnalysisConfig
      | DeploymentSanityConfig
      | LeadFormConfig
    >(automation.id);
    if (
      automation.id === 'deployment-sanity-check' ||
      automation.id === 'deployment-sanity-check-pp-pages' ||
      automation.id === 'monthly-patching'
    ) {
      if (savedCfg && 'targets' in savedCfg && Array.isArray(savedCfg.targets)) {
        deploymentSanityConfig = savedCfg;
        urls = savedCfg.urls || savedCfg.targets.map((t) => t.url);
        isDefaultConfig = false;
      } else {
        const defCfg = (await automation.getDefaultConfig()) as DeploymentSanityConfig;
        deploymentSanityConfig = defCfg;
        urls = defCfg.urls;
        isDefaultConfig = true;
      }
    } else if (automation.id === 'lead-form-submission') {
      if (savedCfg && 'urls' in savedCfg && Array.isArray(savedCfg.urls) && 'settings' in savedCfg) {
        leadFormConfig = savedCfg as LeadFormConfig;
        urls = savedCfg.urls;
        isDefaultConfig = false;
      } else {
        const defCfg = (await automation.getDefaultConfig()) as LeadFormConfig;
        leadFormConfig = defCfg;
        urls = defCfg.urls;
        isDefaultConfig = true;
      }
    } else if (savedCfg && Array.isArray(savedCfg.urls)) {
      urls = savedCfg.urls;
      if ('submitForms' in savedCfg && typeof savedCfg.submitForms === 'boolean') {
        submitForms = savedCfg.submitForms;
      }
      isDefaultConfig = false;
    } else {
      const defCfg = (await automation.getDefaultConfig()) as
        | SslDomainConfig
        | MonotypeConfig
        | LandingPageAnalysisConfig;
      urls = defCfg.urls;
      if ('submitForms' in defCfg && typeof defCfg.submitForms === 'boolean') {
        submitForms = defCfg.submitForms;
      }
      isDefaultConfig = true;
    }
  }

  if (
    (automation.id === 'deployment-sanity-check' ||
      automation.id === 'deployment-sanity-check-pp-pages' ||
      automation.id === 'monthly-patching') &&
    !deploymentSanityConfig
  ) {
    deploymentSanityConfig = (await automation.getDefaultConfig()) as DeploymentSanityConfig;
  }
  if (automation.id === 'lead-form-submission' && !leadFormConfig) {
    leadFormConfig = (await automation.getDefaultConfig()) as LeadFormConfig;
  }

  return (
    <ProtectedShell
      automations={automations}
      storageMode={storageMode}
      authEnabled={authEnabled}
      initiallyAuthenticated={authenticated}
    >
      {automation.id === 'lead-form-submission' && leadFormConfig ? (
        <LeadFormWorkspace
          initialReports={reports}
          initialLatestReport={
            initialLatestReport as SavedAutomationReport<LeadFormResult, LeadFormSummary> | null
          }
          initialConfig={leadFormConfig}
          initialIsDefaultConfig={isDefaultConfig}
          initialStorageMode={storageMode}
          requestedRunId={runId}
        />
      ) : (automation.id === 'deployment-sanity-check' ||
          automation.id === 'deployment-sanity-check-pp-pages' ||
          automation.id === 'monthly-patching') &&
        deploymentSanityConfig ? (
        <DeploymentSanityWorkspace
          automationId={automation.id}
          automationName={automation.name}
          description={automation.description}
          initialReports={reports}
          initialLatestReport={
            initialLatestReport as SavedAutomationReport<
              DeploymentSanityResult,
              DeploymentSanitySummary
            > | null
          }
          initialConfig={deploymentSanityConfig}
          initialIsDefaultConfig={isDefaultConfig}
          initialStorageMode={storageMode}
          requestedRunId={runId}
        />
      ) : automation.id === 'landing-page-analysis' ||
        automation.id === 'pp-go-live-check' ? (
        <LandingPageWorkspace
          automationId={automation.id}
          automationTitle={automation.name}
          initialReports={reports}
          initialLatestReport={
            initialLatestReport as SavedAutomationReport<
              LandingPageAuditResult,
              LandingPageAnalysisSummary
            > | null
          }
          initialUrls={urls}
          initialSubmitForms={submitForms}
          initialIsDefaultConfig={isDefaultConfig}
          initialStorageMode={storageMode}
          requestedRunId={runId}
        />
      ) : automation.id === 'monotype-page-analysis' ? (
        <MonotypeWorkspace
          initialReports={reports}
          initialLatestReport={
            initialLatestReport as SavedAutomationReport<
              MonotypePageResult,
              MonotypeSummary
            > | null
          }
          initialUrls={urls}
          initialIsDefaultConfig={isDefaultConfig}
          initialStorageMode={storageMode}
          requestedRunId={runId}
        />
      ) : (
        <SslDomainWorkspace
          initialReports={reports}
          initialLatestReport={
            initialLatestReport as SavedAutomationReport<PageCheckResult, ReportSummary> | null
          }
          initialUrls={urls}
          initialIsDefaultConfig={isDefaultConfig}
          initialStorageMode={storageMode}
          requestedRunId={runId}
        />
      )}
    </ProtectedShell>
  );
}
