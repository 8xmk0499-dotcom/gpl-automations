'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  FileArchive,
  CalendarClock,
  FileSpreadsheet,
  FileCode2,
  ExternalLink,
  Trash2,
  Lock,
} from 'lucide-react';
import {
  AutomationPublicInfo,
  SavedReportMeta,
  StorageMode,
} from '../lib/automations/types';
import { AutomationIcon } from './AutomationIcon';
import { StorageNoticeBanner } from './StorageBanner';

interface ReportsArchiveClientProps {
  automations: AutomationPublicInfo[];
  reportsByAutomation: Record<string, SavedReportMeta[]>;
  storageMode: StorageMode;
}

export function ReportsArchiveClient({
  automations,
  reportsByAutomation: initialMap,
  storageMode,
}: ReportsArchiveClientProps) {
  const [selectedAutoId, setSelectedAutoId] = useState<string>(automations[0]?.id || '');
  const [reportsMap, setReportsMap] = useState<Record<string, SavedReportMeta[]>>(initialMap);

  const selectedAutomation = automations.find((a) => a.id === selectedAutoId);
  const currentReports = reportsMap[selectedAutoId] || [];

  async function handleDelete(automationId: string, runId: string) {
    if (!window.confirm('Delete this saved report permanently?')) return;
    const res = await fetch(
      `/api/automations/${encodeURIComponent(automationId)}/reports/${encodeURIComponent(runId)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      setReportsMap((prev) => ({
        ...prev,
        [automationId]: (prev[automationId] || []).filter((r) => r.runId !== runId),
      }));
    }
  }

  return (
    <div className="space-y-5">
      <StorageNoticeBanner storageMode={storageMode} />

      <div className="rounded-2xl border border-[#dfe7e3] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0f5132]">
              <FileArchive className="h-4 w-4" />
              Isolated Report Vaults
            </div>
            <h1 className="mt-1 text-xl font-bold text-[#112219] sm:text-2xl">
              Saved Automation Reports
            </h1>
            <p className="mt-1 text-sm text-[#5a6d63]">
              Select an automation below to view its dedicated report history. Reports from
              different automations are strictly separated and never mixed.
            </p>
          </div>
        </div>

        {/* Automation Selector Tabs (strictly separated per automation) */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-[#ebf1ee] pt-4">
          {automations.map((auto) => {
            const count = (reportsMap[auto.id] || []).length;
            const active = selectedAutoId === auto.id;
            return (
              <button
                key={auto.id}
                type="button"
                onClick={() => setSelectedAutoId(auto.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? 'bg-[#0f5132] text-white shadow-xs'
                    : 'border border-[#d6e2dc] bg-[#f8fbf9] text-[#243b2f] hover:bg-[#ebf3ee]'
                }`}
              >
                <AutomationIcon icon={auto.icon} className="h-4 w-4" />
                <span>{auto.name}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-[#e3eee8] text-[#0f5132]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Automation Reports */}
      {selectedAutomation && (
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs sm:p-6">
          <div className="mb-4 flex flex-col gap-2 border-b border-[#ebf1ee] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0f5132]">
                <Lock className="h-3.5 w-3.5" />
                Namespace: reports/{selectedAutomation.id}/
              </div>
              <h2 className="mt-1 text-lg font-bold text-[#112219]">
                {selectedAutomation.name} ({currentReports.length})
              </h2>
            </div>

            <Link
              href={`/automations/${selectedAutomation.id}`}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0f5132] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c4128]"
            >
              Open Workspace
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>

          {currentReports.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#5a6d63]">
              No saved reports for <strong>{selectedAutomation.name}</strong> yet. Open its
              workspace to run it now.
            </div>
          ) : (
            <div className="space-y-3">
              {currentReports.map((item) => {
                const exportBase = `/api/automations/${encodeURIComponent(
                  selectedAutomation.id
                )}/reports/${encodeURIComponent(item.runId)}/export`;

                return (
                  <div
                    key={item.runId}
                    className="rounded-2xl border border-[#e3ebe7] bg-[#fcfefd] p-4 transition hover:border-[#bfd2c8]"
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#112219]">
                            <CalendarClock className="h-4 w-4 text-[#0f5132]" />
                            {item.runDateTimeIst}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] text-slate-700">
                            {item.runId}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {item.metrics.map((m) => (
                            <span
                              key={m.label}
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                m.tone === 'success'
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : m.tone === 'warning'
                                  ? 'bg-amber-50 text-amber-800'
                                  : m.tone === 'danger'
                                  ? 'bg-rose-50 text-rose-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {m.label}: {m.value}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/automations/${encodeURIComponent(
                            selectedAutomation.id
                          )}?runId=${encodeURIComponent(item.runId)}`}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f5132] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c4128]"
                        >
                          View Report
                        </Link>
                        <a
                          href={`${exportBase}?format=xlsx`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] hover:bg-[#f2f6f4]"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5 text-[#0f5132]" />
                          Excel
                        </a>
                        <a
                          href={`${exportBase}?format=html`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] hover:bg-[#f2f6f4]"
                        >
                          <FileCode2 className="h-3.5 w-3.5 text-[#0f5132]" />
                          HTML
                        </a>
                        <button
                          type="button"
                          onClick={() => handleDelete(selectedAutomation.id, item.runId)}
                          className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50/70 p-2 text-rose-700 hover:bg-rose-100"
                          aria-label="Delete report"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
