import { NextRequest, NextResponse } from 'next/server';
import { getAutomationById } from '@/automations/registry';
import { isRequestAuthenticated, verifyReportShareToken } from '@/lib/auth';
import { AutomationExportFormat } from '@/lib/automations/types';
import { getAutomationReport } from '@/lib/storage/report-store';

export const dynamic = 'force-dynamic';

const VALID_FORMATS = new Set<AutomationExportFormat>(['xlsx', 'html', 'csv', 'json']);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ automationId: string; runId: string }> }
) {
  const { automationId, runId } = await context.params;
  const shareToken = req.nextUrl.searchParams.get('shareToken') || '';
  const authorizedByShare = Boolean(
    shareToken && verifyReportShareToken(shareToken, automationId, runId)
  );

  if (!authorizedByShare && !(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const automation = getAutomationById(automationId);
  if (!automation) {
    return NextResponse.json({ error: 'Automation not found' }, { status: 404 });
  }

  const formatRaw = (req.nextUrl.searchParams.get('format') || 'xlsx').toLowerCase();
  if (!VALID_FORMATS.has(formatRaw as AutomationExportFormat)) {
    return NextResponse.json({ error: `Unsupported format: ${formatRaw}` }, { status: 400 });
  }
  const format = formatRaw as AutomationExportFormat;

  const report = await getAutomationReport(automation.id, runId);
  if (!report) {
    return NextResponse.json({ error: 'Report not found' }, { status: 404 });
  }

  const exported = await automation.exportReport(report, format);
  const body =
    typeof exported.body === 'string'
      ? exported.body
      : new Uint8Array(exported.body);

  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': exported.contentType,
      'Content-Disposition': `attachment; filename="${exported.filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
