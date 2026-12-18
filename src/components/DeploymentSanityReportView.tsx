'use client';

import { Fragment, useMemo, useState } from 'react';
import {
  Search,
  ExternalLink,
  CalendarClock,
  Clock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  DeploymentSanityResult,
  DeploymentSanitySummary,
} from '../automations/deployment-sanity-check/types';
import type { SavedAutomationReport } from '../lib/automations/types';
import { ReportExportAndShareBar } from './ReportExportAndShareBar';

type FilterOption =
  | 'all'
  | 'passed'
  | 'failed'
  | 'gtm'
  | 'forms'
  | 'clarity_failed'
  | 'beacon_failed';

function TrackingStatusBadge({ status }: { status?: 'Passed' | 'Failed' }) {
  if (!status) {
    return <span className="font-mono text-xs text-[#6b7f74]">—</span>;
  }
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold ${
        status === 'Passed'
          ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
          : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
      }`}
    >
      {status}
    </span>
  );
}

function splitTimestamp(testedAt?: string): { date: string; time: string } {
  if (!testedAt) return { date: '—', time: '' };
  const commaIdx = testedAt.indexOf(',');
  if (commaIdx === -1) return { date: testedAt, time: '' };
  return {
    date: testedAt.slice(0, commaIdx).trim(),
    time: testedAt.slice(commaIdx + 1).trim(),
  };
}

function formatResultDetails(details: string, showPayloadAndApi: boolean): string {
  if (showPayloadAndApi || !details) return details;
  return details
    .split(/\r?\n/)
    .filter((line) => !/^(API status|API response object|Payload check):/i.test(line.trim()))
    .join('\n');
}

export function DeploymentSanityReportView({
  report,
  showTrackingChecks = report.automationId !== 'deployment-sanity-check-pp-pages',
  showPayloadAndApi = report.automationId !== 'deployment-sanity-check-pp-pages',
}: {
  report: SavedAutomationReport<DeploymentSanityResult, DeploymentSanitySummary>;
  showTrackingChecks?: boolean;
  showPayloadAndApi?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterOption>('all');
  const [expandedSr, setExpandedSr] = useState<number | null>(null);

  const summary = report.summary;

  const clarityTotal =
    summary.clarityTotal ??
    report.results.filter((item) => item.clarityStatus !== undefined).length;
  const clarityPassed =
    summary.clarityPassed ??
    report.results.filter((item) => item.clarityStatus === 'Passed').length;
  const beaconTotal =
    summary.beaconTotal ??
    report.results.filter((item) => item.beaconStatus !== undefined).length;
  const beaconPassed =
    summary.beaconPassed ??
    report.results.filter((item) => item.beaconStatus === 'Passed').length;

  const filteredResults = useMemo(() => {
    const q = search.trim().toLowerCase();
    return report.results.filter((item) => {
      const matchesFilter =
        filter === 'all' ||
        (filter === 'passed' && item.status === 'passed') ||
        (filter === 'failed' && item.status === 'failed') ||
        (filter === 'gtm' && item.suite === 'GTM') ||
        (filter === 'forms' && item.suite === 'Forms') ||
        (filter === 'clarity_failed' && item.clarityStatus === 'Failed') ||
        (filter === 'beacon_failed' && item.beaconStatus === 'Failed');

      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.suite.toLowerCase().includes(q) ||
        item.details.toLowerCase().includes(q) ||
        (item.clarityStatus || '').toLowerCase().includes(q) ||
        (item.clarityDetails || '').toLowerCase().includes(q) ||
        (item.beaconStatus || '').toLowerCase().includes(q) ||
        (item.beaconDetails || '').toLowerCase().includes(q) ||
        (item.testedAt || '').toLowerCase().includes(q) ||
        (item.error || '').toLowerCase().includes(q);

      return matchesFilter && matchesSearch;
    });
  }, [report.results, search, filter]);

  const passRate =
    summary.totalChecks > 0
      ? Math.round((summary.passedChecks / summary.totalChecks) * 100)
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

          <ReportExportAndShareBar report={report} />
        </div>
      </div>

      {/* KPI Metrics */}
      <div
        className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${
          showTrackingChecks ? 'lg:grid-cols-4 xl:grid-cols-7' : 'lg:grid-cols-5'
        }`}
      >
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[#5a6d63]">
            Total Checks
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#112219]">{summary.totalChecks}</div>
          <div className="text-xs text-[#5a6d63]">{passRate}% pass rate</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">Passed</div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700">{summary.passedChecks}</div>
          <div className="text-xs text-[#5a6d63]">Healthy checks</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-rose-700">Failed</div>
          <div className="mt-1.5 text-2xl font-bold text-rose-700">{summary.failedChecks}</div>
          <div className="text-xs text-[#5a6d63]">Needs attention</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[#0f5132]">GTM Tags</div>
          <div className="mt-1.5 text-2xl font-bold text-[#112219]">
            {summary.gtmPassed}/{summary.gtmTotal}
          </div>
          <div className="text-xs text-[#5a6d63]">Homepage container</div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[#0f5132]">
            Selected Forms
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#112219]">
            {summary.formsPassed}/{summary.formsTotal}
          </div>
          <div className="text-xs text-[#5a6d63]">Lead submissions</div>
        </div>
        {showTrackingChecks && (
          <>
            <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#0f5132]">
                Microsoft Clarity
              </div>
              <div className="mt-1.5 text-2xl font-bold text-[#112219]">
                {clarityTotal > 0 ? `${clarityPassed}/${clarityTotal}` : '—'}
              </div>
              <div className="text-xs text-[#5a6d63]">ID: ulvpk6eqzz</div>
            </div>
            <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#0f5132]">
                Salesforce Beacon
              </div>
              <div className="mt-1.5 text-2xl font-bold text-[#112219]">
                {beaconTotal > 0 ? `${beaconPassed}/${beaconTotal}` : '—'}
              </div>
              <div className="text-xs text-[#5a6d63]">c360a.min.js</div>
            </div>
          </>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#dfe7e3] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b7f74]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              showTrackingChecks
                ? 'Search check name, URL, GTM ID, Clarity, Beacon, timestamp, or error...'
                : 'Search check name, URL, sub id, timestamp, or error...'
            }
            className="w-full rounded-xl border border-[#d4e0da] bg-[#f9fcfa] py-2 pl-9 pr-3 text-sm text-[#112219] outline-none focus:border-[#0f5132]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All'],
              ['passed', 'Passed'],
              ['failed', 'Failed'],
              ['gtm', 'GTM'],
              ['forms', 'Forms'],
              ...(showTrackingChecks
                ? ([
                    ['clarity_failed', 'Clarity Failed'],
                    ['beacon_failed', 'Beacon Failed'],
                  ] as Array<[FilterOption, string]>)
                : []),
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
                <th className="px-3 py-3">#</th>
                <th className="px-3 py-3">Suite</th>
                <th className="min-w-[230px] max-w-[260px] px-3 py-3">Check Name</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">HTTP</th>
                {showTrackingChecks && (
                  <>
                    <th className="px-3 py-3 whitespace-nowrap">Clarity</th>
                    <th className="px-3 py-3 whitespace-nowrap">Beacon</th>
                  </>
                )}
                <th className="w-[120px] px-3 py-3 whitespace-nowrap">Timestamp</th>
                <th className="min-w-[220px] px-3 py-3">Summary</th>
                <th className="px-3 py-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2ef]">
              {filteredResults.map((row) => {
                const expanded = expandedSr === row.srNo;
                const { date: testedDate, time: testedTime } = splitTimestamp(row.testedAt);
                return (
                  <Fragment key={`${row.srNo}-${row.id}`}>
                    <tr className="align-top hover:bg-[#fafcfb]">
                      <td className="px-3 py-3 font-mono text-xs text-[#5a6d63]">{row.srNo}</td>
                      <td className="px-3 py-3">
                        <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                          {row.suite}
                        </span>
                      </td>
                      <td className="min-w-[230px] max-w-[260px] px-3 py-3">
                        <div className="font-semibold text-[#112219]">{row.name}</div>
                        <a
                          href={row.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-0.5 inline-flex items-start gap-1 break-all text-xs leading-snug text-[#0f5132] hover:underline"
                        >
                          <span>{row.url}</span>
                          <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
                        </a>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${
                            row.status === 'passed'
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : row.status === 'failed'
                              ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
                              : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-[#243b2f]">
                        {row.httpStatus ?? '—'}
                      </td>
                      {showTrackingChecks && (
                        <>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <TrackingStatusBadge status={row.clarityStatus} />
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <TrackingStatusBadge status={row.beaconStatus} />
                          </td>
                        </>
                      )}
                      <td className="w-[120px] px-3 py-3 font-mono text-[11px] leading-snug text-[#465b50]">
                        <div className="whitespace-nowrap font-semibold text-[#243b2f]">
                          {testedDate}
                        </div>
                        {testedTime && (
                          <div className="mt-0.5 whitespace-nowrap text-[#5a6d63]">
                            {testedTime}
                          </div>
                        )}
                      </td>
                      <td className="min-w-[220px] px-3 py-3 text-xs leading-relaxed text-[#314b3d]">
                        <div className="whitespace-pre-line">
                          {formatResultDetails(row.details, showPayloadAndApi)}
                        </div>
                        {row.error && (
                          <div className="mt-1 font-medium text-rose-700">{row.error}</div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right">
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
                        <td colSpan={showTrackingChecks ? 10 : 8} className="px-4 py-4">
                          <div className="grid gap-3 md:grid-cols-2">
                            {showTrackingChecks && (
                              <>
                                <div className="rounded-xl border border-[#dfe7e3] bg-white p-3">
                                  <div className="mb-1 text-xs font-bold uppercase text-[#5a6d63]">
                                    Case a1 — Microsoft Clarity (ulvpk6eqzz)
                                  </div>
                                  <div className="mb-1.5">
                                    <TrackingStatusBadge status={row.clarityStatus} />
                                  </div>
                                  <p className="text-xs text-[#243b2f]">
                                    {row.clarityDetails || 'Not recorded in this report.'}
                                  </p>
                                </div>
                                <div className="rounded-xl border border-[#dfe7e3] bg-white p-3">
                                  <div className="mb-1 text-xs font-bold uppercase text-[#5a6d63]">
                                    Case a2 — Salesforce Beacon (c360a.min.js)
                                  </div>
                                  <div className="mb-1.5">
                                    <TrackingStatusBadge status={row.beaconStatus} />
                                  </div>
                                  <p className="text-xs text-[#243b2f]">
                                    {row.beaconDetails || 'Not recorded in this report.'}
                                  </p>
                                </div>
                              </>
                            )}
                            {(row.thankYouUrl || !showPayloadAndApi) && (
                              <div className="rounded-xl border border-[#dfe7e3] bg-white p-3 md:col-span-2">
                                <div className="mb-1 text-xs font-bold uppercase text-[#5a6d63]">
                                  Thank-You Page URL &amp; sub id
                                </div>
                                <div className="text-xs font-semibold text-[#112219]">
                                  sub id = {row.subId || row.thankYouId || 'not found'}
                                </div>
                                {row.thankYouUrl && (
                                  <a
                                    href={row.thankYouUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="mt-0.5 block break-all text-xs text-[#0f5132] underline"
                                  >
                                    {row.thankYouUrl}
                                  </a>
                                )}
                              </div>
                            )}
                            {showPayloadAndApi && (
                              <>
                                <div>
                                  <div className="mb-1 text-xs font-bold uppercase text-[#5a6d63]">
                                    Payload / Form Data
                                  </div>
                                  <pre className="max-h-60 overflow-auto rounded-xl border border-[#dfe7e3] bg-white p-3 font-mono text-[11px] text-[#112219]">
                                    {row.payloadData || 'N/A'}
                                  </pre>
                                </div>
                                <div>
                                  <div className="mb-1 text-xs font-bold uppercase text-[#5a6d63]">
                                    API Response
                                  </div>
                                  <pre className="max-h-60 overflow-auto rounded-xl border border-[#dfe7e3] bg-white p-3 font-mono text-[11px] text-[#112219]">
                                    {row.apiResponseData || 'N/A'}
                                  </pre>
                                </div>
                              </>
                            )}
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
              <div>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                  {row.suite}
                </span>
                <h4 className="mt-1 text-sm font-bold text-[#112219]">{row.name}</h4>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                  row.status === 'passed'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                {row.status}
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
            {showTrackingChecks && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#465b50]">
                <span className="inline-flex items-center gap-1">
                  <strong>Clarity:</strong> <TrackingStatusBadge status={row.clarityStatus} />
                </span>
                <span className="inline-flex items-center gap-1">
                  <strong>Beacon:</strong> <TrackingStatusBadge status={row.beaconStatus} />
                </span>
              </div>
            )}
            <div className="mt-1.5 font-mono text-[11px] text-[#5a6d63]">
              Timestamp: {row.testedAt || '—'}
            </div>
            <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-[#f7faf8] p-2.5 font-sans text-xs text-[#243b2f]">
              {formatResultDetails(row.details, showPayloadAndApi)}
            </pre>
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
