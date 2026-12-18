import { NextRequest, NextResponse } from 'next/server';
import {
  assembleLandingPageReport,
  LandingPageAuditResult,
} from '@/automations/landing-page-analysis';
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
      results?: LandingPageAuditResult[];
      startedAt?: string;
      urlsUsed?: string[];
      submitForms?: boolean;
      triggeredBy?: 'dashboard' | 'api' | 'cron';
    };

    if (!Array.isArray(body.results) || body.results.length === 0) {
      return NextResponse.json({ error: 'Results array is required' }, { status: 400 });
    }

    const startedDate = body.startedAt ? new Date(body.startedAt) : new Date();
    const safeStarted = Number.isNaN(startedDate.getTime()) ? new Date() : startedDate;

    const report = assembleLandingPageReport(
      body.results,
      safeStarted,
      body.triggeredBy || 'dashboard',
      body.urlsUsed,
      body.submitForms !== false,
      {
        automationId: 'pp-go-live-check',
        automationName: 'PP Go Live Check',
        includeBeaconClarityGclidIp: false,
      }
    );

    await saveAutomationReport(report);

    return NextResponse.json({
      ok: true,
      storageMode: getStorageMode(),
      report,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to finalize PP Go Live report';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
