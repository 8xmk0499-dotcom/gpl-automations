import crypto from 'crypto';
import { BrowserContext, Page, Response } from 'playwright-core';
import { createMonotypeBrowserContext, launchMonotypeBrowser } from './browser';
import { MonotypePageResult } from './types';

export function generateBustedToken(): string {
  return crypto.randomBytes(4).toString('hex');
}

export function generateBustedUrl(url: string, token: string = generateBustedToken()): string {
  try {
    const parsed = new URL(url.trim());
    parsed.searchParams.set('busted', token);
    return parsed.toString();
  } catch {
    const separator = url.includes('?') ? '&' : '?';
    return `${url.trim()}${separator}busted=${token}`;
  }
}

interface HttpStatusCheckResult {
  statusCode: number;
  is200: boolean;
  formattedOutput: string;
}

function checkHttpStatus(response: Response | null): HttpStatusCheckResult {
  if (!response) {
    return {
      statusCode: 0,
      is200: false,
      formattedOutput: '0 (Failed - No Response)',
    };
  }

  const code = response.status();
  const is200 = code === 200;

  return {
    statusCode: code,
    is200,
    formattedOutput: is200 ? '200 (Passed)' : `${code} (Failed)`,
  };
}

interface PasswordCheckResult {
  status: 'Yes' | 'NO';
  details: string;
}

async function checkPasswordProtection(
  page: Page,
  response: Response | null,
  dialogDetected: boolean,
  dialogMessage: string
): Promise<PasswordCheckResult> {
  if (dialogDetected) {
    return {
      status: 'Yes',
      details: `Enter Password popup dialog detected: "${dialogMessage || 'Enter password to view this page'}"`,
    };
  }

  if (response && response.status() === 401) {
    return {
      status: 'Yes',
      details: 'HTTP 401 Unauthorized (Password / Auth challenge requested)',
    };
  }

  try {
    const domProtection = await page.evaluate(() => {
      const bodyText = (document.body ? document.body.innerText : '').toLowerCase();

      const isGplAccessDenied =
        bodyText.includes('access denied') &&
        (bodyText.includes('you have exceeded the maximum number of attempts') ||
          bodyText.includes('attempts left') ||
          bodyText.includes('enter password'));

      const hasAccessDeniedHeading = Array.from(document.querySelectorAll('h1, h2, h3, p')).some(
        (el) => {
          const text = (el.textContent || '').trim().toLowerCase();
          return text === 'access denied' || text.includes('access denied');
        }
      );

      const hasPasswordPromptText =
        bodyText.includes('enter password to view this page') ||
        bodyText.includes('enter password to access') ||
        bodyText.includes('page is password protected') ||
        bodyText.includes('this site is password protected');

      const passwordInputs = document.querySelectorAll('input[type="password"]');
      const hasPasswordInput =
        passwordInputs.length > 0 &&
        (bodyText.includes('password') ||
          bodyText.includes('protected') ||
          bodyText.includes('enter code'));

      return {
        isProtected:
          isGplAccessDenied ||
          (hasAccessDeniedHeading && isGplAccessDenied) ||
          hasPasswordPromptText ||
          hasPasswordInput,
        reason: isGplAccessDenied
          ? 'Access denied: You have exceeded the maximum number of attempts'
          : hasPasswordPromptText
          ? 'Enter password text visible on page'
          : hasPasswordInput
          ? 'Password input field gate found'
          : '',
      };
    });

    if (domProtection.isProtected) {
      return {
        status: 'Yes',
        details: domProtection.reason || 'Access Denied / Password protection visible on page',
      };
    }
  } catch {
    // Ignore evaluation errors on closed/failed pages
  }

  return {
    status: 'NO',
    details: 'Page is not password protected',
  };
}

interface MonotypeFontCheckResult {
  status: 'Passed' | 'Failed';
  fontsDetected: string[];
  matchedFont?: string;
  invalidFontsDetected?: string[];
  details: string;
}

async function checkMonotypeFont(page: Page): Promise<MonotypeFontCheckResult> {
  try {
    const fontAudit = await page.evaluate(() => {
      try {
        if (typeof (window as unknown as { __name?: unknown }).__name === 'undefined') {
          (window as unknown as { __name: (t: unknown) => unknown }).__name = function (t: unknown) {
            return t;
          };
        }
      } catch {
        // Ignore
      }

      const validTargetNames = [
        'gi sans',
        'gisans',
        'gi-sans',
        'gi sans display',
        'gisansdisplay',
        'gi sans text',
        'gisanstext',
      ];

      function isFontValid(fontName: string): boolean {
        if (!fontName) return false;
        const lower = fontName.toLowerCase();
        for (let i = 0; i < validTargetNames.length; i++) {
          const t = validTargetNames[i];
          if (
            lower === t ||
            lower.indexOf('gi sans') === 0 ||
            lower.indexOf('gisans') === 0 ||
            lower.indexOf('gi-sans') === 0
          ) {
            return true;
          }
        }
        return false;
      }

      const validFonts = new Set<string>();
      const invalidFontsMap = new Map<string, { tag: string; sample: string }>();
      const allFontsDetected = new Set<string>();

      const htmlStyle = window.getComputedStyle(document.documentElement);
      const htmlRawFont = htmlStyle.fontFamily || '';
      const htmlPrimaryFont = htmlRawFont.split(',')[0].replace(/['"]/g, '').trim();
      if (htmlPrimaryFont) {
        allFontsDetected.add(htmlPrimaryFont);
        if (isFontValid(htmlPrimaryFont)) {
          validFonts.add(htmlPrimaryFont);
        } else {
          invalidFontsMap.set(htmlPrimaryFont, {
            tag: 'html (Right panel / root)',
            sample: 'Right panel gutter & root typography',
          });
        }
      }

      if (document.body) {
        const bodyStyle = window.getComputedStyle(document.body);
        const bodyRawFont = bodyStyle.fontFamily || '';
        const bodyPrimaryFont = bodyRawFont.split(',')[0].replace(/['"]/g, '').trim();
        if (bodyPrimaryFont) {
          allFontsDetected.add(bodyPrimaryFont);
          if (isFontValid(bodyPrimaryFont)) {
            validFonts.add(bodyPrimaryFont);
          } else if (!invalidFontsMap.has(bodyPrimaryFont)) {
            invalidFontsMap.set(bodyPrimaryFont, {
              tag: 'body',
              sample: 'Global body typography',
            });
          }
        }
      }

      const vpWidth = window.innerWidth;
      const allElements = Array.from(document.querySelectorAll('*')) as HTMLElement[];

      for (const el of allElements) {
        if (!el || typeof el.getBoundingClientRect !== 'function') continue;
        const rect = el.getBoundingClientRect();
        if (rect.right >= vpWidth - 60 && rect.width > 0 && rect.height > 0) {
          const style = window.getComputedStyle(el);
          if (style.display !== 'none' && style.visibility !== 'hidden') {
            const raw = style.fontFamily || '';
            const primary = raw.split(',')[0].replace(/['"]/g, '').trim();
            if (primary) {
              allFontsDetected.add(primary);
              const lower = primary.toLowerCase();
              const isIcon =
                lower.includes('icon') || lower.includes('awesome') || lower.includes('glyph');
              if (!isIcon) {
                if (isFontValid(primary)) {
                  validFonts.add(primary);
                } else if (!invalidFontsMap.has(primary)) {
                  const tagDesc = el.id
                    ? `${el.tagName.toLowerCase()}#${el.id}`
                    : el.tagName.toLowerCase();
                  invalidFontsMap.set(primary, {
                    tag: `${tagDesc} (Right panel)`,
                    sample: (el.textContent || '').trim().substring(0, 35) || 'Right side panel',
                  });
                }
              }
            }
          }
        }
      }

      for (const el of allElements) {
        if (!el || typeof el.getBoundingClientRect !== 'function') continue;
        const isInteractiveInput = ['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT', 'OPTION'].includes(
          el.tagName
        );
        const inputVal =
          (el as HTMLInputElement).value || (el as HTMLInputElement).placeholder || '';
        const text = ((el.textContent || '') + ' ' + inputVal).trim();
        if (!text || text.length < 1) continue;

        const style = window.getComputedStyle(el);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          parseFloat(style.opacity || '1') <= 0.05
        ) {
          continue;
        }

        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) continue;

        const hasDirectText = Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && (n.textContent || '').trim().length > 0
        );
        if (!hasDirectText && !isInteractiveInput && el.children.length > 0) continue;

        const rawFont = style.fontFamily || '';
        if (!rawFont) continue;

        const primaryFont = rawFont.split(',')[0].replace(/['"]/g, '').trim();
        if (!primaryFont) continue;

        allFontsDetected.add(primaryFont);
        const primaryLower = primaryFont.toLowerCase();

        const isIconFont =
          primaryLower.includes('icon') ||
          primaryLower.includes('awesome') ||
          primaryLower.includes('glyph') ||
          primaryLower.includes('feather');
        if (isIconFont) continue;

        if (isFontValid(primaryFont)) {
          validFonts.add(primaryFont);
        } else if (!invalidFontsMap.has(primaryFont)) {
          invalidFontsMap.set(primaryFont, {
            tag: el.tagName.toLowerCase(),
            sample: text.length > 35 ? text.substring(0, 35) + '...' : text,
          });
        }
      }

      return {
        validFonts: Array.from(validFonts),
        invalidFonts: Array.from(invalidFontsMap.entries()).map(([font, data]) => ({
          font,
          tag: data.tag,
          sample: data.sample,
        })),
        allFontsDetected: Array.from(allFontsDetected),
      };
    });

    const sortedInvalidFonts = [...fontAudit.invalidFonts].sort((a, b) => {
      const aTimes =
        a.font.toLowerCase().includes('times') || a.font.toLowerCase().includes('roman') ? -1 : 1;
      const bTimes =
        b.font.toLowerCase().includes('times') || b.font.toLowerCase().includes('roman') ? -1 : 1;
      return aTimes - bTimes;
    });

    const invalidFontNames = sortedInvalidFonts.map((f) => f.font);

    if (invalidFontNames.length > 0) {
      const invalidSummary = sortedInvalidFonts
        .slice(0, 6)
        .map((f) => `${f.font} (<${f.tag}>: "${f.sample}")`)
        .join(', ');

      return {
        status: 'Failed',
        fontsDetected: fontAudit.allFontsDetected,
        invalidFontsDetected: invalidFontNames,
        matchedFont: fontAudit.validFonts[0] || undefined,
        details: `Failed: Unauthorized/mixed fonts visible on page/right panel: ${invalidSummary}. Valid fonts strictly required: Gisans, GI Sans, GI Sans Text, GI Sans Display.`,
      };
    }

    if (fontAudit.validFonts.length === 0) {
      return {
        status: 'Failed',
        fontsDetected: fontAudit.allFontsDetected,
        invalidFontsDetected: invalidFontNames,
        details:
          'Failed: Valid Monotype fonts (Gisans, GI Sans, GI Sans Text, GI Sans Display) not detected on visible page elements.',
      };
    }

    return {
      status: 'Passed',
      fontsDetected: fontAudit.allFontsDetected,
      matchedFont: fontAudit.validFonts.join(', '),
      details: `Passed: All visible page typography and panels strictly use valid Monotype fonts (${fontAudit.validFonts.join(', ')}).`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 'Failed',
      fontsDetected: [],
      details: `Font check error: ${message}`,
    };
  }
}

async function auditSinglePage(
  context: BrowserContext,
  targetUrl: string,
  srNo: number,
  timeoutMs: number = 22_000
): Promise<MonotypePageResult> {
  const page = await context.newPage();

  try {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      (window as unknown as { __name: (t: unknown) => unknown }).__name = function (target: unknown) {
        return target;
      };
    });

    let passwordPromptDetected = false;
    let passwordPromptMessage = '';

    page.on('dialog', async (dialog) => {
      const msg = dialog.message();
      const type = dialog.type();
      if (
        type === 'prompt' ||
        msg.toLowerCase().includes('password') ||
        msg.toLowerCase().includes('enter password')
      ) {
        passwordPromptDetected = true;
        passwordPromptMessage = msg;
        await dialog.accept('gpl@123').catch(() => {});
        return;
      }
      await dialog.dismiss().catch(() => {});
    });

    const bustedUrl = generateBustedUrl(targetUrl);
    const startTime = Date.now();
    let response: Response | null = null;
    let bustedLoaded = false;

    try {
      response = await page.goto(bustedUrl, {
        waitUntil: 'domcontentloaded',
        timeout: timeoutMs,
      });
      await page.waitForTimeout(1800);
      bustedLoaded = response !== null && response.status() < 400;
    } catch {
      bustedLoaded = false;
    }

    const loadTimeMs = Date.now() - startTime;
    const httpCheck = checkHttpStatus(response);
    const passwordCheck = await checkPasswordProtection(
      page,
      response,
      passwordPromptDetected,
      passwordPromptMessage
    );
    const monotypeCheck = await checkMonotypeFont(page);

    return {
      srNo,
      pageUrl: targetUrl,
      httpStatus: httpCheck.formattedOutput,
      httpStatusCode: httpCheck.statusCode,
      passwordProtection: passwordCheck.status,
      monotype: monotypeCheck.status,
      passwordDetails: passwordCheck.details,
      monotypeDetails: monotypeCheck.details,
      fontsDetected: monotypeCheck.fontsDetected,
      invalidFontsDetected: monotypeCheck.invalidFontsDetected,
      matchedFont: monotypeCheck.matchedFont,
      bustedUrl,
      bustedUrlLoaded: bustedLoaded,
      loadTimeMs,
      testedAt: new Date().toISOString(),
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Audit Error';
    return {
      srNo,
      pageUrl: targetUrl,
      httpStatus: '0 (Failed)',
      httpStatusCode: 0,
      passwordProtection: 'Yes',
      monotype: 'Failed',
      passwordDetails: message,
      monotypeDetails: message,
      bustedUrl: targetUrl,
      bustedUrlLoaded: false,
      loadTimeMs: 0,
      testedAt: new Date().toISOString(),
    };
  } finally {
    await page.close().catch(() => {});
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), items.length || 1);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

/**
 * Audits a batch of URLs using a shared Chromium browser instance with bounded concurrency.
 */
export async function checkMonotypeBatch(
  urls: string[],
  startSrNo: number = 1,
  options: { concurrency?: number; timeoutMs?: number } = {}
): Promise<MonotypePageResult[]> {
  const concurrency = options.concurrency ?? 3;
  const timeoutMs = options.timeoutMs ?? 22_000;

  const browser = await launchMonotypeBrowser();
  const context = await createMonotypeBrowserContext(browser);

  try {
    const results = await mapWithConcurrency(urls, concurrency, async (url, idx) => {
      return auditSinglePage(context, url, startSrNo + idx, timeoutMs);
    });
    return results.sort((a, b) => a.srNo - b.srNo);
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
