import { NextRequest, NextResponse } from 'next/server';
import {
  assembleDeploymentSanityReport,
  DeploymentSanityResult,
  DeploymentSanityTarget,
} from '@/automations/deployment-sanity-check';
import { isRequestAuthenticated } from '@/lib/auth';
import { getStorageMode, saveAutomationReport } from '@/lib/storage/report-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      results?: DeploymentSanityResult[];
      startedAt?: string;
      targetsUsed?: DeploymentSanityTarget[];
      triggeredBy?: 'dashboard' | 'api' | 'cron';
    };

    if (!Array.isArray(body.results) || body.results.length === 0) {
      return NextResponse.json({ error: 'Results array is required' }, { status: 400 });
    }

    const startedDate = body.startedAt ? new Date(body.startedAt) : new Date();
    const safeStarted = Number.isNaN(startedDate.getTime()) ? new Date() : startedDate;

    const report = assembleDeploymentSanityReport(
      body.results,
      safeStarted,
      body.triggeredBy || 'dashboard',
      body.targetsUsed,
      {
        automationId: 'deployment-sanity-check-pp-pages',
        automationName: 'Deployment Sanity Check PP Pages',
      }
    );

    await saveAutomationReport(report);

    return NextResponse.json({
      ok: true,
      storageMode: getStorageMode(),
      report,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to finalize deployment sanity PP pages report';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
