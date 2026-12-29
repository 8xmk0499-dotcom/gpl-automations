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
  Plus,
} from 'lucide-react';
import type {
  DeploymentSanityConfig,
  DeploymentSanityResult,
  DeploymentSanitySummary,
  DeploymentSanityTarget,
} from '../automations/deployment-sanity-check/types';
import type {
  SavedAutomationReport,
  SavedReportMeta,
  StorageMode,
} from '../lib/automations/types';
import {
  PP_BATCH_PAUSE_MAX_MS,
  PP_BATCH_PAUSE_MIN_MS,
  PP_BATCH_PAUSE_SIZE,
  createAkamaiCooldownController,
  formatCountdownMs,
  randomCooldownMs,
  shouldPauseAfterBatchIndex,
  waitWithCountdown,
} from '../lib/batch-pause';
import { DeploymentSanityReportView } from './DeploymentSanityReportView';
import { StorageNoticeBanner } from './StorageBanner';

type WorkspaceTab = 'report' | 'history' | 'config';

interface DeploymentSanityWorkspaceProps {
  automationId?: string;
  automationName?: string;
  description?: string;
  initialReports: SavedReportMeta[];
  initialLatestReport: SavedAutomationReport<
    DeploymentSanityResult,
    DeploymentSanitySummary
  > | null;
  initialConfig: DeploymentSanityConfig;
  initialIsDefaultConfig: boolean;
  initialStorageMode: StorageMode;
  requestedRunId?: string;
}

export function DeploymentSanityWorkspace({
  automationId = 'deployment-sanity-check',
  automationName = 'Deployment Sanity Check',
  description = 'Runs homepage GTM tag verification, Microsoft Clarity & Salesforce Beacon checks on every tested page, and selected live lead form submissions (Get In Touch, Request Callback, Vanantara, and Blog GMLR) via cloud headless Chromium.',
  initialReports,
  initialLatestReport,
  initialConfig,
  initialIsDefaultConfig,
  initialStorageMode,
  requestedRunId,
}: DeploymentSanityWorkspaceProps) {
  const apiBase = `/api/automations/${encodeURIComponent(automationId)}`;
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('report');
  const [reports, setReports] = useState<SavedReportMeta[]>(initialReports);
  const [selectedReport, setSelectedReport] = useState<SavedAutomationReport<
    DeploymentSanityResult,
    DeploymentSanitySummary
  > | null>(initialLatestReport);
  const [storageMode, setStorageMode] = useState<StorageMode>(initialStorageMode);

  // Config state
  const [targets, setTargets] = useState<DeploymentSanityTarget[]>(initialConfig.targets);
  const [testUser, setTestUser] = useState(initialConfig.testUser);
  const [isDefaultConfig, setIsDefaultConfig] = useState(initialIsDefaultConfig);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configNotice, setConfigNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Run state
  const [running, setRunning] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [runError, setRunError] = useState<string | null>(null);
  const [loadingReportId, setLoadingReportId] = useState<string | null>(null);
  const stopRequestedRef = useRef(false);

  const loadReportById = useCallback(
    async (runId: string) => {
      setLoadingReportId(runId);
      try {
        const res = await fetch(`${apiBase}/reports/${encodeURIComponent(runId)}`, {
          cache: 'no-store',
        });
        if (!res.ok) throw new Error('Unable to load report');
        const data = (await res.json()) as {
          report: SavedAutomationReport<DeploymentSanityResult, DeploymentSanitySummary>;
        };
        setSelectedReport(data.report);
        setActiveTab('report');
      } catch (err) {
        setRunError(err instanceof Error ? err.message : 'Failed to load report');
      } finally {
        setLoadingReportId(null);
      }
    },
    [apiBase]
  );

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

    const validTargets = targets.filter((t) => /^https?:\/\//i.test(t.url.trim()));
    if (validTargets.length === 0) {
      setRunError('Configure at least one valid target in Target Checks before running.');
      setActiveTab('config');
      return;
    }

    setRunning(true);
    setProgressPct(4);
    setProgressText(`Starting ${automationName} (${validTargets.length} checks)...`);

    const startedAt = new Date().toISOString();
    const collectedResults: DeploymentSanityResult[] = [];

    const runSingleTarget = async (
      target: DeploymentSanityTarget,
      srNo: number
    ): Promise<DeploymentSanityResult[]> => {
      const batchRes = await fetch(`${apiBase}/run-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targets: [target],
          testUser,
          startSrNo: srNo,
        }),
      });

      if (!batchRes.ok) {
        const errData = (await batchRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Check ${srNo} (${target.name}) failed`);
      }

      const batchData = (await batchRes.json()) as { results: DeploymentSanityResult[] };
      return batchData.results;
    };

    const cooldownController = createAkamaiCooldownController();

    try {
      for (let i = 0; i < validTargets.length; i++) {
        if (stopRequestedRef.current) break;

        const target = validTargets[i];
        const srNo = i + 1;
        setProgressText(`Running ${srNo}/${validTargets.length}: ${target.name}...`);

        let targetResults = await runSingleTarget(target, srNo);

        const targetAllowsCooldown =
          automationId === 'monthly-patching' && target.includeTrackingChecks !== true;

        if (targetAllowsCooldown && cooldownController.shouldPause(target.url, targetResults)) {
          const pauseMs = randomCooldownMs();
          const completed = await waitWithCountdown(
            pauseMs,
            (remainingMs) =>
              setProgressText(
                `Akamai blocker detected on ${target.name} — cooling down ${formatCountdownMs(remainingMs)} before retrying...`
              ),
            () => stopRequestedRef.current
          );
          if (!completed) {
            collectedResults.push(...targetResults);
            break;
          }
          setProgressText(`Retrying ${srNo}/${validTargets.length}: ${target.name}...`);
          targetResults = await runSingleTarget(target, srNo);
          cooldownController.recordRetryResult(target.url, targetResults);
        }

        collectedResults.push(...targetResults);
        setProgressPct(Math.min(92, Math.round((srNo / validTargets.length) * 90)));

        if (
          automationId === 'deployment-sanity-check-pp-pages' &&
          shouldPauseAfterBatchIndex(i, validTargets.length, PP_BATCH_PAUSE_SIZE)
        ) {
          const batchPauseMs = randomCooldownMs(PP_BATCH_PAUSE_MIN_MS, PP_BATCH_PAUSE_MAX_MS);
          const completed = await waitWithCountdown(
            batchPauseMs,
            (remainingMs) =>
              setProgressText(
                `Completed ${srNo}/${validTargets.length} URLs — pausing ${formatCountdownMs(remainingMs)} (8–11 min cooldown after 5 URLs) before next batch...`
              ),
            () => stopRequestedRef.current
          );
          if (!completed) break;
        }
      }

      if (collectedResults.length === 0) {
        throw new Error('Sanity check stopped before any checks completed.');
      }

      setProgressText(`Saving timestamped ${automationName} report...`);
      setProgressPct(95);

      const finalRes = await fetch(`${apiBase}/finalize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          results: collectedResults,
          startedAt,
          targetsUsed: validTargets.slice(0, collectedResults.length),
          triggeredBy: 'dashboard',
        }),
      });

      if (!finalRes.ok) {
        const errData = (await finalRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Failed to save final report');
      }

      const finalData = (await finalRes.json()) as {
        storageMode: StorageMode;
        report: SavedAutomationReport<DeploymentSanityResult, DeploymentSanitySummary>;
      };

      setStorageMode(finalData.storageMode);
      setSelectedReport(finalData.report);
      setActiveTab('report');
      setProgressPct(100);
      await refreshHistory();
    } catch (err) {
      setRunError(err instanceof Error ? err.message : `${automationName} failed`);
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
      const res = await fetch(`${apiBase}/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targets, testUser }),
      });
      const data = (await res.json()) as {
        error?: string;
        config?: DeploymentSanityConfig;
      };
      if (!res.ok || !data.config) throw new Error(data.error || 'Failed to save config');

      setTargets(data.config.targets);
      setTestUser(data.config.testUser);
      setIsDefaultConfig(false);
      setConfigNotice({
        type: 'ok',
        text: `Saved ${data.config.targets.length} sanity check target(s) and test payload.`,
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
      const res = await fetch(`${apiBase}/config`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { config?: DeploymentSanityConfig };
      if (!res.ok || !data.config) throw new Error('Failed to reset defaults');
      setTargets(data.config.targets);
      setTestUser(data.config.testUser);
      setIsDefaultConfig(true);
      setConfigNotice({ type: 'ok', text: `Restored default ${automationName} targets.` });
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
    const res = await fetch(`${apiBase}/reports/${encodeURIComponent(runId)}`, {
      method: 'DELETE',
    });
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

  return (
    <div className="space-y-5">
      <StorageNoticeBanner storageMode={storageMode} />

      <div className="rounded-2xl border border-[#dfe7e3] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#e8f3ed] px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-[#0f5132]">
                Release &amp; Lead Sanity
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                <Lock className="h-3 w-3" />
                Isolated: reports/{automationId}/
              </span>
            </div>
            <h1 className="mt-2 text-xl font-bold text-[#112219] sm:text-2xl">
              {automationName}
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-[#5a6d63]">{description}</p>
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
                Run Sanity Check ({targets.length} checks)
              </button>
            )}
          </div>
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
            Target Checks ({targets.length})
          </button>
        </div>
      </div>

      {activeTab === 'report' &&
        (selectedReport ? (
          <DeploymentSanityReportView
            report={selectedReport}
            showTrackingChecks={automationId !== 'deployment-sanity-check-pp-pages'}
            showPayloadAndApi={automationId !== 'deployment-sanity-check-pp-pages'}
          />
        ) : (
          <div className="rounded-2xl border border-[#dfe7e3] bg-white p-10 text-center">
            <p className="text-sm text-[#5a6d63]">
              No {automationName} reports saved yet. Click{' '}
              <strong>Run Sanity Check</strong> above to run your first cloud check.
            </p>
          </div>
        ))}

      {activeTab === 'history' && (
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-5 shadow-xs">
          <h2 className="text-base font-bold text-[#112219]">
            {automationName} Report History
          </h2>
          {reports.length === 0 ? (
            <p className="mt-4 text-sm text-[#5a6d63]">No reports saved yet.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {reports.map((item) => {
                const exportBase = `${apiBase}/reports/${encodeURIComponent(item.runId)}/export`;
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
                Sanity Check Targets &amp; Test Lead Data
              </h2>
              <p className="text-xs text-[#5a6d63]">
                {isDefaultConfig ? 'Using default targets' : 'Using custom saved configuration'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  setTargets((prev) => [
                    ...prev,
                    {
                      id: `form-${prev.length + 1}`,
                      suite: 'Forms',
                      name: 'New Form Check',
                      url: 'https://www.godrejproperties.com/',
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] hover:bg-[#f2f6f4]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Check
              </button>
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

          <div className="space-y-2.5">
            {targets.map((target, idx) => (
              <div
                key={`${target.id}-${idx}`}
                className="grid grid-cols-1 gap-2 rounded-xl border border-[#e3ebe7] bg-[#f9fcfa] p-3 md:grid-cols-12"
              >
                <select
                  value={target.suite}
                  onChange={(e) => {
                    const suite = e.target.value === 'GTM' ? 'GTM' : 'Forms';
                    setTargets((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, suite } : item))
                    );
                  }}
                  className="rounded-lg border border-[#d4e0da] bg-white px-2.5 py-2 text-xs font-semibold md:col-span-2"
                >
                  <option value="GTM">GTM</option>
                  <option value="Forms">Forms</option>
                </select>
                <input
                  type="text"
                  value={target.name}
                  placeholder="Check name"
                  onChange={(e) =>
                    setTargets((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item))
                    )
                  }
                  className="rounded-lg border border-[#d4e0da] bg-white px-2.5 py-2 text-xs md:col-span-3"
                />
                <input
                  type="url"
                  value={target.url}
                  placeholder="https://www.godrejproperties.com/..."
                  onChange={(e) =>
                    setTargets((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, url: e.target.value } : item))
                    )
                  }
                  className="rounded-lg border border-[#d4e0da] bg-white px-2.5 py-2 text-xs md:col-span-5"
                />
                <div className="flex items-center justify-end gap-2 md:col-span-2">
                  <button
                    type="button"
                    onClick={() => setTargets((prev) => prev.filter((_, i) => i !== idx))}
                    className="rounded-lg border border-rose-200 px-2.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-[#ebf1ee] pt-4">
            <h3 className="mb-3 text-sm font-bold text-[#112219]">Test User Payload</h3>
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
                Default Property
                <input
                  type="text"
                  value={testUser.property || ''}
                  onChange={(e) => setTestUser((u) => ({ ...u, property: e.target.value }))}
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
