'use client';

import { useMemo, useState } from 'react';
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
} from 'lucide-react';
import { SavedAutomationReport } from '../lib/automations/types';
import { ExpiryStatus, PageCheckResult, ReportSummary } from '../types';

function statusRank(status: ExpiryStatus): number {
  const rank: Record<ExpiryStatus, number> = {
    valid: 0,
    expiring_soon: 1,
    critical: 2,
    expired: 3,
    error: 4,
  };
  return rank[status];
}

function worstStatus(a: ExpiryStatus, b: ExpiryStatus): ExpiryStatus {
  return statusRank(a) >= statusRank(b) ? a : b;
}

function badgeClass(status: ExpiryStatus): string {
  switch (status) {
    case 'valid':
      return 'bg-emerald-50 text-emerald-800 ring-emerald-200';
    case 'expiring_soon':
      return 'bg-amber-50 text-amber-800 ring-amber-200';
    case 'critical':
    case 'expired':
      return 'bg-rose-50 text-rose-800 ring-rose-200';
    case 'error':
    default:
      return 'bg-slate-100 text-slate-700 ring-slate-200';
  }
}

function statusLabel(status: ExpiryStatus, daysRemaining: number | null): string {
  if (status === 'error' || daysRemaining === null) return 'Check Failed';
  if (status === 'expired') return `Expired (${Math.abs(daysRemaining)}d ago)`;
  if (status === 'critical') return `Critical (${daysRemaining}d left)`;
  if (status === 'expiring_soon') return `Expiring Soon (${daysRemaining}d left)`;
  return `Valid (${daysRemaining}d left)`;
}

type FilterOption = 'all' | 'valid' | 'expiring_soon' | 'critical_expired' | 'error';
type SortKey = 'sr' | 'url' | 'ssl' | 'domain';

export function SslDomainReportView({
  report,
}: {
  report: SavedAutomationReport<PageCheckResult, ReportSummary>;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterOption>('all');
  const [sortKey, setSortKey] = useState<SortKey>('sr');
  const [sortAsc, setSortAsc] = useState(true);

  const summary = report.summary;

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase();

    const matched = report.results.filter((item) => {
      const cat = worstStatus(item.ssl.status, item.domain.status);
      const matchesFilter =
        filter === 'all' ||
        (filter === 'valid' && cat === 'valid') ||
        (filter === 'expiring_soon' && cat === 'expiring_soon') ||
        (filter === 'critical_expired' && (cat === 'critical' || cat === 'expired')) ||
        (filter === 'error' && cat === 'error');

      const matchesSearch =
        !q ||
        item.pageLink.toLowerCase().includes(q) ||
        item.hostname.toLowerCase().includes(q) ||
        item.rootDomain.toLowerCase().includes(q) ||
        (item.ssl.issuer || '').toLowerCase().includes(q) ||
        (item.domain.registrar || '').toLowerCase().includes(q);

      return matchesFilter && matchesSearch;
    });

    matched.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'sr') {
        cmp = a.srNo - b.srNo;
      } else if (sortKey === 'url') {
        cmp = a.pageLink.localeCompare(b.pageLink);
      } else if (sortKey === 'ssl') {
        cmp = (a.ssl.daysRemaining ?? -999999) - (b.ssl.daysRemaining ?? -999999);
      } else if (sortKey === 'domain') {
        cmp = (a.domain.daysRemaining ?? -999999) - (b.domain.daysRemaining ?? -999999);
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
              Saved strictly under <strong className="text-[#1a3427]">{report.automationId}</strong> • Triggered via{' '}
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
            Total URLs
          </div>
          <div className="mt-1 text-2xl font-bold text-[#112219]">{summary.totalPages}</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            SSL Healthy
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">{summary.sslHealthy}</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            SSL Expiring
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-700">
            {summary.sslExpiringSoon + summary.sslCriticalOrExpired}
          </div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            Domain Healthy
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700">{summary.domainHealthy}</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            Domain Expiring
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-700">
            {summary.domainExpiringSoon + summary.domainCriticalOrExpired}
          </div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            Check Errors
          </div>
          <div className="mt-1 text-2xl font-bold text-rose-700">
            {summary.sslErrors + summary.domainErrors}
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
              placeholder="Search URL, hostname, issuer, or registrar..."
              className="w-full rounded-xl border border-[#d6e2dc] bg-[#f9fbfa] py-2 pl-9 pr-3 text-sm text-[#112219] outline-none transition focus:border-[#0f5132] focus:bg-white focus:ring-2 focus:ring-[#0f5132]/15"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'All'],
                ['valid', 'Healthy'],
                ['expiring_soon', 'Expiring Soon'],
                ['critical_expired', 'Critical / Expired'],
                ['error', 'Errors'],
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
            Showing <strong>{filteredResults.length}</strong> of <strong>{report.results.length}</strong> URLs
          </span>
          <div className="flex items-center gap-2 md:hidden">
            <span>Sort:</span>
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              className="rounded-lg border border-[#d6e2dc] bg-white px-2 py-1 text-xs font-medium text-[#112219]"
            >
              <option value="sr">Sr. No.</option>
              <option value="ssl">SSL Days Left</option>
              <option value="domain">Domain Days Left</option>
              <option value="url">Page Link</option>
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
                    Page Link <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('ssl')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    SSL Expiry <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
                <th className="px-4 py-3.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('domain')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Domain Expiry <ArrowUpDown className="h-3.5 w-3.5" />
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ebf1ee]">
              {filteredResults.map((item) => (
                <tr key={`${item.srNo}-${item.pageLink}`} className="hover:bg-[#f9fcfa]">
                  <td className="px-4 py-3.5 align-top">
                    <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-[#ebf3ee] px-2 text-xs font-bold text-[#0f5132]">
                      {item.srNo}
                    </span>
                  </td>
                  <td className="max-w-sm px-4 py-3.5 align-top">
                    <a
                      href={item.pageLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-start gap-1 font-medium text-[#0f5132] hover:underline break-all"
                    >
                      <span>{item.pageLink}</span>
                      <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" />
                    </a>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#5a6d63]">
                      <span>{item.hostname}</span>
                      {item.httpStatus !== null && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                          HTTP {item.httpStatus}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-semibold text-[#112219]">
                      {item.ssl.formattedDateTime}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${badgeClass(
                          item.ssl.status
                        )}`}
                      >
                        {statusLabel(item.ssl.status, item.ssl.daysRemaining)}
                      </span>
                    </div>
                    {item.ssl.issuer && (
                      <div className="mt-1 text-xs text-[#5a6d63]">
                        Issuer: {item.ssl.issuer}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 align-top">
                    <div className="font-semibold text-[#112219]">
                      {item.domain.formattedDateTime}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${badgeClass(
                          item.domain.status
                        )}`}
                      >
                        {statusLabel(item.domain.status, item.domain.daysRemaining)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#5a6d63]">
                      {item.domain.registrar || item.domain.registrableDomain}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredResults.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-10 text-center text-sm text-[#5a6d63]">
                    No URLs match your current search or filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Card View */}
      <div className="space-y-3 md:hidden">
        {filteredResults.map((item) => (
          <div
            key={`${item.srNo}-${item.pageLink}`}
            className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#ebf3ee] px-2 text-xs font-bold text-[#0f5132]">
                #{item.srNo}
              </span>
              {item.httpStatus !== null && (
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                  HTTP {item.httpStatus}
                </span>
              )}
            </div>

            <a
              href={item.pageLink}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-start gap-1 text-sm font-semibold text-[#0f5132] break-all"
            >
              <span>{item.pageLink}</span>
              <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" />
            </a>

            <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-[#eef3f0] pt-3">
              <div className="rounded-xl bg-[#f8fbf9] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
                    SSL Expiry
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${badgeClass(
                      item.ssl.status
                    )}`}
                  >
                    {statusLabel(item.ssl.status, item.ssl.daysRemaining)}
                  </span>
                </div>
                <div className="mt-1 text-xs font-semibold text-[#112219]">
                  {item.ssl.formattedDateTime}
                </div>
                {item.ssl.issuer && (
                  <div className="mt-0.5 text-[11px] text-[#5a6d63]">
                    Issuer: {item.ssl.issuer}
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-[#f8fbf9] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
                    Domain Expiry
                  </span>
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${badgeClass(
                      item.domain.status
                    )}`}
                  >
                    {statusLabel(item.domain.status, item.domain.daysRemaining)}
                  </span>
                </div>
                <div className="mt-1 text-xs font-semibold text-[#112219]">
                  {item.domain.formattedDateTime}
                </div>
                <div className="mt-0.5 text-[11px] text-[#5a6d63]">
                  {item.domain.registrar || item.domain.registrableDomain}
                </div>
              </div>
            </div>
          </div>
        ))}

        {filteredResults.length === 0 && (
          <div className="rounded-2xl border border-[#dfe7e3] bg-white p-8 text-center text-sm text-[#5a6d63]">
            No URLs match your current search or filter.
          </div>
        )}
      </div>
    </div>
  );
}
