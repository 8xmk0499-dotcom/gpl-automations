import type { BrowserContext, Page } from 'playwright-core';
import type { PostSubmitOutcome } from './types';

function isPdfUrl(url: string): boolean {
  return /\.pdf(?:$|\?)/i.test(url);
}

function isThankYouUrl(url: string): boolean {
  return /thank[-_ ]?you|thankyou|thanks/i.test(url);
}

function classifyUrlOutcome(
  page: Page,
  nextUrl: string,
  newTabOpened: boolean
): PostSubmitOutcome {
  const type: PostSubmitOutcome['type'] = newTabOpened
    ? 'new-tab-brochure'
    : isThankYouUrl(nextUrl)
    ? 'thankyou-redirect'
    : isPdfUrl(nextUrl)
    ? 'same-tab-pdf'
    : 'other-page-redirect';

  return {
    type,
    page,
    url: nextUrl,
    newTabOpened,
  };
}

export async function waitForPostSubmitOutcome(
  page: Page,
  context: BrowserContext,
  originalUrl: string,
  timeoutMs = 15_000
): Promise<PostSubmitOutcome> {
  const startUrl = page.url() || originalUrl;

  const newTabPromise = context
    .waitForEvent('page', { timeout: timeoutMs })
    .then(async (newPage) => {
      await newPage
        .waitForLoadState('domcontentloaded', { timeout: timeoutMs })
        .catch(() => undefined);
      return classifyUrlOutcome(newPage, newPage.url(), true);
    });

  // Use Playwright's waitForURL so full-page form POST redirects (302 -> thankyou.php)
  // do not reject with "Execution context was destroyed".
  const sameTabUrlPromise = page
    .waitForURL((url) => url.href !== startUrl, {
      timeout: timeoutMs,
      waitUntil: 'domcontentloaded',
    })
    .then(() => classifyUrlOutcome(page, page.url(), false));

  return Promise.race([newTabPromise, sameTabUrlPromise]).catch(() => {
    const currentUrl = page.url() || originalUrl;
    if (currentUrl !== startUrl) {
      return classifyUrlOutcome(page, currentUrl, false);
    }
    return {
      type: 'no-outcome',
      page,
      url: currentUrl,
      newTabOpened: false,
    };
  });
}
