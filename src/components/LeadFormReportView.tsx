'use client';

import { Fragment, useMemo, useState } from 'react';
import {
  Search,
  FileSpreadsheet,
  FileCode2,
  FileText,
  ExternalLink,
  CalendarClock,
  Clock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  LeadFormResult,
  LeadFormSummary,
} from '../automations/lead-form-submission/types';
import type { SavedAutomationReport } from '../lib/automations/types';

type FilterOption = 'all' | 'passed' | 'failed' | 'skipped' | 'payload_failed';

function prettyJson(value: unknown): string {
  if (value === undefined || value === null) return 'N/A';
  if (typeof value === 'string') return value || 'N/A';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function LeadFormReportView({
  report,
}: {
  report: SavedAutomationReport<LeadFormResult, LeadFormSummary>;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterOption>('all');
  const [expandedSr, setExpandedSr] = useState<number | null>(null);

  const summary = report.summary;

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.results.filter((item) => {
      const matchesFilter =
        filter === 'all' ||
        (filter === 'passed' && item.pageStatus === 'passed') ||
        (filter === 'failed' && item.pageStatus === 'failed') ||
        (filter === 'skipped' && item.pageStatus === 'skipped') ||
        (filter === 'payload_failed' && item.payloadCheckStatus === 'failed');

      const matchesSearch =
        !q ||
        item.pageName.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        (item.entryPointType || '').toLowerCase().includes(q) ||
        (item.apiObjectId || '').toLowerCase().includes(q) ||
        (item.thankYouPageId || '').toLowerCase().includes(q) ||
        (item.error || '').toLowerCase().includes(q);

      return matchesFilter && matchesSearch;
    });
  }, [report.results, search, filter]);

  const exportBase = `/api/automations/${encodeURIComponent(
    report.automationId
  )}/reports/${encodeURIComponent(report.runId)}/export`;

  const passRate =
    summary.totalTargets > 0
      ? Math.round((summary.passedTargets / summary.totalTargets) * 100)
      : 0;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e8f3ed] px-3 py-1 text-xs font-semibold text-[#0f5132]">
                <CalendarClock className="h-3.5 w-3.5" />
                Run: {report.runDateTimeIst}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                <Clock className="h-3 w-3" />
                {(report.durationMs / 1000).toFixed(1)}s
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-[11px] text-slate-600">
                ID: {report.runId}
              </span>
            </div>
            <p className="text-xs text-[#5a6d63]">
              Saved strictly under{' '}
              <strong className="text-[#1a3427]">{report.automationId}</strong> • Triggered via{' '}
              <span className="capitalize">{report.triggeredBy}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`${exportBase}?format=xlsx`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f5132] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#0c4128]"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Excel (.xlsx)
            </a>
            <a
              href={`${exportBase}?format=html`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-[#f7fbf9] px-3 py-2 text-xs font-semibold text-[#183829] transition hover:bg-[#eaf3ee]"
            >
              <FileCode2 className="h-4 w-4" />
              HTML
            </a>
            <a
              href={`${exportBase}?format=csv`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] transition hover:bg-[#f2f6f4]"
            >
              <FileText className="h-4 w-4" />
              CSV
            </a>
            <a
              href={`${exportBase}?format=json`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] transition hover:bg-[#f2f6f4]"
            >
              JSON
            </a>
          </div>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[#5a6d63]">
            Total Forms
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#112219]">{summary.totalTargets}</div>
          <div className="text-xs text-[#5a6d63]">{passRate}% pass rate</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">Passed</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700">{summary.passedTargets}</div>
          <div className="text-xs text-[#5a6d63]">Lead verified</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-rose-700">Failed</div>
          <div className="mt-1.5 text-2xl font-bold text-rose-700">{summary.failedTargets}</div>
          <div className="text-xs text-[#5a6d63]">Needs attention</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-amber-700">Skipped</div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700">{summary.skippedTargets}</div>
          <div className="text-xs text-[#5a6d63]">Blocked/protected</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[#0f5132]">
            API Success
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#112219]">
            {summary.apiSuccessCount}/{summary.totalTargets}
          </div>
          <div className="text-xs text-[#5a6d63]">2xx enquiry response</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[#0f5132]">
            Payload Match
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#112219]">
            {summary.payloadPassedCount}/{summary.totalTargets}
          </div>
          <div className="text-xs text-[#5a6d63]">formData verified</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#dfe7e3] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b7f74]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search page name, URL, CTA type, lead ID, or error..."
            className="w-full rounded-xl border border-[#d4e0da] bg-[#f9fcfa] py-2 pl-9 pr-3 text-sm text-[#112219] outline-none focus:border-[#0f5132]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All'],
              ['passed', 'Passed'],
              ['failed', 'Failed'],
              ['skipped', 'Skipped'],
              ['payload_failed', 'Payload Issue'],
            ] as Array<[FilterOption, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                filter === id
                  ? 'bg-[#0f5132] text-white'
                  : 'border border-[#d8e3dd] bg-white text-[#243b2f] hover:bg-[#f0f6f3]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-hidden rounded-2xl border border-[#dfe7e3] bg-white shadow-xs md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#e5ede8] bg-[#f4f8f6] text-xs font-bold uppercase tracking-wider text-[#465b50]">
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Page &amp; URL</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">CTA</th>
                <th className="px-4 py-3">API / Payload</th>
                <th className="px-4 py-3">Lead IDs</th>
                <th className="px-4 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2ef]">
              {filteredResults.map((row) => {
                const expanded = expandedSr === row.srNo;
                return (
                  <Fragment key={`${row.srNo}-${row.id}`}>
                    <tr className="hover:bg-[#fafcfb]">
                      <td className="px-4 py-3 font-mono text-xs text-[#5a6d63]">{row.srNo}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#112219]">{row.pageName}</div>
                        <a
                          href={row.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-[#0f5132] hover:underline"
                        >
                          <span className="max-w-[300px] truncate">{row.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                        {row.error && (
                          <div className="mt-1 max-w-md text-xs font-medium text-rose-700">
                            {row.error}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${
                            row.pageStatus === 'passed'
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : row.pageStatus === 'failed'
                              ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                              : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                          }`}
                        >
                          {row.pageStatus}
                        </span>
                        <div className="mt-1 text-[11px] text-[#5a6d63]">
                          HTTP {row.pageHttpStatus ?? '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-[#243b2f]">
                        {row.entryPointType || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#314b3d]">
                        <div>
                          API: <strong>{row.apiStatus}</strong>
                          {row.apiHttpStatus ? ` (${row.apiHttpStatus})` : ''}
                        </div>
                        <div>
                          Payload: <strong>{row.payloadCheckStatus || 'not-fetched'}</strong>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#314b3d]">
                        <div>API ID: {row.apiObjectId || '—'}</div>
                        <div>Thank-you: {row.thankYouPageId || row.leadId || '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setExpandedSr(expanded ? null : row.srNo)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#d4e0da] px-2.5 py-1 text-xs font-semibold text-[#183829] hover:bg-[#eef4f1]"
                        >
                          {expanded ? 'Hide' : 'Inspect'}
                          {expanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="bg-[#f8fbf9]">
                        <td colSpan={7} className="px-4 py-4">
                          <div className="mb-3 grid gap-2 text-xs text-[#243b2f] sm:grid-cols-2">
                            <div>
                              <strong>Outcome:</strong> {row.postSubmitOutcome || 'N/A'}
                            </div>
                            <div>
                              <strong>ID Match:</strong> {row.idMatchSummary || row.thankYouIdMatchesApiId || 'N/A'}
                            </div>
                          </div>
                          <div className="grid gap-3 md:grid-cols-3">
                            <div>
                              <div className="mb-1 text-xs font-bold uppercase text-[#5a6d63]">
                                Submitted Details
                              </div>
                              <pre className="max-h-60 overflow-auto rounded-xl border border-[#dfe7e3] bg-white p-3 font-mono text-[11px] text-[#112219]">
                                {prettyJson(row.basicSubmittedDetails)}
                              </pre>
                            </div>
                            <div>
                              <div className="mb-1 text-xs font-bold uppercase text-[#5a6d63]">
                                Payload JSON
                              </div>
                              <pre className="max-h-60 overflow-auto rounded-xl border border-[#dfe7e3] bg-white p-3 font-mono text-[11px] text-[#112219]">
                                {prettyJson(row.payloadData)}
                              </pre>
                            </div>
                            <div>
                              <div className="mb-1 text-xs font-bold uppercase text-[#5a6d63]">
                                API Response
                              </div>
                              <pre className="max-h-60 overflow-auto rounded-xl border border-[#dfe7e3] bg-white p-3 font-mono text-[11px] text-[#112219]">
                                {prettyJson(row.apiResponseObjectValues)}
                              </pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="space-y-3 md:hidden">
        {filteredResults.map((row) => (
          <div
            key={`${row.srNo}-${row.id}`}
            className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <h4 className="text-sm font-bold text-[#112219]">{row.pageName}</h4>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                  row.pageStatus === 'passed'
                    ? 'bg-emerald-50 text-emerald-700'
                    : row.pageStatus === 'failed'
                    ? 'bg-rose-50 text-rose-700'
                    : 'bg-amber-50 text-amber-700'
                }`}
              >
                {row.pageStatus}
              </span>
            </div>
            <a
              href={row.url}
              target="_blank"
              rel="noreferrer"
              className="mt-1 block truncate text-xs text-[#0f5132] underline"
            >
              {row.url}
            </a>
            <div className="mt-2 grid grid-cols-2 gap-1 text-xs text-[#314b3d]">
              <div>CTA: {row.entryPointType || '—'}</div>
              <div>API: {row.apiStatus}</div>
              <div>Payload: {row.payloadCheckStatus || '—'}</div>
              <div>Lead ID: {row.apiObjectId || row.thankYouPageId || '—'}</div>
            </div>
            {row.error && (
              <div className="mt-2 rounded-xl bg-rose-50 p-2.5 text-xs font-medium text-rose-700">
                {row.error}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
