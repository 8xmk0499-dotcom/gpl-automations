import { notFound } from 'next/navigation';
import { getAutomationById, listAutomationsPublic } from '@/automations/registry';
import { SslDomainConfig } from '@/automations/ssl-domain-expiry';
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
  let initialLatestReport: SavedAutomationReport<PageCheckResult, ReportSummary> | null = null;
  let urls: string[] = [];
  let isDefaultConfig = true;

  if (authenticated) {
    reports = await listAutomationReports(automation.id, 100);
    const targetRunId = runId || reports[0]?.runId;
    if (targetRunId) {
      initialLatestReport = await getAutomationReport<PageCheckResult, ReportSummary>(
        automation.id,
        targetRunId
      );
    }

    const savedCfg = await loadAutomationConfig<SslDomainConfig>(automation.id);
    if (savedCfg && Array.isArray(savedCfg.urls)) {
      urls = savedCfg.urls;
      isDefaultConfig = false;
    } else {
      const defCfg = (await automation.getDefaultConfig()) as SslDomainConfig;
      urls = defCfg.urls;
      isDefaultConfig = true;
    }
  }

  return (
    <ProtectedShell
      automations={automations}
      storageMode={storageMode}
      authEnabled={authEnabled}
      initiallyAuthenticated={authenticated}
    >
      <SslDomainWorkspace
        initialReports={reports}
        initialLatestReport={initialLatestReport}
        initialUrls={urls}
        initialIsDefaultConfig={isDefaultConfig}
        initialStorageMode={storageMode}
        requestedRunId={runId}
      />
    </ProtectedShell>
  );
}
