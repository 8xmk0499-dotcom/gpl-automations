'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Play,
  ArrowRight,
  FileArchive,
  CalendarClock,
  Layers,
  PlusCircle,
  Loader2,
  CheckCircle2,
  Lock,
} from 'lucide-react';
import {
  AutomationPublicInfo,
  SavedReportMeta,
  StorageMode,
} from '../lib/automations/types';
import { expandLeadFormTargets } from '../automations/lead-form-submission/targets';
import type { LeadFormSettings } from '../automations/lead-form-submission/types';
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
import { AutomationIcon } from './AutomationIcon';
import { StorageNoticeBanner } from './StorageBanner';

export interface DashboardAutomationCardData extends AutomationPublicInfo {
  reportCount: number;
  latestReport: SavedReportMeta | null;
  configuredItemCount: number;
}

interface DashboardClientProps {
  automations: DashboardAutomationCardData[];
  storageMode: StorageMode;
}

export function DashboardClient({
  automations: initialAutomations,
  storageMode,
}: DashboardClientProps) {
  const router = useRouter();
  const [automations, setAutomations] = useState(initialAutomations);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [runProgress, setRunProgress] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const totalReports = automations.reduce((sum, a) => sum + a.reportCount, 0);
  const latestOverall = automations
    .map((a) => a.latestReport)
    .filter((r): r is SavedReportMeta => r !== null)
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())[0];

  async function handleQuickRun(automationId: string) {
    if (runningId) return;
    setErrorMsg(null);
    setRunningId(automationId);
    setRunProgress('Loading saved configuration...');

    try {
      if (
        automationId === 'deployment-sanity-check' ||
        automationId === 'deployment-sanity-check-pp-pages' ||
        automationId === 'monthly-patching'
      ) {
        const cfgRes = await fetch(`/api/automations/${encodeURIComponent(automationId)}/config`, {
          cache: 'no-store',
        });
        if (!cfgRes.ok) throw new Error('Failed to load deployment sanity configuration');
        const cfgData = (await cfgRes.json()) as {
          config: {
            targets: Array<{
              id: string;
              suite: string;
              name: string;
              url: string;
              includeTrackingChecks?: boolean;
            }>;
            testUser: Record<string, unknown>;
          };
        };
        const targets = cfgData.config.targets || [];
        const testUser = cfgData.config.testUser;
        const startedAt = new Date().toISOString();
        const collected: unknown[] = [];

        const runSingleTarget = async (
          target: {
            id: string;
            suite: string;
            name: string;
            url: string;
            includeTrackingChecks?: boolean;
          },
          srNo: number
        ) => {
          const batchRes = await fetch(
            `/api/automations/${encodeURIComponent(automationId)}/run-batch`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                targets: [target],
                testUser,
                startSrNo: srNo,
              }),
            }
          );
          if (!batchRes.ok) {
            throw new Error(`Check ${srNo} (${target.name}) failed`);
          }
          const batchJson = (await batchRes.json()) as {
            results: Array<{ status?: string; httpStatus?: number; error?: string; details?: string }>;
          };
          return batchJson.results;
        };

        const cooldownController = createAkamaiCooldownController();

        for (let i = 0; i < targets.length; i++) {
          const target = targets[i];
          const srNo = i + 1;
          setRunProgress(`Running ${srNo}/${targets.length}: ${target.name}...`);

          let targetResults = await runSingleTarget(target, srNo);

          const targetAllowsCooldown =
            automationId === 'monthly-patching' && target.includeTrackingChecks !== true;

          if (targetAllowsCooldown && cooldownController.shouldPause(target.url, targetResults)) {
            const pauseMs = randomCooldownMs();
            await waitWithCountdown(pauseMs, (remainingMs) =>
              setRunProgress(
                `Akamai blocker detected on ${target.name} — cooling down ${formatCountdownMs(remainingMs)} before retrying...`
              )
            );
            setRunProgress(`Retrying ${srNo}/${targets.length}: ${target.name}...`);
            targetResults = await runSingleTarget(target, srNo);
            cooldownController.recordRetryResult(target.url, targetResults);
          }

          collected.push(...targetResults);

          if (
            automationId === 'deployment-sanity-check-pp-pages' &&
            shouldPauseAfterBatchIndex(i, targets.length, PP_BATCH_PAUSE_SIZE)
          ) {
            const batchPauseMs = randomCooldownMs(PP_BATCH_PAUSE_MIN_MS, PP_BATCH_PAUSE_MAX_MS);
            await waitWithCountdown(batchPauseMs, (remainingMs) =>
              setRunProgress(
                `Completed ${srNo}/${targets.length} URLs — pausing ${formatCountdownMs(remainingMs)} (8–11 min cooldown after 5 URLs) before next batch...`
              )
            );
          }
        }

        setRunProgress('Saving timestamped report...');
        const finalRes = await fetch(
          `/api/automations/${encodeURIComponent(automationId)}/finalize`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              results: collected,
              startedAt,
              targetsUsed: targets,
              triggeredBy: 'dashboard',
            }),
          }
        );
        if (!finalRes.ok) throw new Error('Failed to save final report');
        const finalJson = (await finalRes.json()) as { report: SavedReportMeta };

        setAutomations((prev) =>
          prev.map((a) =>
            a.id === automationId
              ? {
                  ...a,
                  reportCount: a.reportCount + 1,
                  latestReport: finalJson.report,
                }
              : a
          )
        );

        router.push(
          `/automations/${automationId}?runId=${encodeURIComponent(finalJson.report.runId)}`
        );
      } else if (automationId === 'lead-form-submission') {
        const cfgRes = await fetch(`/api/automations/${encodeURIComponent(automationId)}/config`, {
          cache: 'no-store',
        });
        if (!cfgRes.ok) throw new Error('Failed to load lead form configuration');
        const cfgData = (await cfgRes.json()) as {
          config: {
            urls: string[];
            settings: LeadFormSettings;
            testUser: Record<string, unknown>;
          };
        };
        const targets = expandLeadFormTargets(cfgData.config.urls || []);
        const settings = cfgData.config.settings;
        const testUser = cfgData.config.testUser;
        const startedAt = new Date().toISOString();
        const runSeed = Date.now();
        const collected: unknown[] = [];

        for (let i = 0; i < targets.length; i++) {
          const target = targets[i];
          setRunProgress(`Submitting ${i + 1}/${targets.length}: ${target.url}`);
          const batchRes = await fetch(
            `/api/automations/${encodeURIComponent(automationId)}/run-batch`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                targets: [target],
                testUser,
                settings,
                runSeed,
              }),
            }
          );
          if (!batchRes.ok) {
            throw new Error(`Target ${i + 1} (${target.url}) failed`);
          }
          const batchJson = (await batchRes.json()) as { results: unknown[] };
          collected.push(...batchJson.results);

          if (i < targets.length - 1 && settings?.betweenUrlDelaySeconds > 0) {
            setRunProgress(
              `Completed ${i + 1}/${targets.length}. Waiting ${settings.betweenUrlDelaySeconds}s...`
            );
            await new Promise((resolve) =>
              setTimeout(resolve, settings.betweenUrlDelaySeconds * 1000)
            );
          }
        }

        setRunProgress('Saving timestamped report...');
        const finalRes = await fetch(
          `/api/automations/${encodeURIComponent(automationId)}/finalize`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              results: collected,
              startedAt,
              urlsUsed: targets.map((t) => t.url),
              settingsUsed: settings,
              triggeredBy: 'dashboard',
            }),
          }
        );
        if (!finalRes.ok) throw new Error('Failed to save final report');
        const finalJson = (await finalRes.json()) as { report: SavedReportMeta };

        setAutomations((prev) =>
          prev.map((a) =>
            a.id === automationId
              ? {
                  ...a,
                  reportCount: a.reportCount + 1,
                  latestReport: finalJson.report,
                }
              : a
          )
        );

        router.push(
          `/automations/${automationId}?runId=${encodeURIComponent(finalJson.report.runId)}`
        );
      } else if (
        automationId === 'ssl-domain-expiry' ||
        automationId === 'monotype-page-analysis' ||
        automationId === 'landing-page-analysis' ||
        automationId === 'pp-go-live-check'
      ) {
        const cfgRes = await fetch(`/api/automations/${encodeURIComponent(automationId)}/config`, {
          cache: 'no-store',
        });
        if (!cfgRes.ok) throw new Error('Failed to load target URLs');
        const cfgData = (await cfgRes.json()) as {
          config: { urls: string[]; submitForms?: boolean };
        };
        const urls = cfgData.config.urls;
        const submitForms = cfgData.config.submitForms !== false;

        const startedAt = new Date().toISOString();
        const isGoLiveAudit =
          automationId === 'landing-page-analysis' || automationId === 'pp-go-live-check';
        const batchSize = isGoLiveAudit
          ? 1
          : automationId === 'monotype-page-analysis'
          ? 2
          : 15;
        const collected = [];

        for (let i = 0; i < urls.length; i += batchSize) {
          const batch = urls.slice(i, i + batchSize);
          const startSrNo = i + 1;
          const endSrNo = Math.min(urls.length, i + batch.length);
          setRunProgress(`Checking ${startSrNo}–${endSrNo} of ${urls.length} URLs...`);

          const batchRes = await fetch(
            `/api/automations/${encodeURIComponent(automationId)}/run-batch`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(
                automationId === 'ssl-domain-expiry'
                  ? { urls: batch, startSrNo, clearCache: i === 0 }
                  : isGoLiveAudit
                  ? { urls: batch, startSrNo, submitForms }
                  : { urls: batch, startSrNo }
              ),
            }
          );
          if (!batchRes.ok) {
            if (automationId === 'monotype-page-analysis' && batch.length > 1) {
              for (let j = 0; j < batch.length; j++) {
                const singleSrNo = startSrNo + j;
                setRunProgress(`Retrying ${singleSrNo} of ${urls.length} URLs...`);
                const singleRes = await fetch(
                  `/api/automations/${encodeURIComponent(automationId)}/run-batch`,
                  {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ urls: [batch[j]], startSrNo: singleSrNo }),
                  }
                );
                if (!singleRes.ok) throw new Error(`URL ${singleSrNo} failed`);
                const singleJson = (await singleRes.json()) as { results: unknown[] };
                collected.push(...singleJson.results);
              }
              continue;
            }
            throw new Error(`Batch ${startSrNo}-${endSrNo} failed`);
          }
          const batchJson = (await batchRes.json()) as { results: unknown[] };
          collected.push(...batchJson.results);
        }

        setRunProgress('Saving timestamped report...');
        const finalRes = await fetch(
          `/api/automations/${encodeURIComponent(automationId)}/finalize`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              isGoLiveAudit
                ? {
                    results: collected,
                    startedAt,
                    urlsUsed: urls,
                    submitForms,
                    triggeredBy: 'dashboard',
                  }
                : {
                    results: collected,
                    startedAt,
                    urlsUsed: urls,
                    triggeredBy: 'dashboard',
                  }
            ),
          }
        );
        if (!finalRes.ok) throw new Error('Failed to save final report');
        const finalJson = (await finalRes.json()) as { report: SavedReportMeta };

        setAutomations((prev) =>
          prev.map((a) =>
            a.id === automationId
              ? {
                  ...a,
                  reportCount: a.reportCount + 1,
                  latestReport: finalJson.report,
                }
              : a
          )
        );

        router.push(
          `/automations/${automationId}?runId=${encodeURIComponent(finalJson.report.runId)}`
        );
      } else {
        const res = await fetch(`/api/automations/${encodeURIComponent(automationId)}/run`, {
          method: 'POST',
        });
        if (!res.ok) throw new Error('Automation run failed');
        const data = (await res.json()) as { report: SavedReportMeta };
        router.push(
          `/automations/${automationId}?runId=${encodeURIComponent(data.report.runId)}`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Run failed');
    } finally {
      setRunningId(null);
      setRunProgress('');
    }
  }

  return (
    <div className="space-y-6">
      <StorageNoticeBanner storageMode={storageMode} />

      {/* Welcome Hero */}
      <div className="rounded-2xl bg-gradient-to-br from-[#0f5132] via-[#13643f] to-[#198754] p-5 text-white shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white/95 backdrop-blur-xs">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Cloud Ready • Accessible From Desktop &amp; Mobile
            </span>
            <h1 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
              GPL Automations
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-emerald-50/90">
              Run your Godrej Properties automations anytime from anywhere without your laptop.
              Every automation stores its own isolated, date-and-time stamped reports.
            </p>
          </div>

          <Link
            href="/reports"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[#0f5132] shadow-xs transition hover:bg-emerald-50"
          >
            <FileArchive className="h-4 w-4" />
            Browse Reports
          </Link>
        </div>
      </div>

      {/* Platform KPI Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#5a6d63]">
            <span>Active Automations</span>
            <Layers className="h-4 w-4 text-[#0f5132]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#112219]">{automations.length}</div>
          <p className="mt-0.5 text-xs text-[#5a6d63]">Extensible modular registry</p>
        </div>

        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#5a6d63]">
            <span>Saved Reports</span>
            <FileArchive className="h-4 w-4 text-[#0f5132]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#112219]">{totalReports}</div>
          <p className="mt-0.5 text-xs text-[#5a6d63]">Isolated per automation</p>
        </div>

        <div className="rounded-2xl border border-[#dfe7e3] bg-white p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#5a6d63]">
            <span>Last Execution</span>
            <CalendarClock className="h-4 w-4 text-[#0f5132]" />
          </div>
          <div className="mt-2 text-base font-bold text-[#112219] truncate">
            {latestOverall ? latestOverall.runDateTimeIst : 'Not run yet'}
          </div>
          <p className="mt-0.5 text-xs text-[#5a6d63] truncate">
            {latestOverall ? latestOverall.automationName : 'Click Run Now below'}
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      {/* Automations Grid */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#112219]">Your Automations</h2>
          <span className="text-xs font-medium text-[#5a6d63]">
            Each automation keeps separate reports
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {automations.map((auto) => {
            const isRunning = runningId === auto.id;

            return (
              <div
                key={auto.id}
                className="flex flex-col justify-between rounded-2xl border border-[#dfe7e3] bg-white p-5 shadow-xs transition hover:border-[#b9d0c4]"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e8f3ed] text-[#0f5132]">
                        <AutomationIcon icon={auto.icon} className="h-5 w-5" />
                      </div>
                      <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#0f5132]">
                          {auto.category}
                        </span>
                        <h3 className="text-lg font-bold text-[#112219]">{auto.name}</h3>
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                      Active
                    </span>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-[#5a6d63]">
                    {auto.description}
                  </p>

                  <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl bg-[#f7faf8] p-3 text-xs">
                    <div>
                      <div className="text-[#5a6d63]">Configured Targets</div>
                      <div className="mt-0.5 font-bold text-[#112219]">
                        {auto.configuredItemCount} URLs
                      </div>
                    </div>
                    <div>
                      <div className="text-[#5a6d63]">Isolated Report Vault</div>
                      <div className="mt-0.5 flex items-center gap-1 font-bold text-[#112219]">
                        <Lock className="h-3 w-3 text-[#0f5132]" />
                        {auto.reportCount} saved
                      </div>
                    </div>
                    <div className="col-span-2 border-t border-[#e5ede8] pt-2">
                      <div className="text-[#5a6d63]">Last Run Date &amp; Time</div>
                      <div className="mt-0.5 font-semibold text-[#112219]">
                        {auto.latestReport
                          ? auto.latestReport.runDateTimeIst
                          : 'No runs recorded yet'}
                      </div>
                    </div>
                  </div>

                  {auto.latestReport && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {auto.latestReport.metrics.map((m) => (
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
                  )}

                  {isRunning && (
                    <div className="mt-3 rounded-xl bg-[#eef7f2] px-3 py-2 text-xs font-semibold text-[#0f5132]">
                      {runProgress}
                    </div>
                  )}
                </div>

                <div className="mt-5 flex flex-col gap-2 border-t border-[#ebf1ee] pt-4 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => handleQuickRun(auto.id)}
                    disabled={Boolean(runningId)}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#0f5132] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0c4128] disabled:opacity-60"
                  >
                    {isRunning ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Running...
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-current" />
                        Run Now
                      </>
                    )}
                  </button>

                  <Link
                    href={`/automations/${auto.id}`}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-[#f8fbf9] px-4 py-2.5 text-sm font-semibold text-[#183829] transition hover:bg-[#eaf3ee]"
                  >
                    Open Workspace
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            );
          })}

          {/* Future Automations Architecture Card */}
          <div className="flex flex-col justify-between rounded-2xl border border-dashed border-[#c7d6ce] bg-white/70 p-5">
            <div>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#f1f6f3] text-[#0f5132]">
                <PlusCircle className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-lg font-bold text-[#112219]">
                Future Automations Ready
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#5a6d63]">
                This platform is built with a modular automation registry. When you add your next
                automation (e.g., Broken Links, Page Speed, Lead Form Checks, DNS Audit):
              </p>
              <ul className="mt-3 space-y-1.5 text-xs text-[#314b3d]">
                <li className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#198754]" />
                  Gets its own dedicated workspace &amp; Run button
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#198754]" />
                  Saves reports under its own isolated <code className="rounded bg-[#eef4f1] px-1">reports/&lt;automation-id&gt;/</code> path
                </li>
                <li className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#198754]" />
                  Reports never mix across different automations
                </li>
              </ul>
            </div>

            <div className="mt-5 rounded-xl bg-[#f4f8f6] p-3 text-xs text-[#4b6155]">
              Register new modules in{' '}
              <code className="font-mono font-semibold text-[#0f5132]">
                src/automations/registry.ts
              </code>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
