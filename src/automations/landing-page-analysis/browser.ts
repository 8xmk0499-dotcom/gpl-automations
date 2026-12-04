import { Browser, BrowserContext } from 'playwright-core';
import {
  createMonotypeBrowserContext,
  launchMonotypeBrowser,
} from '../monotype-page-analysis/browser';

export async function launchLandingPageBrowser(): Promise<Browser> {
  return launchMonotypeBrowser();
}

export async function createLandingPageBrowserContext(
  browser: Browser
): Promise<BrowserContext> {
  return createMonotypeBrowserContext(browser);
}
