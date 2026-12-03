import fs from 'fs';
import path from 'path';
import { chromium } from '@playwright/test';

const START_URL = process.env.GPL_BASE_URL || 'https://www.godrejproperties.com/';
const MAX_URLS = Number(process.env.MAX_DISCOVER_URLS || 25);

/**
 * Discovers live property / residential project links from godrejproperties.com
 * and saves them into data/urls.json for SSL & Domain expiry auditing.
 */
async function discoverPropertyUrls(): Promise<void> {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });
  const page = await context.newPage();

  console.log(`Navigating to ${START_URL} to discover property pages...`);
  await page.goto(START_URL, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await page.waitForTimeout(3000);

  const hrefs = await page.evaluate(() => {
    const anchors = Array.from(document.querySelectorAll('a[href]'));
    return anchors.map((a) => (a as HTMLAnchorElement).href).filter(Boolean);
  });

  await browser.close();

  const filtered = new Set<string>([START_URL]);
  for (const href of hrefs) {
    try {
      const parsed = new URL(href);
      if (!parsed.hostname.endsWith('godrejproperties.com')) continue;
      if (parsed.hash && parsed.pathname === '/') continue;
      if (/\.(pdf|jpg|jpeg|png|svg|webp|zip|mailto|tel)$/i.test(parsed.pathname)) continue;

      const cleanUrl = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') || parsed.origin;
      if (
        /\/(residential|commercial|projects?|mumbai|pune|bengaluru|ncr|hyderabad|chennai|kolkata|ahmedabad|nagpur|chandigarh|indore|sonipat|kochi|godrej-)/i.test(
          parsed.pathname
        )
      ) {
        filtered.add(cleanUrl);
      }
      if (filtered.size >= MAX_URLS) break;
    } catch {
      // Ignore malformed URLs
    }
  }

  const output = {
    urls: Array.from(filtered),
  };

  const outPath = path.join(process.cwd(), 'data', 'urls.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf-8');

  console.log(`Saved ${output.urls.length} URLs to ${outPath}`);
}

discoverPropertyUrls().catch((err) => {
  console.error('URL discovery failed:', err);
  process.exit(1);
});
