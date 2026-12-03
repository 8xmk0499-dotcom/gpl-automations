import { NextRequest, NextResponse } from 'next/server';
import { getAutomationById } from '@/automations/registry';
import { isRequestAuthenticated } from '@/lib/auth';
import {
  getStorageMode,
  loadAutomationConfig,
  saveAutomationReport,
} from '@/lib/storage/report-store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ automationId: string }> }
) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get('authorization');
  const isCronAuthorized = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

  if (!isCronAuthorized && !(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { automationId } = await context.params;
  const automation = getAutomationById(automationId);
  if (!automation) {
    return NextResponse.json({ error: 'Automation not found' }, { status: 404 });
  }

  try {
    let rawBody: unknown = null;
    const text = await req.text();
    if (text.trim()) {
      rawBody = JSON.parse(text);
    }

    let config: unknown;
    if (rawBody && typeof rawBody === 'object' && Object.keys(rawBody).length > 0) {
      config = automation.validateConfig(rawBody);
    } else {
      const saved = await loadAutomationConfig(automation.id);
      config = saved || (await automation.getDefaultConfig());
    }

    const triggeredBy = isCronAuthorized ? 'cron' : 'dashboard';
    const report = await automation.run(config, { triggeredBy });
    await saveAutomationReport(report);

    return NextResponse.json({
      ok: true,
      storageMode: getStorageMode(),
      report,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Automation run failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
