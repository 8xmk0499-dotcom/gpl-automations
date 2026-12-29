import type { BrowserContext, Page } from 'playwright-core';
import defaultConfigJson from '../../../data/deployment-sanity-config.json';
import { formatIstDateTime } from '../../utils/date-format';
import {
  AKAMAI_COOLDOWN_MAX_MS,
  AKAMAI_COOLDOWN_MIN_MS,
  PP_BATCH_PAUSE_MAX_MS,
  PP_BATCH_PAUSE_MIN_MS,
  createAkamaiCooldownController,
  randomCooldownMs,
  shouldPauseAfterBatchIndex,
} from '../../lib/batch-pause';
import { createDeploymentSanityBrowserContext, launchDeploymentSanityBrowser } from './browser';
import { extractLeadId, extractSubId } from './lib/id-extractor';
import { LandingPage } from './lib/landing-page';
import { waitForEnquiryResponses } from './lib/network-capture';
import { formDataFromPayload, validateSubmittedPayload } from './lib/payload-validation';
import { waitForPostSubmitOutcome } from './lib/redirect-watcher';
import type { EntryPoint, FormFieldMap, TestUserPayload } from './lib/types';
import {
  acceptCookieConsentIfPresent,
  attachTrackingRequestCollector,
  checkMicrosoftClarity,
  checkSalesforceBeacon,
  ensureTrackingTagsLoaded,
} from './lib/tracking-checks';
import { appendCacheBuster } from './lib/url-helpers';
import type { DeploymentSanityResult, DeploymentSanityTarget } from './types';

const defaultLeadIdParams = ['sub_id', 'subid', 'subId', 'sub-id', 'id', 'lead_id', 'enquiry_id', 'enquiryId', 'Id'];

export interface DeploymentSanityBatchOptions {
  includeTrackingChecks?: boolean;
  includePayloadAndApiChecks?: boolean;
  cooldownOnAkamaiBlock?: boolean;
  akamaiCooldownRangeMs?: [number, number];
  pauseAfterEveryN?: number;
  batchPauseRangeMs?: [number, number];
}

type NavPostAttempt = {
  status: number;
  location: string;
};

function isThankYouPageUrl(url: string): boolean {
  return /thank[-_ ]?you|thankyou|thanks/i.test(url);
}

async function collectPageDomDiagnostic(
  page: Page
): Promise<{
  invalidSummary: string;
  errorText: string;
  thankText: string;
}> {
  return page
    .evaluate(() => {
      const isVisible = (el: Element): boolean => {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      };

      const invalidEls = Array.from(
        document.querySelectorAll('form input:invalid, form select:invalid, form textarea:invalid')
      ) as Array<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>;
      const invalidLabels = invalidEls
        .filter((el) => isVisible(el))
        .slice(0, 3)
        .map((el) => {
          const name = el.getAttribute('placeholder') || el.getAttribute('name') || el.type || 'field';
          const msg = el.validationMessage ? `: ${el.validationMessage}` : '';
          return `${name}${msg}`;
        });

      const errorSelectors = [
        '.error',
        '.text-danger',
        '.invalid-feedback',
        '.help-block',
        '.form-error',
        '.alert-danger',
        '[role="alert"]',
        '.wpcf7-response-output',
      ];
      let errorText = '';
      for (const sel of errorSelectors) {
        for (const el of Array.from(document.querySelectorAll(sel))) {
          if (!isVisible(el)) continue;
          const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt && txt.length >= 3 && txt.length <= 220) {
            errorText = txt;
            break;
          }
        }
        if (errorText) break;
      }

      let thankText = '';
      const thankMatches = Array.from(
        document.querySelectorAll('h1, h2, h3, h4, p, div, span, [role="status"]')
      );
      for (const el of thankMatches) {
        if (!isVisible(el) || el.children.length > 3) continue;
        const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (
          txt.length >= 8 &&
          txt.length <= 200 &&
          /thank\s*you|successfully\s+submitted|enquiry\s+has\s+been\s+submitted|contact\s+you\s+shortly/i.test(
            txt
          )
        ) {
          thankText = txt;
          break;
        }
      }

      return {
        invalidSummary: invalidLabels.join('; '),
        errorText,
        thankText,
      };
    })
    .catch(() => ({ invalidSummary: '', errorText: '', thankText: '' }));
}

async function diagnoseMissingSubIdReason(params: {
  page: Page;
  outcome: { type: string; url: string };
  candidateUrls: string[];
  navPosts: NavPostAttempt[];
  submitStillClickable: boolean;
}): Promise<string> {
  const { page, outcome, candidateUrls, navPosts, submitStillClickable } = params;

  const matchedThankYou = candidateUrls.find((u) => isThankYouPageUrl(u));
  if (matchedThankYou || outcome.type === 'thankyou-redirect') {
    const shownUrl = matchedThankYou || outcome.url || page.url();
    return `Redirected to thank-you page (${shownUrl}), but the sub_id query parameter was missing or empty.`;
  }

  if (
    outcome.type === 'other-page-redirect' ||
    outcome.type === 'same-tab-pdf' ||
    outcome.type === 'new-tab-brochure'
  ) {
    return `Navigated to ${outcome.url || page.url()} (${outcome.type}) instead of a thank-you page with sub_id.`;
  }

  const domDiag = await collectPageDomDiagnostic(page);
  const lastPost = navPosts[navPosts.length - 1];

  if (lastPost) {
    if (lastPost.status >= 400) {
      return `Form submission POST returned HTTP ${lastPost.status} and did not redirect to a thank-you page.`;
    }
    if (lastPost.status >= 300 && lastPost.status < 400) {
      return `Form submission POST returned HTTP ${lastPost.status}${
        lastPost.location ? ` (Location: ${lastPost.location})` : ''
      } without redirecting to a thank-you URL containing sub_id.`;
    }
    if (domDiag.errorText) {
      return `Form submission POST returned HTTP ${lastPost.status} and stayed on the page with error: "${domDiag.errorText}".`;
    }
    if (domDiag.thankText) {
      return `Form submission POST returned HTTP ${lastPost.status} and showed an inline confirmation ("${domDiag.thankText}") without redirecting to a thank-you URL with sub_id.`;
    }
    return `Form submission POST returned HTTP ${lastPost.status} and stayed on/reloaded the page without redirecting to thank-you URL with sub_id (backend/CRM likely timed out or failed to generate sub_id).`;
  }

  if (domDiag.invalidSummary) {
    return `Client-side field validation prevented submission (${domDiag.invalidSummary}).`;
  }
  if (domDiag.errorText) {
    return `Page displayed validation/submission error: "${domDiag.errorText}".`;
  }
  if (domDiag.thankText) {
    return `Page showed an inline confirmation ("${domDiag.thankText}") without redirecting to a thank-you URL with sub_id.`;
  }
  if (submitStillClickable) {
    return 'Clicking submit did not trigger form submission or redirect within timeout (submit button remained clickable).';
  }
  return `No redirect to thank-you page occurred within timeout after submit (page remained at ${
    page.url() || outcome.url
  }).`;
}

function prettyJson(value: unknown): string {
  if (value === undefined || value === null) return 'not fetched';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function waitMs(min: number, max: number): number {
  if (max <= min) return min;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function openPageForCheck(page: Page, url: string): Promise<number | undefined> {
  const response = await page
    .goto(url, {
      waitUntil: 'commit',
      timeout: 35_000,
      referer: 'https://www.godrejproperties.com/',
    })
    .catch(() => undefined);
  await page.waitForLoadState('domcontentloaded', { timeout: 35_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => undefined);
  await page.waitForTimeout(waitMs(600, 1_200));

  const navigationStatus = await page
    .evaluate(() => {
      const navigation = performance.getEntriesByType('navigation')[0] as
        | (PerformanceNavigationTiming & { responseStatus?: number })
        | undefined;
      return typeof navigation?.responseStatus === 'number' && navigation.responseStatus > 0
        ? navigation.responseStatus
        : undefined;
    })
    .catch(() => undefined);

  return navigationStatus ?? response?.status();
}

async function pageLooksBlocked(page: Page, status?: number): Promise<boolean> {
  if (status && [401, 403, 407, 423, 429].includes(status)) return true;

  const info = await page
    .evaluate(() => {
      const title = (document.title || '').trim();
      const bodyText = (document.body ? document.body.innerText : '').trim();
      const bodyLower = bodyText.toLowerCase();
      const hasPasswordInput = document.querySelectorAll('input[type="password"]').length > 0;
      const hasFormOrLeadInput =
        document.querySelectorAll('form, input[type="email"], input[type="tel"]').length > 0;
      return {
        title,
        bodyLower,
        bodyLength: bodyText.length,
        hasPasswordInput,
        hasFormOrLeadInput,
      };
    })
    .catch(() => ({
      title: '',
      bodyLower: '',
      bodyLength: 0,
      hasPasswordInput: false,
      hasFormOrLeadInput: false,
    }));

  if (
    /access denied|forbidden|too many requests|401 unauthorized|unauthorized access|password protected|temporarily blocked|attention required/i.test(
      info.title
    )
  ) {
    return true;
  }

  const hasPasswordGate =
    info.bodyLower.includes('enter password to view this page') ||
    info.bodyLower.includes('enter password to access') ||
    info.bodyLower.includes('page is password protected') ||
    info.bodyLower.includes('this site is password protected') ||
    info.bodyLower.includes('you have exceeded the maximum number of attempts') ||
    (info.hasPasswordInput &&
      (info.bodyLower.includes('password') || info.bodyLower.includes('enter code')));

  if (hasPasswordGate) {
    return true;
  }

  if (
    info.bodyLower.includes('access denied') &&
    (info.bodyLower.includes('reference #') || info.bodyLower.includes('errors.edgesuite.net'))
  ) {
    return true;
  }

  if (info.bodyLength < 1_500 && !info.hasFormOrLeadInput) {
    return /access denied|forbidden|too many requests|unauthorized|temporarily blocked|you have been blocked/i.test(
      info.bodyLower
    );
  }

  return false;
}

async function detectGtmTags(
  page: Page
): Promise<{ found: boolean; ids: string[]; sources: string[] }> {
  return page.evaluate(() => {
    const textSources = [
      ...Array.from(document.querySelectorAll('script')).map(
        (item) => item.getAttribute('src') || item.textContent || ''
      ),
      ...Array.from(document.querySelectorAll('iframe')).map(
        (item) => item.getAttribute('src') || ''
      ),
      ...Array.from(document.querySelectorAll('noscript')).map((item) => item.textContent || ''),
      document.documentElement.innerHTML,
    ].filter(Boolean);

    const ids = Array.from(
      new Set(textSources.flatMap((source) => source.match(/GTM-[A-Z0-9]+/g) || []))
    );
    const sources = Array.from(
      new Set(
        textSources
          .filter((source) =>
            /googletagmanager\.com\/(?:gtm|ns)\.html|googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]+/i.test(
              source
            )
          )
          .map((source) => (source.length > 500 ? `${source.slice(0, 500)}...` : source))
      )
    );

    return {
      found: ids.length > 0 || sources.length > 0,
      ids,
      sources,
    };
  });
}

function firstEnteredValue(
  result: {
    fieldValues: { enteredValues?: Partial<Record<keyof TestUserPayload, string[]>> };
  },
  kind: keyof TestUserPayload
): string {
  return result.fieldValues.enteredValues?.[kind]?.[0] || '';
}

function joinedEnteredValue(
  result: {
    fieldValues: { enteredValues?: Partial<Record<keyof TestUserPayload, string[]>> };
  },
  kind: keyof TestUserPayload
): string {
  return result.fieldValues.enteredValues?.[kind]?.filter(Boolean).join(' ').trim() || '';
}

function payloadFromFilledData(
  testUser: TestUserPayload,
  result: {
    fieldValues: { enteredValues?: Partial<Record<keyof TestUserPayload, string[]>> };
  }
): TestUserPayload {
  return {
    ...testUser,
    fullName: joinedEnteredValue(result, 'fullName') || testUser.fullName,
    email: firstEnteredValue(result, 'email') || testUser.email,
    phone: firstEnteredValue(result, 'phone') || testUser.phone,
    countryCode: firstEnteredValue(result, 'countryCode') || testUser.countryCode,
    country: firstEnteredValue(result, 'country') || testUser.country,
    property: firstEnteredValue(result, 'property') || testUser.property,
  };
}

function filledKinds(result: {
  matchedFields: Array<{ kind: keyof TestUserPayload | 'captcha' | 'autoOption' }>;
}): Array<keyof TestUserPayload> {
  return result.matchedFields
    .map((field) => field.kind)
    .filter((kind): kind is keyof TestUserPayload => !['captcha', 'autoOption'].includes(kind));
}

async function findEntryPoint(
  landingPage: LandingPage,
  target: DeploymentSanityTarget
): Promise<EntryPoint> {
  if (target.homepageNavForm) {
    return landingPage.openHomepageNavCallForm(target.homepageNavForm);
  }
  return landingPage.detectLeadEntryPoint();
}

async function runGtmCheck(
  context: BrowserContext,
  target: DeploymentSanityTarget,
  srNo: number,
  includeTrackingChecks = true
): Promise<DeploymentSanityResult> {
  const startedMs = Date.now();
  const bustedUrl = appendCacheBuster(target.url);
  const page = await context.newPage();
  const collector = includeTrackingChecks ? attachTrackingRequestCollector(page) : undefined;

  try {
    const pageStatus = await openPageForCheck(page, bustedUrl);
    const blocked = await pageLooksBlocked(page, pageStatus);
    const gtm = blocked ? { found: false, ids: [], sources: [] } : await detectGtmTags(page);
    const trackingFields =
      includeTrackingChecks && collector
        ? await (async () => {
            if (!blocked) {
              await ensureTrackingTagsLoaded(page, collector);
            }
            const clarity = blocked
              ? {
                  status: 'Failed' as const,
                  details: 'Page was blocked/protected before Microsoft Clarity check.',
                }
              : await checkMicrosoftClarity(page, collector);
            const beacon = blocked
              ? {
                  status: 'Failed' as const,
                  details: 'Page was blocked/protected before Salesforce Beacon check.',
                }
              : await checkSalesforceBeacon(page, collector);
            return {
              clarityStatus: clarity.status,
              clarityDetails: clarity.details,
              beaconStatus: beacon.status,
              beaconDetails: beacon.details,
            };
          })()
        : {};
    const passed = !blocked && gtm.found;

    return {
      srNo,
      id: target.id,
      suite: 'GTM',
      name: target.name,
      url: target.url,
      bustedUrl,
      status: passed ? 'passed' : 'failed',
      httpStatus: pageStatus,
      gtmIds: gtm.ids,
      ...trackingFields,
      details: `GTM ID: ${gtm.ids.length ? gtm.ids.join(', ') : 'not found'}`,
      error: blocked
        ? 'Homepage was blocked/protected before GTM check.'
        : gtm.found
        ? ''
        : 'No GTM tag was found on the homepage.',
      durationMs: Date.now() - startedMs,
      testedAt: formatIstDateTime(new Date()),
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'GTM check failed';
    return {
      srNo,
      id: target.id,
      suite: 'GTM',
      name: target.name,
      url: target.url,
      bustedUrl,
      status: 'failed',
      ...(includeTrackingChecks
        ? {
            clarityStatus: 'Failed' as const,
            clarityDetails: `Microsoft Clarity check could not complete: ${errMsg}`,
            beaconStatus: 'Failed' as const,
            beaconDetails: `Salesforce Beacon check could not complete: ${errMsg}`,
          }
        : {}),
      details: 'GTM check error',
      error: errMsg,
      durationMs: Date.now() - startedMs,
      testedAt: formatIstDateTime(new Date()),
    };
  } finally {
    collector?.detach();
    await page.close().catch(() => undefined);
  }
}

async function runFormCheck(
  context: BrowserContext,
  target: DeploymentSanityTarget,
  srNo: number,
  testUser: TestUserPayload,
  fieldMap: FormFieldMap,
  includeTrackingChecks = true,
  includePayloadAndApiChecks = true
): Promise<DeploymentSanityResult> {
  const startedMs = Date.now();
  const bustedUrl = appendCacheBuster(target.url);
  const page = await context.newPage();
  const collector = includeTrackingChecks ? attachTrackingRequestCollector(page) : undefined;

  const activeTestUser: TestUserPayload = {
    ...testUser,
    ...(target.property ? { property: target.property } : {}),
  };

  let pageStatus: number | undefined;
  let formFound = false;
  let formSubmitted = false;
  let apiStatus: number | undefined;
  let apiResponseObjectStatus: 'captured' | 'missing' | 'not-fetched' = 'not-fetched';
  let apiResponseObject: unknown;
  let payloadData: unknown;
  let formData: Record<string, unknown> | undefined;
  let thankYouId: string | undefined;
  let subId: string | undefined;
  let thankYouUrl: string | undefined;
  let payloadStatus: 'passed' | 'failed' | 'not-fetched' = 'not-fetched';
  let clarityStatus: 'Passed' | 'Failed' = 'Failed';
  let clarityDetails = 'Microsoft Clarity check did not run.';
  let beaconStatus: 'Passed' | 'Failed' = 'Failed';
  let beaconDetails = 'Salesforce Beacon check did not run.';
  let errorMsg = '';

  try {
    pageStatus = await openPageForCheck(page, bustedUrl);
    if (await pageLooksBlocked(page, pageStatus)) {
      clarityDetails = 'Page was blocked/protected before Microsoft Clarity check.';
      beaconDetails = 'Page was blocked/protected before Salesforce Beacon check.';
      throw new Error(
        `Page blocked/protected before form check. HTTP status: ${pageStatus || 'unknown'}.`
      );
    }
    if (pageStatus && pageStatus >= 400) {
      clarityDetails = `Page returned HTTP ${pageStatus} before Microsoft Clarity check.`;
      beaconDetails = `Page returned HTTP ${pageStatus} before Salesforce Beacon check.`;
      throw new Error(`Page returned HTTP ${pageStatus}.`);
    }

    if (includeTrackingChecks) {
      await acceptCookieConsentIfPresent(page);
    }

    await page.waitForTimeout(target.homepageNavForm ? 2_000 : 7_000);

    if (includeTrackingChecks && collector) {
      await ensureTrackingTagsLoaded(page, collector);

      const clarity = await checkMicrosoftClarity(page, collector);
      clarityStatus = clarity.status;
      clarityDetails = clarity.details;

      const beacon = await checkSalesforceBeacon(page, collector);
      beaconStatus = beacon.status;
      beaconDetails = beacon.details;
    }

    const landingPage = new LandingPage(page);
    let entryPoint = await findEntryPoint(landingPage, target);
    formFound = true;

    let fillResult = await landingPage.fillLeadForm(entryPoint, fieldMap, activeTestUser);
    if (fillResult.unmatchedRequiredFields.length) {
      throw new Error(
        `Required fields were not mapped: ${fillResult.unmatchedRequiredFields.join(', ')}.`
      );
    }

    const popupBeforeSubmit =
      target.homepageNavForm || entryPoint.type === 'popup'
        ? undefined
        : await landingPage.detectPassiveLeadEntryPoint(1_500);
    if (popupBeforeSubmit?.type === 'popup') {
      entryPoint = popupBeforeSubmit;
      fillResult = await landingPage.fillLeadForm(entryPoint, fieldMap, activeTestUser);
      if (fillResult.unmatchedRequiredFields.length) {
        throw new Error(
          `Required popup fields were not mapped: ${fillResult.unmatchedRequiredFields.join(', ')}.`
        );
      }
    }

    let submitControl: Awaited<ReturnType<LandingPage['submitLeadForm']>>;
    let captures: Awaited<ReturnType<typeof waitForEnquiryResponses>> = [];
    const navPosts: NavPostAttempt[] = [];
    const navPostListener = (res: {
      request: () => { isNavigationRequest: () => boolean; method: () => string };
      status: () => number;
      headers: () => Record<string, string>;
    }) => {
      if (res.request().isNavigationRequest() && res.request().method() === 'POST') {
        navPosts.push({
          status: res.status(),
          location: res.headers()['location'] || '',
        });
      }
    };
    page.on('response', navPostListener);

    let outcome;
    try {
      const outcomePromise = waitForPostSubmitOutcome(page, context, bustedUrl, 15_000);

      if (includePayloadAndApiChecks) {
        captures = await waitForEnquiryResponses(
          page,
          async () => {
            submitControl = await landingPage.submitLeadForm(entryPoint);
            formSubmitted = true;
          },
          process.env.ENQUIRY_API_PATH || '/api/enquiry',
          18_000,
          3_500
        );
      } else {
        submitControl = await landingPage.submitLeadForm(entryPoint);
        formSubmitted = true;
      }

      outcome = await outcomePromise;
      if (
        captures.length === 0 &&
        outcome.type === 'no-outcome' &&
        (await landingPage.isSubmitStillClickable(submitControl))
      ) {
        const retryOutcomePromise = waitForPostSubmitOutcome(page, context, bustedUrl, 12_000);
        if (includePayloadAndApiChecks) {
          captures = await waitForEnquiryResponses(
            page,
            async () => {
              await landingPage.submitLeadFormFallback(entryPoint);
            },
            process.env.ENQUIRY_API_PATH || '/api/enquiry',
            12_000,
            2_500
          );
        } else {
          await landingPage.submitLeadFormFallback(entryPoint);
        }
        outcome = await retryOutcomePromise;
      }
    } finally {
      page.off('response', navPostListener);
    }

    if (includePayloadAndApiChecks) {
      const apiPath = process.env.ENQUIRY_API_PATH || '/api/enquiry';
      const firstCapture =
        captures.find(
          (c) =>
            c.response.url().includes(apiPath) &&
            (c.responseBodyText || '').trim().length > 0
        ) ||
        captures.find((c) => (c.responseBodyText || '').trim().length > 0) ||
        captures[0];
      apiStatus = firstCapture?.responseStatus;
      if (firstCapture) {
        payloadData = firstCapture.requestPayload;
        formData = formDataFromPayload(firstCapture.requestPayload);
        apiResponseObject = firstCapture.responseBody;
        apiResponseObjectStatus =
          firstCapture.responseBody &&
          (typeof firstCapture.responseBody !== 'object' ||
            Object.keys(firstCapture.responseBody as Record<string, unknown>).length)
            ? 'captured'
            : apiStatus && apiStatus >= 300 && apiStatus < 400
              ? 'not-fetched'
              : 'missing';
        if (Object.keys(formData).length > 0) {
          const validation = validateSubmittedPayload(
            firstCapture.requestPayload,
            payloadFromFilledData(activeTestUser, fillResult),
            filledKinds(fillResult)
          );
          payloadStatus = validation.status;
          if (validation.status === 'failed') {
            errorMsg = `Payload mismatch/missing fields: ${[
              ...validation.missingFields,
              ...validation.mismatchFields,
            ].join(', ')}.`;
          }
        } else {
          payloadStatus = 'not-fetched';
        }
      }
    }

    await outcome.page.waitForLoadState('domcontentloaded', { timeout: 3_000 }).catch(() => undefined);
    if (/(?:modal_api|submit|lead|enquiry)\.php/i.test(outcome.page.url() || outcome.url)) {
      const processorUrl = outcome.page.url() || outcome.url;
      await outcome.page
        .waitForURL((url) => url.href !== processorUrl, {
          timeout: 10_000,
          waitUntil: 'domcontentloaded',
        })
        .catch(() => undefined);
    }
    await outcome.page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => undefined);

    const candidateUrls = Array.from(
      new Set([outcome.page.url(), outcome.url, page.url()].filter(Boolean))
    );
    const paramNames = target.leadIdParamNames || defaultLeadIdParams;
    for (const candidateUrl of candidateUrls) {
      if (!subId) {
        const extractedSub = extractSubId(candidateUrl);
        if (extractedSub) {
          subId = extractedSub;
          thankYouUrl = candidateUrl;
        }
      }
      if (!thankYouId) {
        const extractedLead = extractLeadId(candidateUrl, paramNames);
        if (extractedLead) {
          thankYouId = extractedLead;
          if (!thankYouUrl) thankYouUrl = candidateUrl;
        }
      }
    }
    if (!thankYouUrl && outcome.type === 'thankyou-redirect') {
      thankYouUrl = outcome.page.url() || outcome.url;
    }
    if (subId && !thankYouId) {
      thankYouId = subId;
    }

    if (includePayloadAndApiChecks) {
      if (!captures.length && !thankYouId) {
        throw new Error('No lead API was captured, and no thank-you page ID was found.');
      }
      if (apiStatus && apiStatus >= 400) {
        throw new Error(`Lead API returned HTTP ${apiStatus}.`);
      }
    } else if (!subId) {
      const submitStillClickable = await landingPage.isSubmitStillClickable(submitControl);
      const reason = await diagnoseMissingSubIdReason({
        page,
        outcome,
        candidateUrls,
        navPosts,
        submitStillClickable,
      });
      throw new Error(`sub id was not found on the thank-you page URL. Reason: ${reason}`);
    }
  } catch (err) {
    errorMsg = errorMsg || (err instanceof Error ? err.message : 'Form submission check failed');
  } finally {
    if (includeTrackingChecks && collector && (clarityStatus === 'Failed' || beaconStatus === 'Failed')) {
      if (clarityStatus === 'Failed') {
        const clarity = await checkMicrosoftClarity(page, collector).catch(() => undefined);
        if (clarity?.status === 'Passed') {
          clarityStatus = clarity.status;
          clarityDetails = clarity.details;
        }
      }
      if (beaconStatus === 'Failed') {
        const beacon = await checkSalesforceBeacon(page, collector).catch(() => undefined);
        if (beacon?.status === 'Passed') {
          beaconStatus = beacon.status;
          beaconDetails = beacon.details;
        }
      }
    }
    collector?.detach();
    await page.close().catch(() => undefined);
  }

  const hasSubmissionProof = includePayloadAndApiChecks
    ? Boolean(thankYouId || (apiStatus && apiStatus >= 200 && apiStatus < 300))
    : Boolean(subId);
  const passed = formFound && formSubmitted && hasSubmissionProof && !errorMsg;

  return {
    srNo,
    id: target.id,
    suite: 'Forms',
    name: target.name,
    url: target.url,
    bustedUrl,
    status: passed ? 'passed' : 'failed',
    httpStatus: pageStatus,
    ...(includeTrackingChecks
      ? {
          clarityStatus,
          clarityDetails,
          beaconStatus,
          beaconDetails,
        }
      : {}),
    formFound,
    formSubmitted,
    thankYouId: thankYouId || undefined,
    subId: subId || undefined,
    thankYouUrl: thankYouUrl || undefined,
    ...(includePayloadAndApiChecks
      ? {
          apiStatus,
          apiResponseObjectStatus,
          payloadStatus,
          payloadData: [
            'Parsed formData:',
            prettyJson(formData),
            '',
            'Full payload data:',
            prettyJson(payloadData),
          ].join('\n'),
          apiResponseData: prettyJson(apiResponseObject),
        }
      : {}),
    details: [
      `Form found: ${formFound ? 'yes' : 'no'}`,
      `Form submitted: ${formSubmitted ? 'yes' : 'no'}`,
      ...(includePayloadAndApiChecks
        ? [
            `API status: ${apiStatus ?? 'not fetched'}`,
            `API response object: ${apiResponseObjectStatus}`,
          ]
        : []),
      `sub id = ${(includePayloadAndApiChecks ? subId || thankYouId : subId) || 'not found'}`,
      ...(includePayloadAndApiChecks ? [`Payload check: ${payloadStatus}`] : []),
    ].join('\n'),
    error: errorMsg || '',
    durationMs: Date.now() - startedMs,
    testedAt: formatIstDateTime(new Date()),
  };
}

export async function runDeploymentSanityBatch(
  targets: DeploymentSanityTarget[],
  startSrNo = 1,
  testUser?: TestUserPayload,
  fieldMap?: FormFieldMap,
  options?: DeploymentSanityBatchOptions
): Promise<DeploymentSanityResult[]> {
  const includeTrackingChecks = options?.includeTrackingChecks !== false;
  const includePayloadAndApiChecks = options?.includePayloadAndApiChecks !== false;
  const cooldownOnAkamaiBlock = Boolean(options?.cooldownOnAkamaiBlock);
  const [minCooldownMs, maxCooldownMs] = options?.akamaiCooldownRangeMs ?? [
    AKAMAI_COOLDOWN_MIN_MS,
    AKAMAI_COOLDOWN_MAX_MS,
  ];
  const pauseAfterEveryN = options?.pauseAfterEveryN ?? 0;
  const [minBatchPauseMs, maxBatchPauseMs] = options?.batchPauseRangeMs ?? [
    PP_BATCH_PAUSE_MIN_MS,
    PP_BATCH_PAUSE_MAX_MS,
  ];
  const effectiveUser =
    testUser || (defaultConfigJson.testUser as TestUserPayload);
  const effectiveFieldMap =
    fieldMap || (defaultConfigJson.fieldMap as FormFieldMap);

  let browser = await launchDeploymentSanityBrowser();
  let context = await createDeploymentSanityBrowserContext(browser);

  const executeTarget = async (
    target: DeploymentSanityTarget,
    srNo: number
  ): Promise<DeploymentSanityResult> => {
    const targetTracking =
      typeof target.includeTrackingChecks === 'boolean'
        ? target.includeTrackingChecks
        : includeTrackingChecks;
    const targetPayloadAndApi =
      typeof target.includePayloadAndApiChecks === 'boolean'
        ? target.includePayloadAndApiChecks
        : includePayloadAndApiChecks;

    if (target.suite === 'GTM') {
      return runGtmCheck(context, target, srNo, targetTracking);
    }
    return runFormCheck(
      context,
      target,
      srNo,
      effectiveUser,
      effectiveFieldMap,
      targetTracking,
      targetPayloadAndApi
    );
  };

  const cooldownController = createAkamaiCooldownController();
  const results: DeploymentSanityResult[] = [];
  try {
    for (let idx = 0; idx < targets.length; idx++) {
      const target = targets[idx];
      const srNo = startSrNo + idx;
      let result = await executeTarget(target, srNo);

      if (
        cooldownOnAkamaiBlock &&
        target.includeTrackingChecks !== true &&
        cooldownController.shouldPause(target.url, [result])
      ) {
        await context.close().catch(() => undefined);
        await browser.close().catch(() => undefined);
        const pauseMs = randomCooldownMs(minCooldownMs, maxCooldownMs);
        await new Promise((resolve) => setTimeout(resolve, pauseMs));
        browser = await launchDeploymentSanityBrowser();
        context = await createDeploymentSanityBrowserContext(browser);
        result = await executeTarget(target, srNo);
        cooldownController.recordRetryResult(target.url, [result]);
      }

      results.push(result);

      if (pauseAfterEveryN > 0 && shouldPauseAfterBatchIndex(idx, targets.length, pauseAfterEveryN)) {
        await context.close().catch(() => undefined);
        await browser.close().catch(() => undefined);
        const batchPauseMs = randomCooldownMs(minBatchPauseMs, maxBatchPauseMs);
        await new Promise((resolve) => setTimeout(resolve, batchPauseMs));
        browser = await launchDeploymentSanityBrowser();
        context = await createDeploymentSanityBrowserContext(browser);
      }
    }
  } finally {
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }

  return results;
}
