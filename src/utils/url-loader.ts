import fs from 'fs';
import path from 'path';

export interface UrlConfigFile {
  urls: string[];
}

/**
 * Normalizes a raw URL string, defaulting to https:// when no scheme is provided.
 */
export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

/**
 * Loads target property page URLs from a JSON, TXT, or CSV file.
 * Defaults to `data/urls.json` unless `URLS_FILE` is set in the environment.
 */
export function loadTargetUrls(customPath?: string): string[] {
  const filePath = path.resolve(
    customPath || process.env.URLS_FILE || path.join(process.cwd(), 'data', 'urls.json')
  );

  if (!fs.existsSync(filePath)) {
    throw new Error(`Target URL file not found: ${filePath}`);
  }

  const ext = path.extname(filePath).toLowerCase();
  const content = fs.readFileSync(filePath, 'utf-8');
  let rawUrls: string[] = [];

  if (ext === '.json') {
    const parsed = JSON.parse(content) as UrlConfigFile | string[];
    rawUrls = Array.isArray(parsed) ? parsed : parsed.urls || [];
  } else if (ext === '.csv') {
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
    rawUrls = lines
      .map((line) => line.split(',')[0].replace(/^["']|["']$/g, '').trim())
      .filter((val) => val && !/^page\s*link|url$/i.test(val));
  } else {
    rawUrls = content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#'));
  }

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of rawUrls) {
    const normalized = normalizeUrl(item);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      unique.push(normalized);
    }
  }

  if (unique.length === 0) {
    throw new Error(`No valid URLs found in ${filePath}`);
  }

  return unique;
}
