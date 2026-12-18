import { NextRequest, NextResponse } from 'next/server';
import { auditLandingPageBatch } from '@/automations/landing-page-analysis/auditor';
import { normalizeAndDeduplicateUrls } from '@/automations/ssl-domain-expiry';
import { isRequestAuthenticated } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  if (!(await isRequestAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      urls?: string[];
      startSrNo?: number;
      submitForms?: boolean;
    };

    const urls = normalizeAndDeduplicateUrls(Array.isArray(body.urls) ? body.urls : []);
    if (urls.length === 0) {
      return NextResponse.json({ error: 'No valid URLs provided in batch.' }, { status: 400 });
    }

    const startSrNo = Number.isFinite(body.startSrNo) ? Math.max(1, Number(body.startSrNo)) : 1;
    const submitForms = body.submitForms !== false;

    const results = await auditLandingPageBatch(urls, startSrNo, {
      submitForms,
      timeoutMs: 28_000,
      includeBeaconClarityGclidIp: false,
    });

    return NextResponse.json({
      ok: true,
      results,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'PP Go Live batch audit failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
