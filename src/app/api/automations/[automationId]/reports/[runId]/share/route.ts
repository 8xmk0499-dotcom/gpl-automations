import { NextRequest, NextResponse } from 'next/server';
import { getAutomationById } from '@/automations/registry';
import { createReportShareToken, isRequestAuthenticated } from '@/lib/auth';
import { AutomationExportFormat } from '@/lib/automations/types';
import { getAutomationReport } from '@/lib/storage/report-store';

export const dynamic = 'force-dynamic';

const VALID_FORMATS = new Set<AutomationExportFormat>(['xlsx', 'html', 'csv', 'json']);

function isAllowedTeamsWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.webhook.office.com') ||
      host.endsWith('.logic.azure.com') ||
      host.endsWith('.api.powerplatform.com') ||
      host.endsWith('.office.com')
    );
  } catch {
    return false;
  }
}

export async function POST(
  req: NextRequest,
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

  const body = (await req.json().catch(() => ({}))) as {
    formats?: string[];
    teamsWebhookUrl?: string;
    note?: string;
  };

  const selectedFormats = Array.isArray(body.formats)
    ? body.formats.filter((f): f is AutomationExportFormat =>
        VALID_FORMATS.has(f as AutomationExportFormat)
      )
    : (['xlsx'] as AutomationExportFormat[]);

  const formatsToShare: AutomationExportFormat[] =
    selectedFormats.length > 0 ? selectedFormats : ['xlsx'];

  const expiresAtMs = Date.now() + 7 * 24 * 60 * 60 * 1000;
  const shareToken = createReportShareToken(automation.id, runId, expiresAtMs);
  const origin = req.nextUrl.origin;

  const links = formatsToShare.map((format) => ({
    format,
    url: `${origin}/api/automations/${encodeURIComponent(automation.id)}/reports/${encodeURIComponent(
      runId
    )}/export?format=${format}&shareToken=${encodeURIComponent(shareToken)}`,
  }));

  if (body.teamsWebhookUrl && body.teamsWebhookUrl.trim()) {
    const webhookUrl = body.teamsWebhookUrl.trim();
    if (!isAllowedTeamsWebhookUrl(webhookUrl)) {
      return NextResponse.json(
        {
          error:
            'Teams webhook URL must be an HTTPS Microsoft Teams / Power Automate webhook URL (*.webhook.office.com, *.logic.azure.com, or *.powerplatform.com).',
        },
        { status: 400 }
      );
    }

    const metricsLines = report.metrics.map((m) => `• **${m.label}:** ${m.value}`).join('\n\n');
    const linksLines = links
      .map((l) => `• [${l.format.toUpperCase()} Report](${l.url})`)
      .join('\n\n');
    const noteLine = body.note?.trim() ? `\n\n**Note:** ${body.note.trim()}` : '';

    const payload = {
      text: `**${report.automationName} Report**\n\nRun: ${report.runDateTimeIst} | ID: \`${report.runId}\`\n\n${metricsLines}${noteLine}\n\n**Download Selected Files:**\n\n${linksLines}`,
    };

    const webhookRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!webhookRes.ok) {
      const errText = await webhookRes.text().catch(() => '');
      return NextResponse.json(
        {
          error: `Teams webhook returned HTTP ${webhookRes.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`,
        },
        { status: 502 }
      );
    }
  }

  return NextResponse.json({
    ok: true,
    shareToken,
    expiresAt: new Date(expiresAtMs).toISOString(),
    links,
  });
}
