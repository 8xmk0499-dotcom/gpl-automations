import { listAutomationsPublic } from '@/automations/registry';
import { ProtectedShell } from '@/components/ProtectedShell';
import { ReportsArchiveClient } from '@/components/ReportsArchiveClient';
import { isAuthEnabled, isRequestAuthenticated } from '@/lib/auth';
import { SavedReportMeta } from '@/lib/automations/types';
import { getStorageMode, listAutomationReports } from '@/lib/storage/report-store';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const automations = listAutomationsPublic();
  const storageMode = getStorageMode();
  const authEnabled = isAuthEnabled();
  const authenticated = await isRequestAuthenticated();

  const reportsByAutomation: Record<string, SavedReportMeta[]> = {};

  if (authenticated) {
    await Promise.all(
      automations.map(async (auto) => {
        reportsByAutomation[auto.id] = await listAutomationReports(auto.id, 100);
      })
    );
  }

  return (
    <ProtectedShell
      automations={automations}
      storageMode={storageMode}
      authEnabled={authEnabled}
      initiallyAuthenticated={authenticated}
    >
      <ReportsArchiveClient
        automations={automations}
        reportsByAutomation={reportsByAutomation}
        storageMode={storageMode}
      />
    </ProtectedShell>
  );
}
