'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play,
  Square,
  History,
  Settings2,
  FileText,
  Trash2,
  FileSpreadsheet,
  FileCode2,
  RotateCcw,
  Save,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  CalendarClock,
  Lock,
  Sparkles,
} from 'lucide-react';
import {
  LandingPageAnalysisSummary,
  LandingPageAuditResult,
} from '../automations/landing-page-analysis/types';
import {
  SavedAutomationReport,
  SavedReportMeta,
  StorageMode,
} from '../lib/automations/types';
import { LandingPageReportView } from './LandingPageReportView';
import { StorageNoticeBanner } from './StorageBanner';

type WorkspaceTab = 'report' | 'history' | 'urls';

interface LandingPageWorkspaceProps {
  automationId?: string;
  automationTitle?: string;
  initialReports: SavedReportMeta[];
  initialLatestReport: SavedAutomationReport<
    LandingPageAuditResult,
    LandingPageAnalysisSummary
  > | null;
  initialUrls: string[];
  initialSubmitForms: boolean;
  initialIsDefaultConfig: boolean;
  initialStorageMode: StorageMode;
  requestedRunId?: string;
}

const BATCH_SIZE = 1;

const QUICK_SAMPLE_URLS = [
  'https://www.godrejproperties.com/landing-page/raipur/plotted/godrej-greenvale-estate-intl/',
  'https://www.godrejproperties.com/landing-page/pune/residential/godrej-park-world-2/',
  'https://www.godrejproperties.com/landing-page/pune/residential/the-greenfront-godrej-park-world-2/',
  'https://www.godrejproperties.com/landing-page/pune/residential/godrej-elaris-2/',
  'https://www.godrejproperties.com/landing-page/pune/residential/godrej-UK3/',
];

const PP_QUICK_SAMPLE_URLS = [
  'https://www.godrej-lakesideorchard.com/',
  'https://www.godrejwoodsthanisandra.co.in/',
];

export function LandingPageWorkspace({
  automationId = 'landing-page-analysis',
  automationTitle = 'Landing Page Analysis',
  initialReports,
  initialLatestReport,
  initialUrls,
  initialSubmitForms,
  initialIsDefaultConfig,
  initialStorageMode,
  requestedRunId,
}: LandingPageWorkspaceProps) {
  const apiBase = `/api/automations/${encodeURIComponent(automationId)}`;
  const showBeaconClarityGclidIp = automationId !== 'pp-go-live-check';
  const columnCountLabel = showBeaconClarityGclidIp ? '20-Column' : '16-Column';
  const quickSampleUrls = showBeaconClarityGclidIp ? QUICK_SAMPLE_URLS : PP_QUICK_SAMPLE_URLS;
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('report');
  const [reports, setReports] = useState<SavedReportMeta[]>(initialReports);
  const [selectedReport, setSelectedReport] = useState<SavedAutomationReport<
    LandingPageAuditResult,
    LandingPageAnalysisSummary
  > | null>(initialLatestReport);
  const [storageMode, setStorageMode] = useState<StorageMode>(initialStorageMode);

  const [urls, setUrls] = useState<string[]>(initialUrls);
  const [urlsText, setUrlsText] = useState<string>(initialUrls.join('\n'));
  const [submitForms, setSubmitForms] = useState<boolean>(initialSubmitForms);
  const [isDefaultConfig, setIsDefaultConfig] = useState<boolean>(initialIsDefaultConfig);
  const [savingUrls, setSavingUrls] = useState(false);
  const [configNotice, setConfigNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [runError, setRunError] = useState<string | null>(null);
  const [loadingReportId, setLoadingReportId] = useState<string | null>(null);
  const stopRequestedRef = useRef(false);

  const loadReportById = useCallback(async (runId: string) => {
    setLoadingReportId(runId);
    try {
      const res = await fetch(
        `${apiBase}/reports/${encodeURIComponent(runId)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) throw new Error('Unable to load report');
      const data = (await res.json()) as {
        report: SavedAutomationReport<LandingPageAuditResult, LandingPageAnalysisSummary>;
      };
      setSelectedReport(data.report);
      setActiveTab('report');
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoadingReportId(null);
    }
  }, [apiBase]);

  useEffect(() => {
    if (requestedRunId && (!selectedReport || selectedReport.runId !== requestedRunId)) {
      loadReportById(requestedRunId);
    }
  }, [requestedRunId, selectedReport, loadReportById]);

  async function refreshHistory() {
    const res = await fetch(`${apiBase}/reports`, {
      cache: 'no-store',
    });
    if (res.ok) {
      const data = (await res.json()) as {
        reports: SavedReportMeta[];
        storageMode: StorageMode;
      };
      setReports(data.reports);
      setStorageMode(data.storageMode);
    }
  }

  async function handleRunAutomation() {
    if (running) return;
    setRunError(null);
    stopRequestedRef.current = false;

    const activeUrls = urlsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));

    if (activeUrls.length === 0) {
      setRunError('Add at least one valid URL in the Target URLs tab before running.');
      setActiveTab('urls');
      return;
    }

    setRunning(true);
    setProgressPct(3);
    setProgressText(`Launching full Chromium audit for ${activeUrls.length} URL(s)...`);

    const startedAt = new Date().toISOString();
    const collectedResults: LandingPageAuditResult[] = [];

    try {
      const total = activeUrls.length;
      for (let i = 0; i < total; i += BATCH_SIZE) {
        if (stopRequestedRef.current) break;

        const batch = activeUrls.slice(i, i + BATCH_SIZE);
        const startSrNo = i + 1;
        const endSrNo = Math.min(total, i + batch.length);

        setProgressText(
          `Auditing URL ${startSrNo} of ${total} (${submitForms ? 'Full QA + Lead Form Submit' : 'Read-Only QA'})...`
        );

        const batchRes = await fetch(`${apiBase}/run-batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            urls: batch,
            startSrNo,
            submitForms,
          }),
        });

        if (!batchRes.ok) {
          const errData = (await batchRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || `URL ${startSrNo} failed`);
        }

        const batchData = (await batchRes.json()) as { results: LandingPageAuditResult[] };
        collectedResults.push(...batchData.results);
        setProgressPct(Math.min(92, Math.round((endSrNo / total) * 90)));
      }

      if (collectedResults.length === 0) {
        throw new Error('Audit stopped before any URLs completed.');
      }

      setProgressText(`Generating & saving ${columnCountLabel.toLowerCase()} timestamped report...`);
      setProgressPct(95);

      const finalRes = await fetch(`${apiBase}/finalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          results: collectedResults,
          startedAt,
          urlsUsed: activeUrls.slice(0, collectedResults.length),
          submitForms,
          triggeredBy: 'dashboard',
        }),
      });

      if (!finalRes.ok) {
        const errData = (await finalRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Failed to save final report');
      }

      const finalData = (await finalRes.json()) as {
        storageMode: StorageMode;
        report: SavedAutomationReport<LandingPageAuditResult, LandingPageAnalysisSummary>;
      };

      setStorageMode(finalData.storageMode);
      setSelectedReport(finalData.report);
      setActiveTab('report');
      setProgressPct(100);
      await refreshHistory();
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Automation run failed');
    } finally {
      setRunning(false);
      stopRequestedRef.current = false;
      setProgressText('');
      setProgressPct(0);
    }
  }

  async function handleDeleteReport(runId: string) {
    if (!window.confirm('Delete this saved report permanently?')) return;
    const res = await fetch(
      `${apiBase}/reports/${encodeURIComponent(runId)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      const remaining = reports.filter((r) => r.runId !== runId);
      setReports(remaining);
      if (selectedReport?.runId === runId) {
        if (remaining[0]) {
          await loadReportById(remaining[0].runId);
        } else {
          setSelectedReport(null);
        }
      }
    }
  }

  async function handleSaveUrls() {
    setSavingUrls(true);
    setConfigNotice(null);
    try {
      const res = await fetch(`${apiBase}/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urlsText, submitForms }),
      });
      const data = (await res.json()) as {
        error?: string;
        config?: { urls: string[]; submitForms?: boolean };
        isDefault?: boolean;
      };
      if (!res.ok || !data.config) {
        throw new Error(data.error || 'Failed to save configuration');
      }
      setUrls(data.config.urls);
      setUrlsText(data.config.urls.join('\n'));
      setSubmitForms(data.config.submitForms !== false);
      setIsDefaultConfig(Boolean(data.isDefault));
      setConfigNotice({
        type: 'ok',
        text: `Saved ${data.config.urls.length} unique URLs (Form submission: ${data.config.submitForms !== false ? 'Enabled' : 'Disabled'}).`,
      });
    } catch (err) {
      setConfigNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save configuration',
      });
    } finally {
      setSavingUrls(false);
    }
  }

  async function handleResetDefaultUrls() {
    setSavingUrls(true);
    setConfigNotice(null);
    try {
      const res = await fetch(`${apiBase}/config`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as {
        config?: { urls: string[]; submitForms?: boolean };
      };
      if (!res.ok || !data.config) throw new Error('Failed to reset URLs');
      setUrls(data.config.urls);
      setUrlsText(data.config.urls.join('\n'));
      setSubmitForms(data.config.submitForms !== false);
      setIsDefaultConfig(true);
      setConfigNotice({
        type: 'ok',
        text: `Reset to default ${data.config.urls.length} ${
          showBeaconClarityGclidIp ? 'GPL landing page' : 'PP page'
        } URLs.`,
      });
    } catch (err) {
      setConfigNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to reset URLs',
      });
    } finally {
      setSavingUrls(false);
    }
  }

  function handleLoadQuickSample() {
    setUrlsText(quickSampleUrls.join('\n'));
    setConfigNotice({
      type: 'ok',
      text: `Loaded ${quickSampleUrls.length} sample URLs. Click "Save Configuration" or "Run Automation Now".`,
    });
  }

  function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      let extracted: string[] = [];
      if (file.name.toLowerCase().endsWith('.json')) {
        try {
          const parsed = JSON.parse(content) as string[] | { urls?: string[] };
          extracted = Array.isArray(parsed) ? parsed : parsed.urls || [];
        } catch {
          extracted = [];
        }
      } else if (file.name.toLowerCase().endsWith('.csv')) {
        extracted = content
          .split(/\r?\n/)
          .map((line) => line.split(',')[0].replace(/^["']|["']$/g, '').trim())
          .filter((val) => val && !/^page\s*(link|url)|url$/i.test(val));
      } else {
        extracted = content
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 0 && !l.startsWith('#'));
      }

      if (extracted.length > 0) {
        setUrlsText(extracted.join('\n'));
        setConfigNotice({
          type: 'ok',
          text: `Loaded ${extracted.length} URLs from ${file.name}. Click "Save Configuration" to persist.`,
        });
      } else {
        setConfigNotice({ type: 'err', text: `No URLs found in ${file.name}.` });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <div className="space-y-5">
      <StorageNoticeBanner storageMode={storageMode} />

      {/* Automation Hero Header */}
      <div className="rounded-2xl border border-[#dfe7e3] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#e8f3ed] text-[#0f5132]">
                <FileSpreadsheet className="h-4 w-4" />
              </span>
              <span className="rounded-full bg-[#e8f3ed] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#0f5132]">
                Landing Page QA
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                <Lock className="h-3 w-3" />
                Isolated Vault: {automationId}
              </span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-[#112219] sm:text-2xl">
              {automationTitle} ({columnCountLabel} Full Audit)
            </h1>
            <p className="max-w-2xl text-sm text-[#5a6d63]">
              {showBeaconClarityGclidIp
                ? 'Audits cache-busting, HTTP 200, password gates, GTM-M7T2KZD & other GTM tags, Beacon, Clarity, Monotype GI Sans, live form submission + GCLID/IP payload & API response, SEO metadata, and Page Speed across '
                : 'Audits cache-busting, HTTP 200, password gates, GTM-M7T2KZD & other GTM tags, Monotype GI Sans, live form submission + thank-you Sub ID & payload, SEO metadata, and Page Speed across '}
              <strong className="text-[#1a3427]">{urls.length}</strong> configured URLs.
            </p>

            {/* Form Submission Toggle */}
            <label className="mt-2 inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#d6e2dc] bg-[#f8fbf9] px-3 py-1.5 text-xs font-semibold text-[#183829]">
              <input
                type="checkbox"
                checked={submitForms}
                onChange={(e) => setSubmitForms(e.target.checked)}
                disabled={running}
                className="h-4 w-4 rounded border-[#b9d0c4] text-[#0f5132] focus:ring-[#0f5132]"
              />
              <span>
                {showBeaconClarityGclidIp
                  ? 'Submit Lead Forms & Verify Payload/API/GCLID/IP (Cases 10–12)'
                  : 'Submit Lead Forms & Capture Thank-You Sub ID'}
              </span>
            </label>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {running && (
              <button
                type="button"
                onClick={() => {
                  stopRequestedRef.current = true;
                  setProgressText('Stopping after current URL & saving completed results...');
                }}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop &amp; Save Partial
              </button>
            )}
            <button
              type="button"
              onClick={handleRunAutomation}
              disabled={running}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0f5132] to-[#198754] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-65 sm:w-auto"
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Running Full Audit...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Run Automation Now
                </>
              )}
            </button>
          </div>
        </div>

        {running && (
          <div className="mt-4 rounded-xl border border-[#cde0d6] bg-[#f4faf6] p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#0f5132]">
              <span>{progressText || 'Running landing page audit...'}</span>
              <span>{progressPct}%</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#dcebe3]">
              <div
                className="h-full rounded-full bg-[#198754] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {runError && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{runError}</span>
          </div>
        )}
      </div>

      {/* Workspace Tabs */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-[#dfe7e3] bg-white p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('report')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition sm:flex-initial sm:px-4 sm:text-sm ${
            activeTab === 'report'
              ? 'bg-[#0f5132] text-white shadow-xs'
              : 'text-[#314b3d] hover:bg-[#f1f6f3]'
          }`}
        >
          <FileText className="h-4 w-4" />
          <span>Report Viewer</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition sm:flex-initial sm:px-4 sm:text-sm ${
            activeTab === 'history'
              ? 'bg-[#0f5132] text-white shadow-xs'
              : 'text-[#314b3d] hover:bg-[#f1f6f3]'
          }`}
        >
          <History className="h-4 w-4" />
          <span>Saved Reports ({reports.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('urls')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition sm:flex-initial sm:px-4 sm:text-sm ${
            activeTab === 'urls'
              ? 'bg-[#0f5132] text-white shadow-xs'
              : 'text-[#314b3d] hover:bg-[#f1f6f3]'
          }`}
        >
          <Settings2 className="h-4 w-4" />
          <span>Target URLs ({urls.length})</span>
        </button>
      </div>

      {/* Tab 1: Report Viewer */}
      {activeTab === 'report' && (
        <>
          {selectedReport ? (
            <LandingPageReportView
              report={selectedReport}
              showBeaconClarityGclidIp={showBeaconClarityGclidIp}
            />
          ) : (
            <div className="rounded-2xl border border-dashed border-[#c7d6ce] bg-white p-8 text-center sm:p-12">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e8f3ed] text-[#0f5132]">
                <FileSpreadsheet className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-lg font-bold text-[#112219]">
                No reports saved yet for {automationTitle}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-[#5a6d63]">
                Click <strong>Run Automation Now</strong> to run the full{' '}
                {columnCountLabel.toLowerCase()} Playwright audit from the cloud and save your first
                timestamped report.
              </p>
              <button
                type="button"
                onClick={handleRunAutomation}
                disabled={running}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#0f5132] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0c4128]"
              >
                <Play className="h-4 w-4 fill-current" />
                Run First Full Audit
              </button>
            </div>
          )}
        </>
      )}

      {/* Tab 2: Saved Reports History */}
      {activeTab === 'history' && (
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs sm:p-5">
          <div className="mb-4 flex flex-col gap-2 border-b border-[#ebf1ee] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-[#112219]">
                {automationTitle} — Report History
              </h2>
              <p className="text-xs text-[#5a6d63]">
                Every run is saved with exact date &amp; time in its own isolated automation folder.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-[#e8f3ed] px-3 py-1 text-xs font-semibold text-[#0f5132]">
              <Lock className="h-3.5 w-3.5" />
              {reports.length} Saved {reports.length === 1 ? 'Report' : 'Reports'}
            </span>
          </div>

          {reports.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#5a6d63]">
              No runs recorded yet. Run the automation to generate your first timestamped report.
            </p>
          ) : (
            <div className="space-y-3">
              {reports.map((item) => {
                const isSelected = selectedReport?.runId === item.runId;
                const exportUrl = `${apiBase}/reports/${encodeURIComponent(
                  item.runId
                )}/export`;

                return (
                  <div
                    key={item.runId}
                    className={`rounded-2xl border p-4 transition ${
                      isSelected
                        ? 'border-[#0f5132] bg-[#f6fbf8]'
                        : 'border-[#e3ebe7] bg-white hover:border-[#bfd2c8]'
                    }`}
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#112219]">
                            <CalendarClock className="h-4 w-4 text-[#0f5132]" />
                            {item.runDateTimeIst}
                          </span>
                          {isSelected && (
                            <span className="rounded-full bg-[#0f5132] px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                              Viewing
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#5a6d63]">
                          <span className="font-mono text-[11px]">{item.runId}</span>
                          <span>•</span>
                          <span>{(item.durationMs / 1000).toFixed(1)}s</span>
                          <span>•</span>
                          <span>{item.totalItems} URLs</span>
                        </div>

                        <div className="flex flex-wrap gap-1.5 pt-1">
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
                        <button
                          type="button"
                          onClick={() => loadReportById(item.runId)}
                          disabled={loadingReportId === item.runId}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f5132] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c4128] disabled:opacity-60"
                        >
                          {loadingReportId === item.runId ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileText className="h-3.5 w-3.5" />
                          )}
                          View
                        </button>
                        <a
                          href={`${exportUrl}?format=xlsx`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] hover:bg-[#f2f6f4]"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5 text-[#0f5132]" />
                          Excel
                        </a>
                        <a
                          href={`${exportUrl}?format=html`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] hover:bg-[#f2f6f4]"
                        >
                          <FileCode2 className="h-3.5 w-3.5 text-[#0f5132]" />
                          HTML
                        </a>
                        <button
                          type="button"
                          onClick={() => handleDeleteReport(item.runId)}
                          className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50/70 p-2 text-rose-700 hover:bg-rose-100"
                          aria-label="Delete report"
                          title="Delete report"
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

      {/* Tab 3: Target URLs Config */}
      {activeTab === 'urls' && (
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs sm:p-6">
          <div className="flex flex-col gap-3 border-b border-[#ebf1ee] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-[#112219]">
                Target Landing Page URLs ({urls.length})
              </h2>
              <p className="text-xs text-[#5a6d63]">
                Enter one URL per line. Saved in cloud storage for runs from any device.{' '}
                {isDefaultConfig ? '(Using default urls.txt list)' : '(Using custom saved URL list)'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleLoadQuickSample}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-[#f8fbf9] px-3 py-2 text-xs font-semibold text-[#183829] hover:bg-[#ebf3ee]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#0f5132]" />
                Load Quick {quickSampleUrls.length} URLs
              </button>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-[#f8fbf9] px-3 py-2 text-xs font-semibold text-[#183829] hover:bg-[#ebf3ee]">
                <Upload className="h-3.5 w-3.5" />
                Import .txt / .csv / .json
                <input
                  type="file"
                  accept=".txt,.csv,.json"
                  onChange={handleFileImport}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <textarea
            value={urlsText}
            onChange={(e) => setUrlsText(e.target.value)}
            rows={12}
            spellCheck={false}
            placeholder={
              showBeaconClarityGclidIp
                ? 'https://www.godrejproperties.com/landing-page/pune/residential/godrej-park-world-2/'
                : 'https://www.godrej-lakesideorchard.com/'
            }
            className="mt-4 w-full rounded-xl border border-[#d6e2dc] bg-[#f9fbfa] p-3.5 font-mono text-xs leading-relaxed text-[#112219] outline-none transition focus:border-[#0f5132] focus:bg-white focus:ring-2 focus:ring-[#0f5132]/15 sm:text-sm"
          />

          {configNotice && (
            <div
              className={`mt-3 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                configNotice.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-rose-50 text-rose-800'
              }`}
            >
              {configNotice.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{configNotice.text}</span>
            </div>
          )}

          <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <button
              type="button"
              onClick={handleResetDefaultUrls}
              disabled={savingUrls}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#d6e2dc] bg-white px-4 py-2.5 text-xs font-semibold text-[#314b3d] hover:bg-[#f2f6f4] disabled:opacity-60"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset to Default URLs
            </button>

            <button
              type="button"
              onClick={handleSaveUrls}
              disabled={savingUrls}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0f5132] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0c4128] disabled:opacity-60"
            >
              {savingUrls ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Save Configuration
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
