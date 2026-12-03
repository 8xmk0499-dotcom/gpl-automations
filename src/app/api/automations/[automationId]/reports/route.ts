import { NextRequest, NextResponse } from 'next/server';
import { getAutomationById } from '@/automations/registry';
import { isRequestAuthenticated } from '@/lib/auth';
import { getStorageMode, listAutomationReports } from '@/lib/storage/report-store';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ automationId: string }> }
) {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { automationId } = await context.params;
  const automation = getAutomationById(automationId);
  if (!automation) {
    return NextResponse.json({ error: 'Automation not found' }, { status: 404 });
  }

  const limitParam = Number(req.nextUrl.searchParams.get('limit') || '100');
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, limitParam), 500) : 100;

  const reports = await listAutomationReports(automation.id, limit);

  return NextResponse.json({
    automationId: automation.id,
    automationName: automation.name,
    storageMode: getStorageMode(),
    reports,
  });
}
