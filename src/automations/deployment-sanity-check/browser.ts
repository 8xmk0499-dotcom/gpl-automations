import { Browser, BrowserContext } from 'playwright-core';
import {
  createMonotypeBrowserContext,
  launchMonotypeBrowser,
} from '../monotype-page-analysis/browser';

export async function launchDeploymentSanityBrowser(): Promise<Browser> {
  return launchMonotypeBrowser();
}

export async function createDeploymentSanityBrowserContext(
  browser: Browser
): Promise<BrowserContext> {
  return createMonotypeBrowserContext(browser);
}
