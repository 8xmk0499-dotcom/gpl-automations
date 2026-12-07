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
  Loader2,
  CheckCircle2,
  AlertCircle,
  CalendarClock,
  Lock,
} from 'lucide-react';
import { expandLeadFormTargets } from '../automations/lead-form-submission/targets';
import type {
  LeadFormConfig,
  LeadFormResult,
  LeadFormSettings,
  LeadFormSummary,
} from '../automations/lead-form-submission/types';
import type {
  SavedAutomationReport,
  SavedReportMeta,
  StorageMode,
} from '../lib/automations/types';
import { LeadFormReportView } from './LeadFormReportView';
import { StorageNoticeBanner } from './StorageBanner';

type WorkspaceTab = 'report' | 'history' | 'config';

interface LeadFormWorkspaceProps {
  initialReports: SavedReportMeta[];
  initialLatestReport: SavedAutomationReport<LeadFormResult, LeadFormSummary> | null;
  initialConfig: LeadFormConfig;
  initialIsDefaultConfig: boolean;
  initialStorageMode: StorageMode;
  requestedRunId?: string;
}

export function LeadFormWorkspace({
  initialReports,
  initialLatestReport,
  initialConfig,
  initialIsDefaultConfig,
  initialStorageMode,
  requestedRunId,
}: LeadFormWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('report');
  const [reports, setReports] = useState<SavedReportMeta[]>(initialReports);
  const [selectedReport, setSelectedReport] = useState<SavedAutomationReport<
    LeadFormResult,
    LeadFormSummary
  > | null>(initialLatestReport);
  const [storageMode, setStorageMode] = useState<StorageMode>(initialStorageMode);

  // Config & Run options
  const [urlsText, setUrlsText] = useState<string>(initialConfig.urls.join('\n'));
  const [settings, setSettings] = useState<LeadFormSettings>(initialConfig.settings);
  const [testUser, setTestUser] = useState(initialConfig.testUser);
  const [isDefaultConfig, setIsDefaultConfig] = useState(initialIsDefaultConfig);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configNotice, setConfigNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Quick URL options (matches local GUI runner)
  const [urlLimit, setUrlLimit] = useState('');
  const [urlOverride, setUrlOverride] = useState('');
  const [urlFilter, setUrlFilter] = useState('');

  // Execution state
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
        `/api/automations/lead-form-submission/reports/${encodeURIComponent(runId)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) throw new Error('Unable to load report');
      const data = (await res.json()) as {
        report: SavedAutomationReport<LeadFormResult, LeadFormSummary>;
      };
      setSelectedReport(data.report);
      setActiveTab('report');
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setLoadingReportId(null);
    }
  }, []);

  useEffect(() => {
    if (requestedRunId && (!selectedReport || selectedReport.runId !== requestedRunId)) {
      loadReportById(requestedRunId);
    }
  }, [requestedRunId, selectedReport, loadReportById]);

  async function refreshHistory() {
    const res = await fetch('/api/automations/lead-form-submission/reports', {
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

  function parsedUrls(): string[] {
    return urlsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#') && /^https?:\/\//i.test(l));
  }

  async function handleRunAutomation() {
    if (running) return;
    setRunError(null);
    stopRequestedRef.current = false;

    const baseUrls = parsedUrls();
    const targets = expandLeadFormTargets(baseUrls, {
      urlOverride,
      urlFilter,
      urlLimit: urlLimit ? Number(urlLimit) : undefined,
    });

    if (targets.length === 0) {
      setRunError('No valid URLs matched your URL list / filter options.');
      setActiveTab('config');
      return;
    }

    setRunning(true);
    setProgressPct(3);
    setProgressText(`Starting Lead Form Submission (${targets.length} form test(s))...`);

    const startedAt = new Date().toISOString();
    const runSeed = Date.now();
    const collectedResults: LeadFormResult[] = [];

    try {
      for (let i = 0; i < targets.length; i++) {
        if (stopRequestedRef.current) break;

        const target = targets[i];
        setProgressText(`Submitting ${i + 1}/${targets.length}: ${target.url}`);

        const batchRes = await fetch('/api/automations/lead-form-submission/run-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targets: [target],
            testUser,
            settings,
            runSeed,
          }),
        });

        if (!batchRes.ok) {
          const errData = (await batchRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || `Target ${i + 1} (${target.url}) failed`);
        }

        const batchData = (await batchRes.json()) as { results: LeadFormResult[] };
        collectedResults.push(...batchData.results);
        setProgressPct(Math.min(92, Math.round(((i + 1) / targets.length) * 90)));

        if (
          i < targets.length - 1 &&
          !stopRequestedRef.current &&
          settings.betweenUrlDelaySeconds > 0
        ) {
          setProgressText(
            `Completed ${i + 1}/${targets.length}. Waiting ${settings.betweenUrlDelaySeconds}s before next URL...`
          );
          await new Promise((resolve) =>
            setTimeout(resolve, settings.betweenUrlDelaySeconds * 1000)
          );
        }
      }

      if (collectedResults.length === 0) {
        throw new Error('Lead form run stopped before any URLs completed.');
      }

      setProgressText('Saving timestamped Lead Form Submission report...');
      setProgressPct(95);

      const finalRes = await fetch('/api/automations/lead-form-submission/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          results: collectedResults,
          startedAt,
          urlsUsed: targets.slice(0, collectedResults.length).map((t) => t.url),
          settingsUsed: settings,
          triggeredBy: 'dashboard',
        }),
      });

      if (!finalRes.ok) {
        const errData = (await finalRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Failed to save final report');
      }

      const finalData = (await finalRes.json()) as {
        storageMode: StorageMode;
        report: SavedAutomationReport<LeadFormResult, LeadFormSummary>;
      };

      setStorageMode(finalData.storageMode);
      setSelectedReport(finalData.report);
      setActiveTab('report');
      setProgressPct(100);
      await refreshHistory();
    } catch (err) {
      setRunError(err instanceof Error ? err.message : 'Lead Form Submission failed');
    } finally {
      setRunning(false);
      stopRequestedRef.current = false;
      setProgressText('');
      setProgressPct(0);
    }
  }

  async function handleSaveConfig() {
    setSavingConfig(true);
    setConfigNotice(null);
    try {
      const res = await fetch('/api/automations/lead-form-submission/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urlsText, settings, testUser }),
      });
      const data = (await res.json()) as { error?: string; config?: LeadFormConfig };
      if (!res.ok || !data.config) throw new Error(data.error || 'Failed to save config');

      setUrlsText(data.config.urls.join('\n'));
      setSettings(data.config.settings);
      setTestUser(data.config.testUser);
      setIsDefaultConfig(false);
      setConfigNotice({
        type: 'ok',
        text: `Saved ${data.config.urls.length} URL(s) and Lead Form Submission settings.`,
      });
    } catch (err) {
      setConfigNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save configuration',
      });
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleResetDefault() {
    setSavingConfig(true);
    setConfigNotice(null);
    try {
      const res = await fetch('/api/automations/lead-form-submission/config', {
        method: 'DELETE',
      });
      const data = (await res.json()) as { config?: LeadFormConfig };
      if (!res.ok || !data.config) throw new Error('Failed to reset defaults');
      setUrlsText(data.config.urls.join('\n'));
      setSettings(data.config.settings);
      setTestUser(data.config.testUser);
      setIsDefaultConfig(true);
      setConfigNotice({ type: 'ok', text: 'Restored default Lead Form URLs and settings.' });
    } catch (err) {
      setConfigNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Reset failed',
      });
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleDeleteReport(runId: string) {
    if (!window.confirm('Delete this saved report permanently?')) return;
    const res = await fetch(
      `/api/automations/lead-form-submission/reports/${encodeURIComponent(runId)}`,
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

  const configuredCount = parsedUrls().length;

  return (
    <div className="space-y-5">
      <StorageNoticeBanner storageMode={storageMode} />

      <div className="rounded-2xl border border-[#dfe7e3] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#e8f3ed] px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-[#0f5132]">
                Lead Funnel &amp; CRM QA
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                <Lock className="h-3 w-3" />
                Isolated: reports/lead-form-submission/
              </span>
            </div>
            <h1 className="mt-2 text-xl font-bold text-[#112219] sm:text-2xl">
              Lead Form Submission
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[#5a6d63]">
              Opens each configured URL via headless Chromium, detects and submits lead forms,
              verifies API `formData` payloads and thank-you IDs, and supports URL limit, override,
              and filter options.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {running ? (
              <button
                type="button"
                onClick={() => {
                  stopRequestedRef.current = true;
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-700"
              >
                <Square className="h-4 w-4 fill-current" />
                Stop After Current
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRunAutomation}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0f5132] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0c4128]"
              >
                <Play className="h-4 w-4 fill-current" />
                Run Lead Form Suite
              </button>
            )}
          </div>
        </div>

        {/* URL Options (same options as local GPL Test Runner) */}
        <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-[#e3ebe7] bg-[#f8fbf9] p-3.5 sm:grid-cols-3">
          <label className="text-xs font-semibold text-[#314b3d]">
            URL limit
            <input
              type="number"
              min={1}
              value={urlLimit}
              onChange={(e) => setUrlLimit(e.target.value)}
              placeholder="Example: 5"
              disabled={running}
              className="mt-1 w-full rounded-lg border border-[#d4e0da] bg-white px-3 py-1.5 text-xs text-[#112219]"
            />
          </label>
          <label className="text-xs font-semibold text-[#314b3d]">
            Single URL override
            <input
              type="url"
              value={urlOverride}
              onChange={(e) => setUrlOverride(e.target.value)}
              placeholder="https://www.godrejproperties.com/..."
              disabled={running}
              className="mt-1 w-full rounded-lg border border-[#d4e0da] bg-white px-3 py-1.5 text-xs text-[#112219]"
            />
          </label>
          <label className="text-xs font-semibold text-[#314b3d]">
            URL filter
            <input
              type="text"
              value={urlFilter}
              onChange={(e) => setUrlFilter(e.target.value)}
              placeholder="Example: vanantara"
              disabled={running}
              className="mt-1 w-full rounded-lg border border-[#d4e0da] bg-white px-3 py-1.5 text-xs text-[#112219]"
            />
          </label>
        </div>

        {running && (
          <div className="mt-4 rounded-xl border border-[#cde0d5] bg-[#f3f9f6] p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#0f5132]">
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {progressText}
              </span>
              <span>{progressPct}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#dcebe3]">
              <div
                className="h-full rounded-full bg-[#198754] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {runError && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{runError}</span>
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2 border-t border-[#ebf1ee] pt-4">
          <button
            type="button"
            onClick={() => setActiveTab('report')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              activeTab === 'report'
                ? 'bg-[#0f5132] text-white'
                : 'border border-[#d8e3dd] bg-[#f8fbf9] text-[#243b2f] hover:bg-[#ebf3ee]'
            }`}
          >
            <FileText className="h-4 w-4" />
            Latest Report
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              activeTab === 'history'
                ? 'bg-[#0f5132] text-white'
                : 'border border-[#d8e3dd] bg-[#f8fbf9] text-[#243b2f] hover:bg-[#ebf3ee]'
            }`}
          >
            <History className="h-4 w-4" />
            Report History ({reports.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              activeTab === 'config'
                ? 'bg-[#0f5132] text-white'
                : 'border border-[#d8e3dd] bg-[#f8fbf9] text-[#243b2f] hover:bg-[#ebf3ee]'
            }`}
          >
            <Settings2 className="h-4 w-4" />
            Target URLs &amp; Settings ({configuredCount})
          </button>
        </div>
      </div>

      {activeTab === 'report' &&
        (selectedReport ? (
          <LeadFormReportView report={selectedReport} />
        ) : (
          <div className="rounded-2xl border border-[#dfe7e3] bg-white p-10 text-center">
            <p className="text-sm text-[#5a6d63]">
              No Lead Form Submission reports saved yet. Click{' '}
              <strong>Run Lead Form Suite</strong> above to start.
            </p>
          </div>
        ))}

      {activeTab === 'history' && (
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-5 shadow-xs">
          <h2 className="text-base font-bold text-[#112219]">
            Lead Form Submission Report History
          </h2>
          {reports.length === 0 ? (
            <p className="mt-4 text-sm text-[#5a6d63]">No reports saved yet.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {reports.map((item) => {
                const exportBase = `/api/automations/lead-form-submission/reports/${encodeURIComponent(
                  item.runId
                )}/export`;
                return (
                  <div
                    key={item.runId}
                    className="flex flex-col gap-3 rounded-2xl border border-[#e3ebe7] bg-[#fcfefd] p-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[#112219]">
                          <CalendarClock className="h-4 w-4 text-[#0f5132]" />
                          {item.runDateTimeIst}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                          {item.runId}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {item.metrics.map((m) => (
                          <span
                            key={m.label}
                            className="rounded-full bg-[#eef4f1] px-2.5 py-0.5 text-[11px] font-semibold text-[#243b2f]"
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
                        className="rounded-xl bg-[#0f5132] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c4128]"
                      >
                        {loadingReportId === item.runId ? 'Loading...' : 'View Report'}
                      </button>
                      <a
                        href={`${exportBase}?format=xlsx`}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#cfe0d7] px-2.5 py-1.5 text-xs font-semibold text-[#183829]"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        XLSX
                      </a>
                      <a
                        href={`${exportBase}?format=html`}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#cfe0d7] px-2.5 py-1.5 text-xs font-semibold text-[#183829]"
                      >
                        <FileCode2 className="h-3.5 w-3.5" />
                        HTML
                      </a>
                      <button
                        type="button"
                        onClick={() => handleDeleteReport(item.runId)}
                        className="rounded-xl border border-rose-200 p-1.5 text-rose-700 hover:bg-rose-50"
                        title="Delete report"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'config' && (
        <div className="space-y-5 rounded-2xl border border-[#dfe7e3] bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#112219]">
                Target URLs, Rate-Limit Protection &amp; Test Payload
              </h2>
              <p className="text-xs text-[#5a6d63]">
                {isDefaultConfig ? 'Using default URLs' : 'Using custom saved configuration'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleResetDefault}
                disabled={savingConfig}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] hover:bg-[#f2f6f4]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Defaults
              </button>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={savingConfig}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f5132] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c4128]"
              >
                <Save className="h-3.5 w-3.5" />
                {savingConfig ? 'Saving...' : 'Save Configuration'}
              </button>
            </div>
          </div>

          {configNotice && (
            <div
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold ${
                configNotice.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800'
                  : 'bg-rose-50 text-rose-800'
              }`}
            >
              {configNotice.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <AlertCircle className="h-4 w-4" />
              )}
              {configNotice.text}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[#314b3d]">
              Target URLs (one per line, lines starting with # are ignored)
            </label>
            <textarea
              rows={10}
              value={urlsText}
              onChange={(e) => setUrlsText(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#d4e0da] bg-[#f9fcfa] p-3 font-mono text-xs text-[#112219] outline-none focus:border-[#0f5132]"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-[#ebf1ee] pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex items-center gap-2 rounded-xl border border-[#e3ebe7] bg-[#f9fcfa] px-3 py-2.5 text-xs font-semibold text-[#243b2f]">
              <input
                type="checkbox"
                checked={settings.rotateTestDataPerUrl}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, rotateTestDataPerUrl: e.target.checked }))
                }
              />
              Rotate Email &amp; Phone per URL
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-[#e3ebe7] bg-[#f9fcfa] px-3 py-2.5 text-xs font-semibold text-[#243b2f]">
              <input
                type="checkbox"
                checked={settings.rotateEmailOnlyPerUrl}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, rotateEmailOnlyPerUrl: e.target.checked }))
                }
              />
              Rotate Email Only
            </label>
            <label className="flex items-center gap-2 rounded-xl border border-[#e3ebe7] bg-[#f9fcfa] px-3 py-2.5 text-xs font-semibold text-[#243b2f]">
              <input
                type="checkbox"
                checked={settings.testDoubleSubmitButtonCheck}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, testDoubleSubmitButtonCheck: e.target.checked }))
                }
              />
              Double-Submit Button Check
            </label>
            <label className="text-xs font-semibold text-[#465b50]">
              Delay Between URLs (sec)
              <input
                type="number"
                min={0}
                max={120}
                value={settings.betweenUrlDelaySeconds}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    betweenUrlDelaySeconds: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="mt-1 w-full rounded-lg border border-[#d4e0da] px-3 py-1.5 text-xs text-[#112219]"
              />
            </label>
          </div>

          <div className="border-t border-[#ebf1ee] pt-4">
            <h3 className="mb-3 text-sm font-bold text-[#112219]">Base Test User Payload</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-semibold text-[#465b50]">
                Full Name
                <input
                  type="text"
                  value={testUser.fullName}
                  onChange={(e) => setTestUser((u) => ({ ...u, fullName: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-[#d4e0da] px-3 py-2 text-xs text-[#112219]"
                />
              </label>
              <label className="text-xs font-semibold text-[#465b50]">
                Email
                <input
                  type="email"
                  value={testUser.email}
                  onChange={(e) => setTestUser((u) => ({ ...u, email: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-[#d4e0da] px-3 py-2 text-xs text-[#112219]"
                />
              </label>
              <label className="text-xs font-semibold text-[#465b50]">
                Phone
                <input
                  type="text"
                  value={testUser.phone}
                  onChange={(e) => setTestUser((u) => ({ ...u, phone: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-[#d4e0da] px-3 py-2 text-xs text-[#112219]"
                />
              </label>
              <label className="text-xs font-semibold text-[#465b50]">
                City
                <input
                  type="text"
                  value={testUser.city}
                  onChange={(e) => setTestUser((u) => ({ ...u, city: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-[#d4e0da] px-3 py-2 text-xs text-[#112219]"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
