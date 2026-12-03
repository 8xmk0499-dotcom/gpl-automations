import fs from 'fs';
import path from 'path';
import { del, get, list, put } from '@vercel/blob';
import {
  SavedAutomationReport,
  SavedReportMeta,
  StorageMode,
} from '../automations/types';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;

function assertSafeId(value: string, label: string): string {
  if (!value || !SAFE_ID_REGEX.test(value)) {
    throw new Error(`Invalid ${label}: "${value}"`);
  }
  return value;
}

export function getStorageMode(): StorageMode {
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    return 'vercel-blob';
  }
  if (process.env.VERCEL) {
    return 'ephemeral-tmp';
  }
  return 'local-fs';
}

function getLocalBaseDir(): string {
  if (process.env.VERCEL) {
    return path.join('/tmp', 'gpl-automations');
  }
  return path.join(process.cwd(), 'storage');
}

function blobRunPath(automationId: string, runId: string): string {
  return `gpl-automations/reports/${automationId}/runs/${runId}.json`;
}

function blobMetaPath(automationId: string, runId: string): string {
  return `gpl-automations/reports/${automationId}/meta/${runId}.json`;
}

function blobMetaPrefix(automationId: string): string {
  return `gpl-automations/reports/${automationId}/meta/`;
}

function blobConfigPath(automationId: string): string {
  return `gpl-automations/configs/${automationId}/config.json`;
}

function localRunPath(automationId: string, runId: string): string {
  return path.join(getLocalBaseDir(), 'reports', automationId, 'runs', `${runId}.json`);
}

function localMetaPath(automationId: string, runId: string): string {
  return path.join(getLocalBaseDir(), 'reports', automationId, 'meta', `${runId}.json`);
}

function localMetaDir(automationId: string): string {
  return path.join(getLocalBaseDir(), 'reports', automationId, 'meta');
}

function localConfigPath(automationId: string): string {
  return path.join(getLocalBaseDir(), 'configs', automationId, 'config.json');
}

function getPreferredBlobAccess(): 'public' | 'private' {
  return process.env.BLOB_ACCESS === 'private' ? 'private' : 'public';
}

async function blobPutJson(pathname: string, data: unknown): Promise<void> {
  const payload = JSON.stringify(data);
  const preferred = getPreferredBlobAccess();
  try {
    await put(pathname, payload, {
      access: preferred,
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (preferred === 'public' && /access/i.test(msg)) {
      await put(pathname, payload, {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json',
      });
      return;
    }
    throw err;
  }
}

async function streamToText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
}

async function blobGetJson<T>(pathnameOrUrl: string): Promise<T | null> {
  const preferred = getPreferredBlobAccess();
  const tryOrder: Array<'public' | 'private'> =
    preferred === 'public' ? ['public', 'private'] : ['private', 'public'];

  for (const access of tryOrder) {
    try {
      const result = await get(pathnameOrUrl, { access, useCache: false });
      if (!result || result.statusCode !== 200 || !result.stream) {
        return null;
      }
      const text = await streamToText(result.stream);
      return JSON.parse(text) as T;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      const msg = err instanceof Error ? err.message : String(err);
      if (name === 'BlobNotFoundError' || /not found/i.test(msg)) {
        return null;
      }
      if (name === 'BlobAccessError' || /access/i.test(msg)) {
        continue;
      }
      throw err;
    }
  }
  return null;
}

function toMeta(report: SavedAutomationReport<unknown, Record<string, unknown>>): SavedReportMeta {
  return {
    version: report.version,
    runId: report.runId,
    automationId: report.automationId,
    automationName: report.automationName,
    startedAt: report.startedAt,
    completedAt: report.completedAt,
    runDateTimeIst: report.runDateTimeIst,
    durationMs: report.durationMs,
    status: report.status,
    triggeredBy: report.triggeredBy,
    totalItems: report.totalItems,
    metrics: report.metrics,
    summary: report.summary,
  };
}

/**
 * Saves a completed automation report strictly under its own automationId namespace.
 */
export async function saveAutomationReport<
  TResult,
  TSummary extends object
>(report: SavedAutomationReport<TResult, TSummary>): Promise<SavedReportMeta> {
  const automationId = assertSafeId(report.automationId, 'automationId');
  const runId = assertSafeId(report.runId, 'runId');
  const meta = toMeta(report as SavedAutomationReport<unknown, Record<string, unknown>>);
  const mode = getStorageMode();

  if (mode === 'vercel-blob') {
    await Promise.all([
      blobPutJson(blobRunPath(automationId, runId), report),
      blobPutJson(blobMetaPath(automationId, runId), meta),
    ]);
    return meta;
  }

  const runFile = localRunPath(automationId, runId);
  const metaFile = localMetaPath(automationId, runId);
  fs.mkdirSync(path.dirname(runFile), { recursive: true });
  fs.mkdirSync(path.dirname(metaFile), { recursive: true });
  fs.writeFileSync(runFile, JSON.stringify(report, null, 2), 'utf-8');
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2), 'utf-8');
  return meta;
}

/**
 * Lists saved report metadata ONLY for the given automationId, sorted newest first.
 */
export async function listAutomationReports(
  automationIdRaw: string,
  limit: number = 100
): Promise<SavedReportMeta[]> {
  const automationId = assertSafeId(automationIdRaw, 'automationId');
  const mode = getStorageMode();

  if (mode === 'vercel-blob') {
    const allBlobs = [];
    let cursor: string | undefined;
    do {
      const page = await list({
        prefix: blobMetaPrefix(automationId),
        limit: 1000,
        cursor,
      });
      allBlobs.push(...page.blobs);
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);

    // Sort newest uploaded first before fetching meta payloads
    allBlobs.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
    const sliced = allBlobs.slice(0, limit);

    const metas = await Promise.all(
      sliced.map(async (blob) => {
        try {
          const item = await blobGetJson<SavedReportMeta>(blob.pathname);
          if (item && item.automationId === automationId) {
            return item;
          }
          return null;
        } catch {
          return null;
        }
      })
    );

    return metas
      .filter((m): m is SavedReportMeta => m !== null)
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  }

  const dir = localMetaDir(automationId);
  if (!fs.existsSync(dir)) {
    return [];
  }

  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const items: SavedReportMeta[] = [];

  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(dir, file), 'utf-8');
      const parsed = JSON.parse(raw) as SavedReportMeta;
      if (parsed.automationId === automationId) {
        items.push(parsed);
      }
    } catch {
      // Skip malformed metadata file
    }
  }

  return items
    .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())
    .slice(0, limit);
}

/**
 * Fetches a full saved report, strictly enforcing that it belongs to the requested automationId.
 */
export async function getAutomationReport<
  TResult = unknown,
  TSummary extends object = Record<string, unknown>
>(
  automationIdRaw: string,
  runIdRaw: string
): Promise<SavedAutomationReport<TResult, TSummary> | null> {
  const automationId = assertSafeId(automationIdRaw, 'automationId');
  const runId = assertSafeId(runIdRaw, 'runId');
  const mode = getStorageMode();

  let parsed: SavedAutomationReport<TResult, TSummary> | null = null;
  if (mode === 'vercel-blob') {
    parsed = await blobGetJson<SavedAutomationReport<TResult, TSummary>>(
      blobRunPath(automationId, runId)
    );
  } else {
    const file = localRunPath(automationId, runId);
    if (fs.existsSync(file)) {
      parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as SavedAutomationReport<
        TResult,
        TSummary
      >;
    }
  }

  if (!parsed || parsed.automationId !== automationId || parsed.runId !== runId) {
    return null;
  }
  return parsed;
}

/**
 * Deletes a single saved report strictly within the given automationId namespace.
 */
export async function deleteAutomationReport(
  automationIdRaw: string,
  runIdRaw: string
): Promise<boolean> {
  const automationId = assertSafeId(automationIdRaw, 'automationId');
  const runId = assertSafeId(runIdRaw, 'runId');
  const mode = getStorageMode();

  if (mode === 'vercel-blob') {
    await del([blobRunPath(automationId, runId), blobMetaPath(automationId, runId)]);
    return true;
  }

  let deleted = false;
  for (const file of [localRunPath(automationId, runId), localMetaPath(automationId, runId)]) {
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
      deleted = true;
    }
  }
  return deleted;
}

/**
 * Saves automation-specific configuration (e.g., target URL list) isolated per automationId.
 */
export async function saveAutomationConfig<TConfig>(
  automationIdRaw: string,
  config: TConfig
): Promise<void> {
  const automationId = assertSafeId(automationIdRaw, 'automationId');
  const mode = getStorageMode();

  if (mode === 'vercel-blob') {
    await blobPutJson(blobConfigPath(automationId), config);
    return;
  }

  const file = localConfigPath(automationId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(config, null, 2), 'utf-8');
}

/**
 * Loads saved configuration for an automationId, or returns null if none saved yet.
 */
export async function loadAutomationConfig<TConfig>(
  automationIdRaw: string
): Promise<TConfig | null> {
  const automationId = assertSafeId(automationIdRaw, 'automationId');
  const mode = getStorageMode();

  if (mode === 'vercel-blob') {
    return blobGetJson<TConfig>(blobConfigPath(automationId));
  }

  const file = localConfigPath(automationId);
  if (!fs.existsSync(file)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(file, 'utf-8')) as TConfig;
}
