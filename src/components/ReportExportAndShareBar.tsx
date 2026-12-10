'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Loader2,
  MessageCircle,
  Send,
  Share2,
  Square,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { AutomationExportFormat, AutomationSummaryMetric } from '../lib/automations/types';

export interface ShareableReportMeta {
  automationId: string;
  automationName: string;
  runId: string;
  runDateTimeIst: string;
  status: string;
  totalItems: number;
  metrics: AutomationSummaryMetric[];
}

const FORMAT_OPTIONS: Array<{
  id: AutomationExportFormat;
  label: string;
  ext: string;
  hint: string;
  mimeType: string;
}> = [
  {
    id: 'xlsx',
    label: 'Excel Workbook',
    ext: '.xlsx',
    hint: 'Formatted multi-column spreadsheet',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  {
    id: 'html',
    label: 'HTML Report',
    ext: '.html',
    hint: 'Standalone interactive web report',
    mimeType: 'text/html',
  },
  {
    id: 'csv',
    label: 'CSV Data',
    ext: '.csv',
    hint: 'Plain spreadsheet-compatible table',
    mimeType: 'text/csv',
  },
  {
    id: 'json',
    label: 'JSON Data',
    ext: '.json',
    hint: 'Complete raw structured report',
    mimeType: 'application/json',
  },
];

const TEAMS_WEBHOOK_STORAGE_KEY = 'gpl_teams_webhook_url';

function parseFilename(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const match = /filename="?([^"]+)"?/i.exec(disposition);
  return match?.[1] || fallback;
}

export function ReportExportAndShareBar({ report }: { report: ShareableReportMeta }) {
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedFormats, setSelectedFormats] = useState<AutomationExportFormat[]>(['xlsx', 'html']);
  const [note, setNote] = useState('');
  const [shareToken, setShareToken] = useState<string>('');
  const [loadingToken, setLoadingToken] = useState(false);
  const [copied, setCopied] = useState(false);
  const [attachingFiles, setAttachingFiles] = useState(false);
  const [showWebhookBox, setShowWebhookBox] = useState(false);
  const [teamsWebhookUrl, setTeamsWebhookUrl] = useState('');
  const [postingWebhook, setPostingWebhook] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(
    null
  );

  const exportBase = `/api/automations/${encodeURIComponent(
    report.automationId
  )}/reports/${encodeURIComponent(report.runId)}/export`;

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(TEAMS_WEBHOOK_STORAGE_KEY);
      if (saved) setTeamsWebhookUrl(saved);
    } catch {
      // Ignore storage access failures
    }
  }, []);

  const fetchShareToken = useCallback(async () => {
    setLoadingToken(true);
    try {
      const res = await fetch(
        `/api/automations/${encodeURIComponent(report.automationId)}/reports/${encodeURIComponent(
          report.runId
        )}/share`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ formats: ['xlsx', 'html', 'csv', 'json'] }),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as { shareToken?: string };
        if (data.shareToken) {
          setShareToken(data.shareToken);
        }
      }
    } catch {
      // Fallback to direct authenticated export URLs if token fetch fails
    } finally {
      setLoadingToken(false);
    }
  }, [report.automationId, report.runId]);

  useEffect(() => {
    if (!modalOpen) return;
    setFeedback(null);
    setCopied(false);
    void fetchShareToken();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, fetchShareToken]);

  function toggleFormat(format: AutomationExportFormat) {
    setSelectedFormats((prev) =>
      prev.includes(format) ? prev.filter((item) => item !== format) : [...prev, format]
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const selectedLinks = useMemo(() => {
    return selectedFormats.map((format) => {
      const tokenQuery = shareToken ? `&shareToken=${encodeURIComponent(shareToken)}` : '';
      return {
        format,
        url: `${origin}${exportBase}?format=${format}${tokenQuery}`,
      };
    });
  }, [selectedFormats, shareToken, origin, exportBase]);

  const reportPageUrl = useMemo(() => {
    return `${origin}/automations/${encodeURIComponent(report.automationId)}?runId=${encodeURIComponent(
      report.runId
    )}`;
  }, [origin, report.automationId, report.runId]);

  const shareText = useMemo(() => {
    const metricsSummary = report.metrics.map((m) => `• ${m.label}: ${m.value}`).join('\n');
    const filesSection = selectedLinks
      .map((item) => `• ${item.format.toUpperCase()} File: ${item.url}`)
      .join('\n');
    const noteLine = note.trim() ? `\nNote: ${note.trim()}\n` : '';

    return [
      `*${report.automationName} Report*`,
      `Run: ${report.runDateTimeIst}`,
      `Run ID: ${report.runId}`,
      metricsSummary,
      noteLine.trimEnd(),
      selectedLinks.length > 0 ? `Download Selected Reports:\n${filesSection}` : '',
      `Dashboard: ${reportPageUrl}`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }, [report, selectedLinks, note, reportPageUrl]);

  const whatsappUrl = useMemo(() => {
    return `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  }, [shareText]);

  const teamsShareUrl = useMemo(() => {
    const primaryUrl = selectedLinks[0]?.url || reportPageUrl;
    const teamsText = shareText.replace(/\*/g, '');
    return `https://teams.microsoft.com/share?href=${encodeURIComponent(
      primaryUrl
    )}&msgText=${encodeURIComponent(teamsText)}`;
  }, [selectedLinks, reportPageUrl, shareText]);

  const canUseWebShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function handleCopyMessage() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setFeedback({ type: 'ok', text: 'Report summary & selected download links copied.' });
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setFeedback({ type: 'err', text: 'Unable to copy to clipboard from this browser.' });
    }
  }

  function handleDownloadSelected() {
    if (selectedFormats.length === 0) return;
    selectedFormats.forEach((format, index) => {
      setTimeout(() => {
        const anchor = document.createElement('a');
        anchor.href = `${exportBase}?format=${format}`;
        anchor.download = `${report.automationId}-${report.runId}.${format}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      }, index * 220);
    });
    setFeedback({
      type: 'ok',
      text: `Downloading ${selectedFormats.length} selected file(s): ${selectedFormats
        .map((f) => `.${f}`)
        .join(', ')}.`,
    });
  }

  async function handleDeviceFileShare() {
    if (selectedFormats.length === 0) return;
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      setFeedback({
        type: 'info',
        text: 'Direct file attachment is not supported in this browser. Use WhatsApp / Microsoft Teams buttons or Download Selected Files.',
      });
      return;
    }

    setAttachingFiles(true);
    setFeedback(null);
    try {
      const files = await Promise.all(
        selectedFormats.map(async (format) => {
          const meta = FORMAT_OPTIONS.find((opt) => opt.id === format);
          const res = await fetch(`${exportBase}?format=${format}`, { cache: 'no-store' });
          if (!res.ok) {
            throw new Error(`Failed to prepare .${format} report`);
          }
          const blob = await res.blob();
          const filename = parseFilename(
            res.headers.get('content-disposition'),
            `${report.automationId}-${report.runId}.${format}`
          );
          return new File([blob], filename, { type: meta?.mimeType || blob.type });
        })
      );

      if (typeof navigator.canShare === 'function' && !navigator.canShare({ files })) {
        setFeedback({
          type: 'info',
          text: 'This browser only supports link sharing (not raw .xlsx/.html file attachments). Use WhatsApp / Teams buttons or Download Selected Files to attach manually.',
        });
        return;
      }

      await navigator.share({
        title: `${report.automationName} Report (${report.runDateTimeIst})`,
        text: shareText.replace(/\*/g, ''),
        files,
      });
      setFeedback({ type: 'ok', text: `Shared ${files.length} file(s) successfully.` });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Device file share failed. Try the WhatsApp / Teams buttons or Download Selected Files.',
      });
    } finally {
      setAttachingFiles(false);
    }
  }

  async function handlePostTeamsWebhook() {
    const trimmed = teamsWebhookUrl.trim();
    if (!trimmed) {
      setFeedback({ type: 'err', text: 'Enter a Microsoft Teams Webhook URL first.' });
      return;
    }
    if (selectedFormats.length === 0) {
      setFeedback({ type: 'err', text: 'Select at least one report file format.' });
      return;
    }

    setPostingWebhook(true);
    setFeedback(null);
    try {
      try {
        window.localStorage.setItem(TEAMS_WEBHOOK_STORAGE_KEY, trimmed);
      } catch {
        // Ignore storage write errors
      }

      const res = await fetch(
        `/api/automations/${encodeURIComponent(report.automationId)}/reports/${encodeURIComponent(
          report.runId
        )}/share`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            formats: selectedFormats,
            teamsWebhookUrl: trimmed,
            note: note.trim(),
          }),
        }
      );

      const data = (await res.json().catch(() => ({}))) as { error?: string; shareToken?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to post to Microsoft Teams webhook');
      }
      if (data.shareToken) {
        setShareToken(data.shareToken);
      }
      setFeedback({
        type: 'ok',
        text: `Posted report summary & ${selectedFormats.length} download link(s) to Microsoft Teams channel.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to send to Teams webhook',
      });
    } finally {
      setPostingWebhook(false);
    }
  }

  const noFormatSelected = selectedFormats.length === 0;

  return (
    <>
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
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#198754]/40 bg-[#e8f3ed] px-3.5 py-2 text-xs font-semibold text-[#0f5132] transition hover:bg-[#d8ece1]"
        >
          <Share2 className="h-4 w-4" />
          Share
        </button>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#dfe7e3] bg-white p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#ebf1ee] pb-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0f5132]">
                  <Share2 className="h-3.5 w-3.5" />
                  Share Report
                </div>
                <h3 className="mt-1 text-lg font-bold text-[#112219]">{report.automationName}</h3>
                <p className="text-xs text-[#5a6d63]">
                  Run: {report.runDateTimeIst} • ID: <span className="font-mono">{report.runId}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-[#5a6d63] hover:bg-[#eef4f1]"
                aria-label="Close share dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* File Format Checkboxes */}
            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[#465b50]">
                  Select Report Files to Share ({selectedFormats.length} selected)
                </span>
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setSelectedFormats(['xlsx', 'html', 'csv', 'json'])}
                    className="text-[#0f5132] hover:underline"
                  >
                    Select all
                  </button>
                  <span className="text-[#cbd7d0]">|</span>
                  <button
                    type="button"
                    onClick={() => setSelectedFormats([])}
                    className="text-[#5a6d63] hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {FORMAT_OPTIONS.map((option) => {
                  const checked = selectedFormats.includes(option.id);
                  return (
                    <label
                      key={option.id}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                        checked
                          ? 'border-[#0f5132] bg-[#f2f8f5]'
                          : 'border-[#dce5e0] bg-white hover:bg-[#f9fcfa]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFormat(option.id)}
                        className="sr-only"
                      />
                      <span className="mt-0.5 text-[#0f5132]">
                        {checked ? (
                          <CheckSquare className="h-4 w-4" />
                        ) : (
                          <Square className="h-4 w-4 text-[#8aa094]" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-[#112219]">
                          {option.label}{' '}
                          <span className="font-mono text-[11px] text-[#0f5132]">({option.ext})</span>
                        </span>
                        <span className="block text-[11px] text-[#5a6d63]">{option.hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {noFormatSelected && (
                <p className="mt-2 text-xs font-medium text-rose-700">
                  Please check at least one report file format to share.
                </p>
              )}
            </div>

            {/* Optional Note */}
            <div className="mt-4">
              <label className="block text-xs font-bold uppercase tracking-wider text-[#465b50]">
                Optional Message Note
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Go-live sanity check completed — please review"
                  className="mt-1.5 w-full rounded-xl border border-[#d4e0da] bg-[#f9fcfa] px-3 py-2 text-xs font-normal text-[#112219] outline-none focus:border-[#0f5132] focus:bg-white"
                />
              </label>
            </div>

            {/* Message Preview */}
            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#5a6d63]">
                <span>Share Preview</span>
                {loadingToken && (
                  <span className="inline-flex items-center gap-1 font-normal lowercase">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    preparing secure links...
                  </span>
                )}
              </div>
              <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-[#e3ebe7] bg-[#f8fbf9] p-3 font-mono text-[11px] text-[#243b2f]">
                {shareText}
              </pre>
            </div>

            {/* Primary Channel Actions: WhatsApp & Microsoft Teams */}
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <a
                href={noFormatSelected ? undefined : whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (noFormatSelected) e.preventDefault();
                }}
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-xs transition ${
                  noFormatSelected
                    ? 'cursor-not-allowed bg-slate-300'
                    : 'bg-[#128C7E] hover:bg-[#0e7367]'
                }`}
              >
                <MessageCircle className="h-4 w-4" />
                Share on WhatsApp
                <ExternalLink className="h-3.5 w-3.5 opacity-80" />
              </a>

              <a
                href={noFormatSelected ? undefined : teamsShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (noFormatSelected) e.preventDefault();
                }}
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-xs transition ${
                  noFormatSelected
                    ? 'cursor-not-allowed bg-slate-300'
                    : 'bg-[#464EB8] hover:bg-[#383fa0]'
                }`}
              >
                <Users className="h-4 w-4" />
                Share on Microsoft Teams
                <ExternalLink className="h-3.5 w-3.5 opacity-80" />
              </a>
            </div>

            {/* File Attachment / Download / Copy Utilities */}
            <div className="mt-3 flex flex-wrap gap-2">
              {canUseWebShare && (
                <button
                  type="button"
                  onClick={handleDeviceFileShare}
                  disabled={noFormatSelected || attachingFiles}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-[#f7fbf9] px-3 py-2 text-xs font-semibold text-[#183829] transition hover:bg-[#eaf3ee] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {attachingFiles ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  Attach Files (Device Share)
                </button>
              )}

              <button
                type="button"
                onClick={handleDownloadSelected}
                disabled={noFormatSelected}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] transition hover:bg-[#f2f6f4] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Download Selected ({selectedFormats.length})
              </button>

              <button
                type="button"
                onClick={handleCopyMessage}
                disabled={noFormatSelected}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#cfe0d7] bg-white px-3 py-2 text-xs font-semibold text-[#183829] transition hover:bg-[#f2f6f4] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copied ? 'Copied' : 'Copy Summary & Links'}
              </button>

              <button
                type="button"
                onClick={() => setShowWebhookBox((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#d8e3dd] bg-white px-3 py-2 text-xs font-semibold text-[#465b50] transition hover:bg-[#f2f6f4]"
              >
                <Send className="h-3.5 w-3.5" />
                {showWebhookBox ? 'Hide Teams Webhook' : 'Teams Channel Webhook'}
              </button>
            </div>

            {/* Optional Microsoft Teams Channel Webhook */}
            {showWebhookBox && (
              <div className="mt-3 rounded-xl border border-[#dfe7e3] bg-[#f8fbf9] p-3">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#465b50]">
                  Microsoft Teams / Power Automate Webhook URL
                  <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="url"
                      value={teamsWebhookUrl}
                      onChange={(e) => setTeamsWebhookUrl(e.target.value)}
                      placeholder="https://...webhook.office.com/... or ...logic.azure.com/..."
                      className="flex-1 rounded-lg border border-[#d4e0da] bg-white px-3 py-2 text-xs font-normal text-[#112219] outline-none focus:border-[#464EB8]"
                    />
                    <button
                      type="button"
                      onClick={handlePostTeamsWebhook}
                      disabled={noFormatSelected || postingWebhook}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#464EB8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#383fa0] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {postingWebhook ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Post to Channel
                    </button>
                  </div>
                </label>
              </div>
            )}

            {feedback && (
              <div
                className={`mt-3 rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800'
                    : feedback.type === 'err'
                    ? 'bg-rose-50 text-rose-800'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {feedback.text}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
