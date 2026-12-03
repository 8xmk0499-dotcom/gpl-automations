import { NextRequest, NextResponse } from 'next/server';
import { checkMonotypeBatch } from '@/automations/monotype-page-analysis/checks';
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
    };

    const urls = normalizeAndDeduplicateUrls(Array.isArray(body.urls) ? body.urls : []);
    if (urls.length === 0) {
      return NextResponse.json({ error: 'No valid URLs provided in batch.' }, { status: 400 });
    }

    const startSrNo = Number.isFinite(body.startSrNo) ? Math.max(1, Number(body.startSrNo)) : 1;
    const results = await checkMonotypeBatch(urls, startSrNo, {
      concurrency: 3,
      timeoutMs: 22_000,
    });

    return NextResponse.json({
      ok: true,
      results,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Monotype batch check failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
