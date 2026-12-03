import { NextRequest, NextResponse } from 'next/server';
import { getAutomationById } from '@/automations/registry';
import { isRequestAuthenticated } from '@/lib/auth';
import {
  deleteAutomationReport,
  getAutomationReport,
} from '@/lib/storage/report-store';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ automationId: string; runId: string }> }
) {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { automationId, runId } = await context.params;
  const automation = getAutomationById(automationId);
  if (!automation) {
    return NextResponse.json({ error: 'Automation not found' }, { status: 404 });
  }

  const report = await getAutomationReport(automation.id, runId);
  if (!report) {
    return NextResponse.json({ error: 'Report not found' }, { status: 404 });
  }

  return NextResponse.json({ report });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ automationId: string; runId: string }> }
) {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { automationId, runId } = await context.params;
  const automation = getAutomationById(automationId);
  if (!automation) {
    return NextResponse.json({ error: 'Automation not found' }, { status: 404 });
  }

  const deleted = await deleteAutomationReport(automation.id, runId);
  return NextResponse.json({ ok: deleted });
}
