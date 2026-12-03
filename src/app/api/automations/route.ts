import { NextResponse } from 'next/server';
import { listAutomationsPublic } from '../../../automations/registry';
import { isRequestAuthenticated } from '../../../lib/auth';
import { getStorageMode, listAutomationReports } from '../../../lib/storage/report-store';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const automations = listAutomationsPublic();
  const storageMode = getStorageMode();

  const enriched = await Promise.all(
    automations.map(async (automation) => {
      const reports = await listAutomationReports(automation.id, 25);
      return {
        ...automation,
        reportCount: reports.length,
        latestReport: reports[0] || null,
      };
    })
  );

  return NextResponse.json({
    platform: 'GPL Automations',
    storageMode,
    automations: enriched,
  });
}
