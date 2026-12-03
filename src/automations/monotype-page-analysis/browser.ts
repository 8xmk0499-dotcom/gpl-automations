import fs from 'fs';
import path from 'path';
import { Browser, BrowserContext, chromium as playwrightChromium } from 'playwright-core';

const DEFAULT_ARGS = [
  '--disable-blink-features=AutomationControlled',
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-infobars',
  '--disable-dev-shm-usage',
];

/**
 * Launches a headless Chromium instance compatible with both Vercel serverless (Linux)
 * via @sparticuz/chromium and local Windows/macOS development machines.
 */
export async function launchMonotypeBrowser(): Promise<Browser> {
  const customExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (customExecutable && fs.existsSync(customExecutable)) {
    return playwrightChromium.launch({
      executablePath: customExecutable,
      headless: true,
      args: DEFAULT_ARGS,
    });
  }

  const isServerlessLinux = Boolean(process.env.VERCEL) || process.platform === 'linux';

  if (isServerlessLinux) {
    const sparticuz = (await import('@sparticuz/chromium')).default;
    sparticuz.setGraphicsMode = false;

    const bundledBinDir = path.join(
      process.cwd(),
      'node_modules',
      '@sparticuz',
      'chromium',
      'bin'
    );
    const executablePath = fs.existsSync(bundledBinDir)
      ? await sparticuz.executablePath(bundledBinDir)
      : await sparticuz.executablePath();

    return playwrightChromium.launch({
      executablePath,
      headless: true,
      args: Array.from(new Set([...sparticuz.args, ...DEFAULT_ARGS])),
    });
  }

  // Local Windows/macOS development: try Playwright-managed Chromium first, then Chrome/Edge.
  const launchAttempts: Array<() => Promise<Browser>> = [
    () => playwrightChromium.launch({ headless: true, args: DEFAULT_ARGS }),
    () => playwrightChromium.launch({ channel: 'chrome', headless: true, args: DEFAULT_ARGS }),
    () => playwrightChromium.launch({ channel: 'msedge', headless: true, args: DEFAULT_ARGS }),
  ];

  let lastError: unknown;
  for (const attempt of launchAttempts) {
    try {
      return await attempt();
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to launch headless Chromium browser.');
}

export async function createMonotypeBrowserContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    viewport: { width: 1920, height: 1080 },
    locale: 'en-US',
    timezoneId: 'Asia/Kolkata',
    extraHTTPHeaders: {
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Ch-Ua': '"Chromium";v="131", "Not;A=Brand";v="24", "Google Chrome";v="131"',
      'Sec-Ch-Ua-Mobile': '?0',
      'Sec-Ch-Ua-Platform': '"Windows"',
      'Upgrade-Insecure-Requests': '1',
    },
  });
}
