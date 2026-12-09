import type { BrowserContext, Page } from 'playwright-core';
import defaultConfigJson from '../../../data/deployment-sanity-config.json';
import { formatIstDateTime } from '../../utils/date-format';
import { createDeploymentSanityBrowserContext, launchDeploymentSanityBrowser } from './browser';
import { extractLeadId } from './lib/id-extractor';
import { LandingPage } from './lib/landing-page';
import { waitForEnquiryResponses } from './lib/network-capture';
import { formDataFromPayload, validateSubmittedPayload } from './lib/payload-validation';
import { waitForPostSubmitOutcome } from './lib/redirect-watcher';
import type { EntryPoint, FormFieldMap, TestUserPayload } from './lib/types';
import {
  attachTrackingRequestCollector,
  checkMicrosoftClarity,
  checkSalesforceBeacon,
} from './lib/tracking-checks';
import { appendCacheBuster } from './lib/url-helpers';
import type { DeploymentSanityResult, DeploymentSanityTarget } from './types';

const defaultLeadIdParams = ['sub_id', 'id', 'lead_id', 'enquiry_id', 'enquiryId', 'Id'];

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
  const title = await page.title().catch(() => '');
  const bodyText = await page.locator('body').innerText({ timeout: 2_000 }).catch(() => '');
  return /access denied|forbidden|too many requests|unauthorized|password protected|temporarily blocked/i.test(
    `${title} ${bodyText}`
  );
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
  srNo: number
): Promise<DeploymentSanityResult> {
  const startedMs = Date.now();
  const bustedUrl = appendCacheBuster(target.url);
  const page = await context.newPage();
  const collector = attachTrackingRequestCollector(page);

  try {
    const pageStatus = await openPageForCheck(page, bustedUrl);
    const blocked = await pageLooksBlocked(page, pageStatus);
    const gtm = blocked ? { found: false, ids: [], sources: [] } : await detectGtmTags(page);
    const clarity = blocked
      ? { status: 'Failed' as const, details: 'Page was blocked/protected before Microsoft Clarity check.' }
      : await checkMicrosoftClarity(page, collector);
    const beacon = blocked
      ? { status: 'Failed' as const, details: 'Page was blocked/protected before Salesforce Beacon check.' }
      : await checkSalesforceBeacon(page, collector);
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
      clarityStatus: clarity.status,
      clarityDetails: clarity.details,
      beaconStatus: beacon.status,
      beaconDetails: beacon.details,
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
      clarityStatus: 'Failed',
      clarityDetails: `Microsoft Clarity check could not complete: ${errMsg}`,
      beaconStatus: 'Failed',
      beaconDetails: `Salesforce Beacon check could not complete: ${errMsg}`,
      details: 'GTM check error',
      error: errMsg,
      durationMs: Date.now() - startedMs,
      testedAt: formatIstDateTime(new Date()),
    };
  } finally {
    collector.detach();
    await page.close().catch(() => undefined);
  }
}

async function runFormCheck(
  context: BrowserContext,
  target: DeploymentSanityTarget,
  srNo: number,
  testUser: TestUserPayload,
  fieldMap: FormFieldMap
): Promise<DeploymentSanityResult> {
  const startedMs = Date.now();
  const bustedUrl = appendCacheBuster(target.url);
  const page = await context.newPage();
  const collector = attachTrackingRequestCollector(page);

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

    await page.waitForTimeout(target.homepageNavForm ? 2_000 : 7_000);

    const clarity = await checkMicrosoftClarity(page, collector);
    clarityStatus = clarity.status;
    clarityDetails = clarity.details;

    const beacon = await checkSalesforceBeacon(page, collector);
    beaconStatus = beacon.status;
    beaconDetails = beacon.details;

    const landingPage = new LandingPage(page);
    let entryPoint = await findEntryPoint(landingPage, target);
    formFound = true;

    let fillResult = await landingPage.fillLeadForm(entryPoint, fieldMap, activeTestUser);
    if (fillResult.unmatchedRequiredFields.length) {
      throw new Error(
        `Required fields were not mapped: ${fillResult.unmatchedRequiredFields.join(', ')}.`
      );
    }

    const popupBeforeSubmit = target.homepageNavForm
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

    const outcomePromise = waitForPostSubmitOutcome(page, context, bustedUrl, 12_000);
    const captures = await waitForEnquiryResponses(
      page,
      async () => {
        await landingPage.submitLeadForm(entryPoint);
        formSubmitted = true;
      },
      process.env.ENQUIRY_API_PATH || '/api/enquiry',
      18_000,
      3_500
    );

    const firstCapture = captures[0];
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
          : 'missing';
      const validation = validateSubmittedPayload(
        firstCapture.requestPayload,
        payloadFromFilledData(activeTestUser, fillResult),
        filledKinds(fillResult)
      );
      payloadStatus = Object.keys(formData).length ? validation.status : 'not-fetched';
      if (validation.status === 'failed') {
        errorMsg = `Payload mismatch/missing fields: ${[
          ...validation.missingFields,
          ...validation.mismatchFields,
        ].join(', ')}.`;
      }
    }

    const outcome = await outcomePromise;
    if (outcome.type === 'thankyou-redirect') {
      thankYouId = extractLeadId(outcome.url, target.leadIdParamNames || defaultLeadIdParams);
    } else {
      thankYouId = extractLeadId(page.url(), target.leadIdParamNames || defaultLeadIdParams);
    }

    if (!captures.length && !thankYouId) {
      throw new Error('No lead API was captured, and no thank-you page ID was found.');
    }
    if (apiStatus && apiStatus >= 400) {
      throw new Error(`Lead API returned HTTP ${apiStatus}.`);
    }
  } catch (err) {
    errorMsg = errorMsg || (err instanceof Error ? err.message : 'Form submission check failed');
  } finally {
    collector.detach();
    await page.close().catch(() => undefined);
  }

  const hasSubmissionProof = Boolean(
    thankYouId || (apiStatus && apiStatus >= 200 && apiStatus < 300)
  );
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
    clarityStatus,
    clarityDetails,
    beaconStatus,
    beaconDetails,
    formFound,
    formSubmitted,
    apiStatus,
    apiResponseObjectStatus,
    thankYouId: thankYouId || undefined,
    payloadStatus,
    details: [
      `Form found: ${formFound ? 'yes' : 'no'}`,
      `Form submitted: ${formSubmitted ? 'yes' : 'no'}`,
      `API status: ${apiStatus ?? 'not fetched'}`,
      `API response object: ${apiResponseObjectStatus}`,
      `Thank-you ID: ${thankYouId || 'not found'}`,
      `Payload check: ${payloadStatus}`,
    ].join('\n'),
    payloadData: [
      'Parsed formData:',
      prettyJson(formData),
      '',
      'Full payload data:',
      prettyJson(payloadData),
    ].join('\n'),
    apiResponseData: prettyJson(apiResponseObject),
    error: errorMsg || '',
    durationMs: Date.now() - startedMs,
    testedAt: formatIstDateTime(new Date()),
  };
}

export async function runDeploymentSanityBatch(
  targets: DeploymentSanityTarget[],
  startSrNo = 1,
  testUser?: TestUserPayload,
  fieldMap?: FormFieldMap
): Promise<DeploymentSanityResult[]> {
  const effectiveUser =
    testUser || (defaultConfigJson.testUser as TestUserPayload);
  const effectiveFieldMap =
    fieldMap || (defaultConfigJson.fieldMap as FormFieldMap);

  const browser = await launchDeploymentSanityBrowser();
  const context = await createDeploymentSanityBrowserContext(browser);

  const results: DeploymentSanityResult[] = [];
  try {
    for (let idx = 0; idx < targets.length; idx++) {
      const target = targets[idx];
      const srNo = startSrNo + idx;
      if (target.suite === 'GTM') {
        results.push(await runGtmCheck(context, target, srNo));
      } else {
        results.push(
          await runFormCheck(context, target, srNo, effectiveUser, effectiveFieldMap)
        );
      }
    }
  } finally {
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }

  return results;
}
