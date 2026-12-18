'use client';

import { Fragment, useMemo, useState } from 'react';
import {
  Search,
  ExternalLink,
  CalendarClock,
  Clock,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  LandingPageAnalysisSummary,
  LandingPageAuditResult,
} from '../automations/landing-page-analysis/types';
import { SavedAutomationReport } from '../lib/automations/types';
import { ReportExportAndShareBar } from './ReportExportAndShareBar';

type FilterOption =
  | 'all'
  | 'pass'
  | 'fail'
  | 'tracking_fail'
  | 'form_fail'
  | 'monotype_fail'
  | 'speed_fail';

type SortKey = 'sr' | 'url' | 'http' | 'gtm' | 'monotype' | 'form' | 'desktop' | 'mobile';

function isRowPassing(
  r: LandingPageAuditResult,
  showBeaconClarityGclidIp: boolean
): boolean {
  return (
    r.httpStatusCode === 200 &&
    r.passwordProtection === 'NO' &&
    r.gtmTag === 'Passed' &&
    (!showBeaconClarityGclidIp ||
      (r.beaconCode === 'Passed' && r.clarityCode === 'Passed')) &&
    r.monotype === 'Passed'
  );
}

function StatusPill({
  value,
  tone,
}: {
  value: string;
  tone: 'pass' | 'fail' | 'warn';
}) {
  const cls =
    tone === 'pass'
      ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
      : tone === 'warn'
      ? 'bg-amber-50 text-amber-800 ring-amber-200'
      : 'bg-rose-50 text-rose-800 ring-rose-200';
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${cls}`}>
      {value}
    </span>
  );
}

function badgeToneForText(val: string): 'pass' | 'fail' | 'warn' {
  if (!val) return 'fail';
  const lower = val.toLowerCase();
  if (val === 'Yes' || lower.includes('not found') || lower.includes('failed') || lower.includes('no api response') || lower.startsWith('error:')) {
    return 'fail';
  }
  if (val.startsWith('Skipped')) return 'warn';
  if (val === 'NO' || val === 'Passed' || val.startsWith('Passed') || val.includes('200')) {
    return 'pass';
  }
  return 'fail';
}

function subIdTone(subId?: string): 'pass' | 'fail' | 'warn' {
  const val = (subId || '').trim();
  if (!val || val.toLowerCase().includes('not found') || val.toLowerCase().includes('failed')) {
    return 'fail';
  }
  if (val.startsWith('Skipped')) return 'warn';
  return 'pass';
}

export function LandingPageReportView({
  report,
  showBeaconClarityGclidIp = report.automationId !== 'pp-go-live-check',
}: {
  report: SavedAutomationReport<LandingPageAuditResult, LandingPageAnalysisSummary>;
  showBeaconClarityGclidIp?: boolean;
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
      const passing = isRowPassing(item, showBeaconClarityGclidIp);
      const trackingFail =
        item.gtmTag === 'Failed' ||
        (showBeaconClarityGclidIp &&
          (item.beaconCode === 'Failed' || item.clarityCode === 'Failed'));
      const formFail =
        item.formSubmission !== 'Passed' && !item.formSubmission.startsWith('Skipped');
      const speedFail = item.desktopPageSpeed < 80 || item.mobilePageSpeed < 70;

      const matchesFilter =
        filter === 'all' ||
        (filter === 'pass' && passing) ||
        (filter === 'fail' && !passing) ||
        (filter === 'tracking_fail' && trackingFail) ||
        (filter === 'form_fail' && formFail) ||
        (filter === 'monotype_fail' && item.monotype === 'Failed') ||
        (filter === 'speed_fail' && speedFail);

      const matchesSearch =
        !q ||
        item.pageUrl.toLowerCase().includes(q) ||
        item.seoMetaTitle.toLowerCase().includes(q) ||
        item.otherGtmTags.toLowerCase().includes(q) ||
        item.formSubmission.toLowerCase().includes(q) ||
        (item.subId || '').toLowerCase().includes(q) ||
        item.httpStatus.toLowerCase().includes(q);

      return matchesFilter && matchesSearch;
    });

    matched.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'sr') cmp = a.srNo - b.srNo;
      else if (sortKey === 'url') cmp = a.pageUrl.localeCompare(b.pageUrl);
      else if (sortKey === 'http') cmp = a.httpStatusCode - b.httpStatusCode;
      else if (sortKey === 'gtm') cmp = a.gtmTag.localeCompare(b.gtmTag);
      else if (sortKey === 'monotype') cmp = a.monotype.localeCompare(b.monotype);
      else if (sortKey === 'form') cmp = a.formSubmission.localeCompare(b.formSubmission);
      else if (sortKey === 'desktop') cmp = a.desktopPageSpeed - b.desktopPageSpeed;
      else if (sortKey === 'mobile') cmp = a.mobilePageSpeed - b.mobilePageSpeed;
      return sortAsc ? cmp : -cmp;
    });

    return matched;
  }, [report.results, search, filter, sortKey, sortAsc, showBeaconClarityGclidIp]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  }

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

          <ReportExportAndShareBar report={report} />
        </div>
      </div>

      {/* KPI Summary Cards */}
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
            {showBeaconClarityGclidIp ? 'GTM / Beacon / Clarity' : 'GTM-M7T2KZD Passed'}
          </div>
          <div className="mt-1 text-lg font-bold text-[#112219]">
            {showBeaconClarityGclidIp
              ? `${summary.gtmPassedPages} / ${summary.beaconPassedPages ?? 0} / ${summary.clarityPassedPages ?? 0}`
              : summary.gtmPassedPages}
          </div>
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
            Forms Passed
          </div>
          <div className="mt-1 text-2xl font-bold text-[#0f5132]">
            {summary.formPassedPages}
          </div>
        </div>
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-3.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
            Avg Speed (D / M)
          </div>
          <div className="mt-1 text-2xl font-bold text-[#112219]">
            {summary.avgDesktopSpeed} / {summary.avgMobileSpeed}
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
              placeholder="Search URL, SEO title, GTM tag, or form status..."
              className="w-full rounded-xl border border-[#d6e2dc] bg-[#f9fbfa] py-2 pl-9 pr-3 text-sm text-[#112219] outline-none transition focus:border-[#0f5132] focus:bg-white focus:ring-2 focus:ring-[#0f5132]/15"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', 'All'],
                ['pass', 'All Passed'],
                ['fail', 'Has Failures'],
                ['tracking_fail', showBeaconClarityGclidIp ? 'Tracking Issues' : 'GTM Failed'],
                ['form_fail', 'Form Issues'],
                ['monotype_fail', 'Monotype Failed'],
                ['speed_fail', 'Low Speed'],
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
            <strong>{report.results.length}</strong> URLs (Click any row to inspect full SEO,{' '}
            {showBeaconClarityGclidIp
              ? 'Payload, API Response & Telemetry'
              : 'Payload, Sub ID & Telemetry'}{' '}
            details)
          </span>
        </div>
      </div>

      {/* Desktop Table View (All 20 Columns) */}
      <div className="hidden overflow-hidden rounded-2xl border border-[#dfe7e3] bg-white shadow-xs md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#dfe7e3] bg-[#f4f8f6] text-[11px] font-bold uppercase tracking-wider text-[#3d5347]">
                <th className="px-3 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('sr')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Sr <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('url')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Page URL <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-center whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('http')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    HTTP <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Pwd</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('gtm')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    GTM <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                {showBeaconClarityGclidIp && (
                  <>
                    <th className="px-3 py-3 text-center whitespace-nowrap">Beacon</th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">Clarity</th>
                  </>
                )}
                <th className="px-3 py-3 text-center whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('monotype')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Monotype <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                {showBeaconClarityGclidIp && (
                  <>
                    <th className="px-3 py-3 text-center whitespace-nowrap">GCLID</th>
                    <th className="px-3 py-3 text-center whitespace-nowrap">IP</th>
                  </>
                )}
                <th className="px-3 py-3 text-center whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('form')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Form <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                {!showBeaconClarityGclidIp && (
                  <th className="px-3 py-3 text-center whitespace-nowrap">Sub ID</th>
                )}
                <th className="px-3 py-3 text-center whitespace-nowrap">Index Follow</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('desktop')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Desktop <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-center whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('mobile')}
                    className="inline-flex items-center gap-1 hover:text-[#0f5132]"
                  >
                    Mobile <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2ef]">
              {filteredResults.map((item) => {
                const isExpanded = expandedSr === item.srNo;
                return (
                  <Fragment key={item.srNo}>
                    <tr
                      onClick={() => setExpandedSr(isExpanded ? null : item.srNo)}
                      className="cursor-pointer transition hover:bg-[#f8fbf9]"
                    >
                      <td className="px-3 py-3 font-semibold text-[#112219]">{item.srNo}</td>
                      <td className="max-w-xs px-3 py-3">
                        <a
                          href={item.pageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-start gap-1 break-all font-medium text-[#0f5132] hover:underline"
                        >
                          <span>{item.pageUrl}</span>
                          <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 opacity-70" />
                        </a>
                      </td>
                      <td className="px-3 py-3 text-center">
                        <StatusPill
                          value={item.httpStatus}
                          tone={item.httpStatusCode === 200 ? 'pass' : 'fail'}
                        />
                      </td>
                      <td className="px-3 py-3 text-center">
                        <StatusPill
                          value={item.passwordProtection}
                          tone={item.passwordProtection === 'NO' ? 'pass' : 'fail'}
                        />
                      </td>
                      <td className="px-3 py-3 text-center">
                        <StatusPill
                          value={item.gtmTag}
                          tone={item.gtmTag === 'Passed' ? 'pass' : 'fail'}
                        />
                      </td>
                      {showBeaconClarityGclidIp && (
                        <>
                          <td className="px-3 py-3 text-center">
                            <StatusPill
                              value={item.beaconCode || 'Failed'}
                              tone={item.beaconCode === 'Passed' ? 'pass' : 'fail'}
                            />
                          </td>
                          <td className="px-3 py-3 text-center">
                            <StatusPill
                              value={item.clarityCode || 'Failed'}
                              tone={item.clarityCode === 'Passed' ? 'pass' : 'fail'}
                            />
                          </td>
                        </>
                      )}
                      <td className="px-3 py-3 text-center">
                        <StatusPill
                          value={item.monotype}
                          tone={item.monotype === 'Passed' ? 'pass' : 'fail'}
                        />
                      </td>
                      {showBeaconClarityGclidIp && (
                        <>
                          <td className="px-3 py-3 text-center">
                            <StatusPill
                              value={item.gclid || 'Failed'}
                              tone={item.gclid === 'Passed' ? 'pass' : 'fail'}
                            />
                          </td>
                          <td className="px-3 py-3 text-center">
                            <StatusPill
                              value={item.ipAddress || 'Failed'}
                              tone={item.ipAddress === 'Passed' ? 'pass' : 'fail'}
                            />
                          </td>
                        </>
                      )}
                      <td className="px-3 py-3 text-center">
                        <StatusPill
                          value={item.formSubmission}
                          tone={badgeToneForText(item.formSubmission)}
                        />
                      </td>
                      {!showBeaconClarityGclidIp && (
                        <td className="px-3 py-3 text-center">
                          <StatusPill
                            value={item.subId || 'Not Found'}
                            tone={subIdTone(item.subId)}
                          />
                        </td>
                      )}
                      <td className="px-3 py-3 text-center">
                        <StatusPill
                          value={item.indexFollow}
                          tone={badgeToneForText(item.indexFollow)}
                        />
                      </td>
                      <td className="px-3 py-3 text-center">
                        <StatusPill
                          value={String(item.desktopPageSpeed)}
                          tone={item.desktopPageSpeed >= 80 ? 'pass' : 'fail'}
                        />
                      </td>
                      <td className="px-3 py-3 text-center">
                        <StatusPill
                          value={String(item.mobilePageSpeed)}
                          tone={item.mobilePageSpeed >= 70 ? 'pass' : 'fail'}
                        />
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
                        <td colSpan={showBeaconClarityGclidIp ? 15 : 12} className="px-5 py-4">
                          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                            {/* SEO & SERP Card */}
                            <div className="rounded-xl border border-[#dfe7e3] bg-white p-3.5 text-xs">
                              <div className="font-bold uppercase tracking-wider text-[#0f5132]">
                                SEO Meta &amp; SERP Preview
                              </div>
                              <div className="mt-2 space-y-1.5 text-[#314b3d]">
                                <div>
                                  <strong>Meta Title:</strong>{' '}
                                  <span
                                    className={
                                      item.seoMetaTitle === 'Not Found'
                                        ? 'font-bold text-rose-700'
                                        : ''
                                    }
                                  >
                                    {item.seoMetaTitle}
                                  </span>
                                </div>
                                <div>
                                  <strong>Meta Description:</strong>{' '}
                                  <span
                                    className={
                                      item.metaDescription === 'Not Found'
                                        ? 'font-bold text-rose-700'
                                        : ''
                                    }
                                  >
                                    {item.metaDescription}
                                  </span>
                                </div>
                                <div>
                                  <strong>Canonical URL:</strong>{' '}
                                  <span className="break-all">{item.canonicalUrl}</span>
                                </div>
                                <div>
                                  <strong>Other GTM Tags:</strong> {item.otherGtmTags}
                                </div>
                                <div>
                                  <strong>Cache-Busted URL:</strong>{' '}
                                  <span className="break-all font-mono text-[11px]">
                                    {item.bustedUrl}
                                  </span>{' '}
                                  ({item.loadTimeMs} ms)
                                </div>
                              </div>
                            </div>

                            {/* Telemetry & Monotype Card */}
                            <div className="rounded-xl border border-[#dfe7e3] bg-white p-3.5 text-xs">
                              <div className="font-bold uppercase tracking-wider text-[#0f5132]">
                                Telemetry, Monotype &amp; Form Notes
                              </div>
                              <div className="mt-2 space-y-1.5 text-[#314b3d]">
                                <div>
                                  <strong>GTM-M7T2KZD:</strong>{' '}
                                  {item.gtmInspectionDetails || item.gtmTag}
                                </div>
                                {showBeaconClarityGclidIp && (
                                  <>
                                    <div>
                                      <strong>Beacon:</strong>{' '}
                                      {item.beaconInspectionDetails || item.beaconCode}
                                    </div>
                                    <div>
                                      <strong>Clarity:</strong>{' '}
                                      {item.clarityInspectionDetails || item.clarityCode}
                                    </div>
                                  </>
                                )}
                                <div>
                                  <strong>Monotype:</strong>{' '}
                                  {item.monotypeDetails || item.monotype}
                                </div>
                                <div>
                                  <strong>Form Details:</strong>{' '}
                                  {item.formDetails || item.formSubmission}
                                </div>
                              </div>
                            </div>

                            {/* Payload & API Response / Sub ID */}
                            <div className="rounded-xl border border-[#dfe7e3] bg-white p-3.5 text-xs lg:col-span-2">
                              <div className="font-bold uppercase tracking-wider text-[#0f5132]">
                                {showBeaconClarityGclidIp
                                  ? 'Submitted Form Payload & API Response'
                                  : 'Submitted Form Payload & Sub ID'}
                              </div>
                              <div className="mt-2 grid grid-cols-1 gap-3 lg:grid-cols-2">
                                <div>
                                  <div className="mb-1 font-semibold text-[#314b3d]">Payload</div>
                                  <pre className="max-h-48 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100 whitespace-pre-wrap break-all">
                                    {item.payload}
                                  </pre>
                                </div>
                                {showBeaconClarityGclidIp ? (
                                  <div>
                                    <div className="mb-1 font-semibold text-[#314b3d]">
                                      API Response
                                    </div>
                                    <pre className="max-h-48 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100 whitespace-pre-wrap break-all">
                                      {item.apiResponse}
                                    </pre>
                                  </div>
                                ) : (
                                  <div>
                                    <div className="mb-1 font-semibold text-[#314b3d]">
                                      Sub ID
                                    </div>
                                    <div className="rounded-lg border border-[#dfe7e3] bg-[#f8fbf9] p-3">
                                      <StatusPill
                                        value={item.subId || 'Not Found'}
                                        tone={subIdTone(item.subId)}
                                      />
                                      {item.thankYouUrl && (
                                        <a
                                          href={item.thankYouUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="mt-2 block break-all font-mono text-[11px] text-[#0f5132] hover:underline"
                                        >
                                          {item.thankYouUrl}
                                        </a>
                                      )}
                                    </div>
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
                  {item.loadTimeMs} ms • Speed D:{item.desktopPageSpeed} M:{item.mobilePageSpeed}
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
                  <div className="mt-1">
                    <StatusPill
                      value={item.httpStatusCode === 200 ? '200 OK' : item.httpStatus}
                      tone={item.httpStatusCode === 200 ? 'pass' : 'fail'}
                    />
                  </div>
                </div>
                <div className="rounded-xl bg-[#f7faf8] p-2">
                  <div className="text-[#5a6d63]">GTM</div>
                  <div className="mt-1">
                    <StatusPill
                      value={item.gtmTag}
                      tone={item.gtmTag === 'Passed' ? 'pass' : 'fail'}
                    />
                  </div>
                </div>
                <div className="rounded-xl bg-[#f7faf8] p-2">
                  <div className="text-[#5a6d63]">Monotype</div>
                  <div className="mt-1">
                    <StatusPill
                      value={item.monotype}
                      tone={item.monotype === 'Passed' ? 'pass' : 'fail'}
                    />
                  </div>
                </div>
                {showBeaconClarityGclidIp && (
                  <>
                    <div className="rounded-xl bg-[#f7faf8] p-2">
                      <div className="text-[#5a6d63]">Beacon</div>
                      <div className="mt-1">
                        <StatusPill
                          value={item.beaconCode || 'Failed'}
                          tone={item.beaconCode === 'Passed' ? 'pass' : 'fail'}
                        />
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#f7faf8] p-2">
                      <div className="text-[#5a6d63]">Clarity</div>
                      <div className="mt-1">
                        <StatusPill
                          value={item.clarityCode || 'Failed'}
                          tone={item.clarityCode === 'Passed' ? 'pass' : 'fail'}
                        />
                      </div>
                    </div>
                  </>
                )}
                <div className="rounded-xl bg-[#f7faf8] p-2">
                  <div className="text-[#5a6d63]">Form</div>
                  <div className="mt-1">
                    <StatusPill
                      value={item.formSubmission}
                      tone={badgeToneForText(item.formSubmission)}
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setExpandedSr(isExpanded ? null : item.srNo)}
                className="mt-3 flex w-full items-center justify-center gap-1 rounded-xl border border-[#dfe7e3] py-1.5 text-xs font-semibold text-[#314b3d]"
              >
                {isExpanded ? 'Hide Full Details' : 'Inspect Full Details'}
                {isExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              {isExpanded && (
                <div className="mt-3 space-y-2 rounded-xl bg-[#f7faf8] p-3 text-xs text-[#314b3d]">
                  <div>
                    <strong>Password Protected:</strong> {item.passwordProtection}
                  </div>
                  {showBeaconClarityGclidIp && (
                    <div>
                      <strong>GCLID / IP:</strong> {item.gclid} / {item.ipAddress}
                    </div>
                  )}
                  <div>
                    <strong>SEO Title:</strong> {item.seoMetaTitle}
                  </div>
                  <div>
                    <strong>Meta Desc:</strong> {item.metaDescription}
                  </div>
                  <div>
                    <strong>Canonical:</strong> <span className="break-all">{item.canonicalUrl}</span>
                  </div>
                  <div>
                    <strong>Index Follow:</strong> {item.indexFollow}
                  </div>
                  <div>
                    <strong>Other GTM Tags:</strong> {item.otherGtmTags}
                  </div>
                  <div>
                    <strong>Payload:</strong>
                    <pre className="mt-1 max-h-32 overflow-auto rounded bg-slate-900 p-2 font-mono text-[10px] text-slate-100 whitespace-pre-wrap break-all">
                      {item.payload}
                    </pre>
                  </div>
                  {showBeaconClarityGclidIp ? (
                    <div>
                      <strong>API Response:</strong>
                      <pre className="mt-1 max-h-32 overflow-auto rounded bg-slate-900 p-2 font-mono text-[10px] text-slate-100 whitespace-pre-wrap break-all">
                        {item.apiResponse}
                      </pre>
                    </div>
                  ) : (
                    <div>
                      <strong>Sub ID:</strong>{' '}
                      <StatusPill
                        value={item.subId || 'Not Found'}
                        tone={subIdTone(item.subId)}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
