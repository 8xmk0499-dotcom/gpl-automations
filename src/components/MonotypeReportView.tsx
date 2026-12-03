'use client';

import { Fragment, useMemo, useState } from 'react';
import {
  Search,
  Download,
  FileSpreadsheet,
  FileCode2,
  FileText,
  ExternalLink,
  CalendarClock,
  Clock,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  MonotypePageResult,
  MonotypeSummary,
} from '../automations/monotype-page-analysis/types';
import { SavedAutomationReport } from '../lib/automations/types';

type FilterOption = 'all' | 'pass' | 'fail' | 'monotype_fail' | 'password_yes' | 'http_fail';
type SortKey = 'sr' | 'url' | 'http' | 'password' | 'monotype';

function isRowPassing(r: MonotypePageResult): boolean {
  return r.httpStatusCode === 200 && r.passwordProtection === 'NO' && r.monotype === 'Passed';
}

export function MonotypeReportView({
  report,
}: {
  report: SavedAutomationReport<MonotypePageResult, MonotypeSummary>;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterOption>('all');
  const [sortKey, setSortKey] = useState<SortKey>('sr');
  const [sortAsc, setSortAsc] = useState(true);
  const [expandedSr, setExpandedSr] = useState<number | null>(null);

  const summary = report.summary;

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase();

    const matched = report.results.filter((item) => {
      const passing = isRowPassing(item);
      const matchesFilter =
        filter === 'all' ||
        (filter === 'pass' && passing) ||
        (filter === 'fail' && !passing) ||
        (filter === 'monotype_fail' && item.monotype === 'Failed') ||
        (filter === 'password_yes' && item.passwordProtection === 'Yes') ||
        (filter === 'http_fail' && item.httpStatusCode !== 200);

      const matchesSearch =
        !q ||
        item.pageUrl.toLowerCase().includes(q) ||
        item.httpStatus.toLowerCase().includes(q) ||
        item.monotype.toLowerCase().includes(q) ||
        (item.monotypeDetails || '').toLowerCase().includes(q) ||
        (item.passwordDetails || '').toLowerCase().includes(q);

      return matchesFilter && matchesSearch;
    });

    matched.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'sr') {
        cmp = a.srNo - b.srNo;
      } else if (sortKey === 'url') {
        cmp = a.pageUrl.localeCompare(b.pageUrl);
      } else if (sortKey === 'http') {
        cmp = a.httpStatusCode - b.httpStatusCode;
      } else if (sortKey === 'password') {
        cmp = a.passwordProtection.localeCompare(b.passwordProtection);
      } else if (sortKey === 'monotype') {
        cmp = a.monotype.localeCompare(b.monotype);
      }
      return sortAsc ? cmp : -cmp;
    });

    return matched;
  }, [report.results, search, filter, sortKey, sortAsc]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  }

  const exportBase = `/api/automations/${encodeURIComponent(
    report.automationId
  )}/reports/${encodeURIComponent(report.runId)}/export`;

  const passRate =
    summary.totalPages > 0
      ? Math.round((summary.fullyPassingPages / summary.totalPages) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {/* Run Timestamp & Export Bar */}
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
              Saved strictly under <strong className="text-[#1a3427]">{report.automationId}</strong> •
              Triggered via <span className="capitalize">{report.triggeredBy}</span>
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
              <Download className="h-4 w-4" />
              JSON
            </a>
          </div>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            Pages Audited
          </div>
          <div className="mt-1 text-2xl font-bold text-[#112219]">{summary.totalPages}</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            Fully Passing
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">
            {summary.fullyPassingPages}{' '}
            <span className="text-xs font-semibold text-[#5a6d63]">({passRate}%)</span>
          </div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            HTTP 200 OK
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">{summary.httpOkPages}</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            Unprotected
          </div>
          <div className="mt-1 text-2xl font-bold text-[#112219]">{summary.unprotectedPages}</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            Monotype Passed
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">
            {summary.monotypePassedPages}
          </div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            Monotype Failed
          </div>
          <div className="mt-1 text-2xl font-bold text-rose-700">
            {summary.monotypeFailedPages}
          </div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b7e74]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search URL, HTTP status, or font findings..."
              className="w-full rounded-xl border border-[#d6e2dc] bg-[#f9fbfa] py-2 pl-9 pr-3 text-sm text-[#112219] outline-none transition focus:border-[#0f5132] focus:bg-white focus:ring-2 focus:ring-[#0f5132]/15"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'All'],
                ['pass', 'All Passed'],
                ['fail', 'Has Failures'],
                ['monotype_fail', 'Monotype Failed'],
                ['password_yes', 'Password Protected'],
                ['http_fail', 'HTTP Failed'],
              ] as Array<[FilterOption, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  filter === key
                    ? 'bg-[#0f5132] text-white'
                    : 'bg-[#f1f6f3] text-[#324a3d] hover:bg-[#e3eee8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#edf2ef] pt-3 text-xs text-[#5a6d63]">
          <span>
            Showing <strong>{filteredResults.length}</strong> of{' '}
            <strong>{report.results.length}</strong> URLs
          </span>
          <div className="flex items-center gap-2 md:hidden">
            <span>Sort:</span>
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="rounded-lg border border-[#d6e2dc] bg-white px-2 py-1 text-xs font-medium text-[#112219]"
            >
              <option value="sr">Sr. No.</option>
              <option value="monotype">Monotype</option>
              <option value="http">HTTP Status</option>
              <option value="password">Password</option>
              <option value="url">Page URL</option>
            </select>
            <button
              type="button"
              onClick={() => setSortAsc((p) => !p)}
              className="rounded-lg border border-[#d6e2dc] bg-white px-2 py-1 text-xs font-medium text-[#112219]"
            >
              {sortAsc ? 'Asc' : 'Desc'}
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Table View */}
      <div className="hidden overflow-hidden rounded-2xl border border-[#dfe7e3] bg-white shadow-xs md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#dfe7e3] bg-[#f4f8f6] text-xs font-bold uppercase tracking-wider text-[#3d5347]">
                <th className="px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('sr')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Sr. No. <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('url')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Page URL <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-4 py-3.5 text-center">
                  <button
                    type="button"
                    onClick={() => toggleSort('http')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    HTTP Status <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-4 py-3.5 text-center">
                  <button
                    type="button"
                    onClick={() => toggleSort('password')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Password Protected <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-4 py-3.5 text-center">
                  <button
                    type="button"
                    onClick={() => toggleSort('monotype')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Monotype <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-3 py-3.5 text-center">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2ef]">
              {filteredResults.map((item) => {
                const isExpanded = expandedSr === item.srNo;
                const httpPass = item.httpStatusCode === 200;
                const pwdOpen = item.passwordProtection === 'NO';
                const monoPass = item.monotype === 'Passed';

                return (
                  <Fragment key={item.srNo}>
                    <tr
                      onClick={() => setExpandedSr(isExpanded ? null : item.srNo)}
                      className="cursor-pointer transition hover:bg-[#f8fbf9]"
                    >
                      <td className="px-4 py-3 font-semibold text-[#112219]">{item.srNo}</td>
                      <td className="max-w-md px-4 py-3">
                        <a
                          href={item.pageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-start gap-1.5 break-all font-medium text-[#0f5132] hover:underline"
                        >
                          <span>{item.pageUrl}</span>
                          <ExternalLink className="mt-1 h-3.5 w-3.5 shrink-0 opacity-70" />
                        </a>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${
                            httpPass
                              ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                              : 'bg-rose-50 text-rose-800 ring-rose-200'
                          }`}
                        >
                          {item.httpStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${
                            pwdOpen
                              ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                              : 'bg-rose-50 text-rose-800 ring-rose-200'
                          }`}
                        >
                          {item.passwordProtection}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${
                            monoPass
                              ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                              : 'bg-rose-50 text-rose-800 ring-rose-200'
                          }`}
                        >
                          {item.monotype}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-center text-[#5a6d63]">
                        {isExpanded ? (
                          <ChevronUp className="mx-auto h-4 w-4" />
                        ) : (
                          <ChevronDown className="mx-auto h-4 w-4" />
                        )}
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-[#f8fbf9]">
                        <td colSpan={6} className="px-6 py-4">
                          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                            <div className="rounded-xl border border-[#dfe7e3] bg-white p-3.5 text-xs">
                              <div className="font-bold uppercase tracking-wider text-[#0f5132]">
                                HTTP &amp; Password Protection
                              </div>
                              <div className="mt-2 space-y-1 text-[#314b3d]">
                                <div>
                                  <strong>Cache-Busted URL:</strong>{' '}
                                  <span className="break-all font-mono text-[11px]">
                                    {item.bustedUrl}
                                  </span>
                                </div>
                                <div>
                                  <strong>Load Time:</strong> {item.loadTimeMs} ms
                                </div>
                                <div>
                                  <strong>Password Details:</strong>{' '}
                                  {item.passwordDetails || 'None'}
                                </div>
                              </div>
                            </div>
                            <div className="rounded-xl border border-[#dfe7e3] bg-white p-3.5 text-xs">
                              <div className="font-bold uppercase tracking-wider text-[#0f5132]">
                                Monotype Typography Findings
                              </div>
                              <div className="mt-2 space-y-1 text-[#314b3d]">
                                <div>
                                  <strong>Inspection:</strong> {item.monotypeDetails || 'N/A'}
                                </div>
                                {item.fontsDetected && item.fontsDetected.length > 0 && (
                                  <div>
                                    <strong>Fonts Detected:</strong>{' '}
                                    {item.fontsDetected.join(', ')}
                                  </div>
                                )}
                              </div>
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

      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {filteredResults.map((item) => {
          const isExpanded = expandedSr === item.srNo;
          const httpPass = item.httpStatusCode === 200;
          const pwdOpen = item.passwordProtection === 'NO';
          const monoPass = item.monotype === 'Passed';

          return (
            <div
              key={item.srNo}
              className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="rounded-full bg-[#eef4f1] px-2.5 py-0.5 text-xs font-bold text-[#0f5132]">
                  #{item.srNo}
                </span>
                <span className="text-[11px] font-medium text-[#5a6d63]">
                  {item.loadTimeMs} ms
                </span>
              </div>

              <a
                href={item.pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 block break-all text-sm font-semibold text-[#0f5132] hover:underline"
              >
                {item.pageUrl}
              </a>

              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="rounded-xl bg-[#f7faf8] p-2">
                  <div className="text-[#5a6d63]">HTTP</div>
                  <div
                    className={`mt-1 font-bold ${
                      httpPass ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {item.httpStatus}
                  </div>
                </div>
                <div className="rounded-xl bg-[#f7faf8] p-2">
                  <div className="text-[#5a6d63]">Password</div>
                  <div
                    className={`mt-1 font-bold ${
                      pwdOpen ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {item.passwordProtection}
                  </div>
                </div>
                <div className="rounded-xl bg-[#f7faf8] p-2">
                  <div className="text-[#5a6d63]">Monotype</div>
                  <div
                    className={`mt-1 font-bold ${
                      monoPass ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {item.monotype}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setExpandedSr(isExpanded ? null : item.srNo)}
                className="mt-3 flex w-full items-center justify-center gap-1 rounded-xl border border-[#dfe7e3] py-1.5 text-xs font-semibold text-[#314b3d]"
              >
                {isExpanded ? 'Hide Details' : 'Inspect Details'}
                {isExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {isExpanded && (
                <div className="mt-3 space-y-2 rounded-xl bg-[#f7faf8] p-3 text-xs text-[#314b3d]">
                  <div>
                    <strong>Password:</strong> {item.passwordDetails || 'N/A'}
                  </div>
                  <div>
                    <strong>Monotype:</strong> {item.monotypeDetails || 'N/A'}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
