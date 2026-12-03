import { NextResponse } from 'next/server';
import { getStorageMode } from '../../../lib/storage/report-store';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    ok: true,
    platform: 'GPL Automations',
    storageMode: getStorageMode(),
    timestamp: new Date().toISOString(),
  });
}
