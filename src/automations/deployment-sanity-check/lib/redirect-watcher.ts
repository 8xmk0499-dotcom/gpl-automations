import type { BrowserContext, Page } from 'playwright-core';
import type { PostSubmitOutcome } from './types';

function isPdfUrl(url: string): boolean {
  return /\.pdf(?:$|\?)/i.test(url);
}

function isThankYouUrl(url: string): boolean {
  return /thank[-_ ]?you|thankyou|thanks/i.test(url);
}

export async function waitForPostSubmitOutcome(
  page: Page,
  context: BrowserContext,
  originalUrl: string,
  timeoutMs = 12_000
): Promise<PostSubmitOutcome> {
  const startUrl = page.url();

  const newTabPromise = context
    .waitForEvent('page', { timeout: timeoutMs })
    .then(async (newPage) => {
      await newPage
        .waitForLoadState('domcontentloaded', { timeout: timeoutMs })
        .catch(() => undefined);
      return {
        type: 'new-tab-brochure' as const,
        page: newPage,
        url: newPage.url(),
        newTabOpened: true,
      };
    });

  const sameTabPromise = page
    .waitForFunction((initialUrl) => window.location.href !== initialUrl, startUrl, {
      timeout: timeoutMs,
    })
    .then(() => {
      const nextUrl = page.url();
      const type: PostSubmitOutcome['type'] = isThankYouUrl(nextUrl)
        ? 'thankyou-redirect'
        : isPdfUrl(nextUrl)
        ? 'same-tab-pdf'
        : 'other-page-redirect';

      return {
        type,
        page,
        url: nextUrl,
        newTabOpened: false,
      };
    });

  return Promise.race([newTabPromise, sameTabPromise]).catch(() => ({
    type: 'no-outcome',
    page,
    url: page.url() || originalUrl,
    newTabOpened: false,
  }));
}
