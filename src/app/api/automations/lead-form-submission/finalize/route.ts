import { NextRequest, NextResponse } from 'next/server';
import {
  assembleLeadFormReport,
  LeadFormResult,
  LeadFormSettings,
} from '@/automations/lead-form-submission';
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
      results?: LeadFormResult[];
      startedAt?: string;
      urlsUsed?: string[];
      settingsUsed?: LeadFormSettings;
      triggeredBy?: 'dashboard' | 'api' | 'cron';
    };

    if (!Array.isArray(body.results) || body.results.length === 0) {
      return NextResponse.json({ error: 'Results array is required' }, { status: 400 });
    }

    const startedDate = body.startedAt ? new Date(body.startedAt) : new Date();
    const safeStarted = Number.isNaN(startedDate.getTime()) ? new Date() : startedDate;

    const report = assembleLeadFormReport(
      body.results,
      safeStarted,
      body.triggeredBy || 'dashboard',
      body.urlsUsed,
      body.settingsUsed
    );

    await saveAutomationReport(report);

    return NextResponse.json({
      ok: true,
      storageMode: getStorageMode(),
      report,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to finalize lead form report';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
