import { getAutomationById, listAutomationsPublic } from '../automations/registry';
import { SslDomainConfig } from '../automations/ssl-domain-expiry';
import {
  DashboardAutomationCardData,
  DashboardClient,
} from '../components/DashboardClient';
import { ProtectedShell } from '../components/ProtectedShell';
import { isAuthEnabled, isRequestAuthenticated } from '../lib/auth';
import {
  getStorageMode,
  listAutomationReports,
  loadAutomationConfig,
} from '../lib/storage/report-store';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const authEnabled = isAuthEnabled();
  const authenticated = await isRequestAuthenticated();
  const automations = listAutomationsPublic();
  const storageMode = getStorageMode();

  let cards: DashboardAutomationCardData[] = [];

  if (authenticated) {
    cards = await Promise.all(
      automations.map(async (auto) => {
        const reports = await listAutomationReports(auto.id, 100);
        const def = getAutomationById(auto.id);
        let configuredItemCount = 0;

        if (def) {
          const savedCfg = await loadAutomationConfig<SslDomainConfig>(auto.id);
          const cfg = savedCfg || ((await def.getDefaultConfig()) as SslDomainConfig);
          configuredItemCount = Array.isArray(cfg?.urls) ? cfg.urls.length : 0;
        }

        return {
          ...auto,
          reportCount: reports.length,
          latestReport: reports[0] || null,
          configuredItemCount,
        };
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
      <DashboardClient automations={cards} storageMode={storageMode} />
    </ProtectedShell>
  );
}
