'use client';

import { Cloud, HardDrive, AlertTriangle } from 'lucide-react';
import { StorageMode } from '../lib/automations/types';

export function StorageBadge({ storageMode }: { storageMode: StorageMode }) {
  if (storageMode === 'vercel-blob') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
        <Cloud className="h-3.5 w-3.5" />
        Vercel Blob Connected
      </span>
    );
  }

  if (storageMode === 'local-fs') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
        <HardDrive className="h-3.5 w-3.5" />
        Local Storage
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
      <AlertTriangle className="h-3.5 w-3.5" />
      Temporary Cloud Storage
    </span>
  );
}

export function StorageNoticeBanner({ storageMode }: { storageMode: StorageMode }) {
  if (storageMode !== 'ephemeral-tmp') return null;

  return (
    <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 text-sm text-amber-950">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div>
          <p className="font-semibold">Connect Vercel Blob for permanent report history</p>
          <p className="mt-0.5 text-xs leading-relaxed text-amber-900/90">
            Running on Vercel without <code className="rounded bg-amber-100 px-1 py-0.5 font-mono">BLOB_READ_WRITE_TOKEN</code>.
            Reports currently save to temporary instance storage and can still be downloaded immediately as Excel or HTML.
            To persist all reports permanently across runs, open your Vercel Project → <strong>Storage</strong> → <strong>Create Blob Store</strong> and redeploy.
          </p>
        </div>
      </div>
    </div>
  );
}
