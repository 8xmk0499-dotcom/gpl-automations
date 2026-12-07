import type { BrowserContext, Page } from 'playwright-core';
import defaultSanityConfig from '../../../data/deployment-sanity-config.json';
import { formatIstDateTime } from '../../utils/date-format';
import {
  createDeploymentSanityBrowserContext,
  launchDeploymentSanityBrowser,
} from '../deployment-sanity-check/browser';
import { extractLeadId } from '../deployment-sanity-check/lib/id-extractor';
import { LandingPage } from '../deployment-sanity-check/lib/landing-page';
import { waitForEnquiryResponses } from '../deployment-sanity-check/lib/network-capture';
import {
  apiIdFromResponse,
  formDataFromPayload,
  validateSubmittedPayload,
} from '../deployment-sanity-check/lib/payload-validation';
import { waitForPostSubmitOutcome } from '../deployment-sanity-check/lib/redirect-watcher';
import type {
  CtaType,
  EnquiryCapture,
  FillResult,
  FormFieldMap,
  PostSubmitOutcome,
  TestUserPayload,
} from '../deployment-sanity-check/lib/types';
import { appendCacheBuster } from '../deployment-sanity-check/lib/url-helpers';
import { friendlyErrorMessage } from './error-messages';
import { expandLeadFormTargets } from './targets';
import type { LeadFormResult, LeadFormSettings, LeadFormTarget } from './types';

export { expandLeadFormTargets };

const defaultLeadIdParams = ['leadId', 'enquiryId', 'id', 'sub_id'];

function numericHash(value: string): number {
  return value.split('').reduce((hash, char) => ((hash << 5) - hash + char.charCodeAt(0)) | 0, 0);
}

function uniqueEmail(baseEmail: string, seed: number, rowIndex: number): string {
  const [name, domain] = baseEmail.split('@');
  if (!name || !domain) return baseEmail;
  return `${name}+${seed}-${rowIndex + 1}@${domain}`;
}

function uniquePhone(url: string, seed: number, rowIndex: number): string {
  const hash = Math.abs(numericHash(`${seed}-${rowIndex}-${url}`));
  return `9${String(hash).padStart(9, '0').slice(0, 9)}`;
}

function testUserForRow(
  baseUser: TestUserPayload,
  url: string,
  rowIndex: number,
  seed: number,
  settings: LeadFormSettings
): TestUserPayload {
  if (!settings.rotateTestDataPerUrl && !settings.rotateEmailOnlyPerUrl) return baseUser;
  return {
    ...baseUser,
    email: uniqueEmail(baseUser.email, seed, rowIndex),
    phone: settings.rotateTestDataPerUrl ? uniquePhone(url, seed, rowIndex) : baseUser.phone,
  };
}

function hasBlockedOrProtectedText(pageName: string, pageText = ''): boolean {
  return /access denied|forbidden|password|protected|unauthorized/i.test(
    `${pageName} ${pageText}`
  );
}

function hasBlockedOrProtectedStatus(httpStatus?: number): boolean {
  return Boolean(httpStatus && [401, 403, 407, 423].includes(httpStatus));
}

function hasLeadFormData(requestPayload: unknown): boolean {
  const formData = formDataFromPayload(requestPayload);
  return Boolean(formData.email || formData.phone || formData.firstName || formData.lastName);
}

function hasAcceptedLeadCapture(requestPayload: unknown, status?: number): boolean {
  return Boolean(status && status >= 200 && status < 300 && hasLeadFormData(requestPayload));
}

function currentPageLeadId(page: Page, leadIdParamNames?: string[]): string {
  try {
    return extractLeadId(page.url(), leadIdParamNames || defaultLeadIdParams);
  } catch {
    return '';
  }
}

function hasResponseObjectValues(value: unknown): boolean {
  if (value === null || value === undefined || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value as Record<string, unknown>).length > 0;
  return true;
}

function responseBodySummary(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'No API response body was returned.';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function isRecoverableSubmitClickError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /outside of the viewport|not visible|hidden|not clickable|locator\.click/i.test(message);
}

function firstEnteredValue(result: FillResult, kind: keyof TestUserPayload): string {
  return result.fieldValues.enteredValues?.[kind]?.[0] || '';
}

function joinedEnteredValue(result: FillResult, kind: keyof TestUserPayload): string {
  return result.fieldValues.enteredValues?.[kind]?.filter(Boolean).join(' ').trim() || '';
}

function filledKindsFromResult(result: FillResult): Array<keyof TestUserPayload> {
  return result.matchedFields
    .map((field) => field.kind)
    .filter((kind): kind is keyof TestUserPayload => !['captcha', 'autoOption'].includes(kind));
}

function payloadExpectationFromFilledData(
  testUser: TestUserPayload,
  result: FillResult
): TestUserPayload {
  return {
    ...testUser,
    fullName: joinedEnteredValue(result, 'fullName') || testUser.fullName,
    email: firstEnteredValue(result, 'email') || testUser.email,
    phone: firstEnteredValue(result, 'phone') || testUser.phone,
    countryCode: firstEnteredValue(result, 'countryCode') || testUser.countryCode,
    country: firstEnteredValue(result, 'country') || testUser.country,
  };
}

function uiSubmittedDetails(
  testUser: TestUserPayload,
  fillResult: FillResult
): Record<string, unknown> {
  const filledKinds = filledKindsFromResult(fillResult);
  const expected = payloadExpectationFromFilledData(testUser, fillResult);
  const shouldShow = (kind: keyof TestUserPayload): boolean =>
    !filledKinds.length || filledKinds.includes(kind);
  const details: Record<string, unknown> = {};

  if (shouldShow('fullName')) details['Name entered'] = expected.fullName;
  if (shouldShow('phone')) details['Mobile number entered'] = expected.phone;
  if (shouldShow('email')) details['Email entered'] = expected.email;
  if (shouldShow('phone') || shouldShow('countryCode') || shouldShow('country')) {
    details['Country code entered'] = expected.countryCode || '+91';
  }
  if (shouldShow('country')) details['Country entered'] = expected.country;
  if (shouldShow('city'))
    details['City entered'] = firstEnteredValue(fillResult, 'city') || testUser.city;
  if (shouldShow('message'))
    details['Message entered'] = firstEnteredValue(fillResult, 'message') || testUser.message;

  return details;
}

async function runSingleLeadFormTarget(
  context: BrowserContext,
  target: LeadFormTarget,
  baseUser: TestUserPayload,
  fieldMap: FormFieldMap,
  settings: LeadFormSettings,
  seed: number
): Promise<LeadFormResult> {
  const startedMs = Date.now();
  const bustedUrl = appendCacheBuster(target.url);
  const currentTestUser = testUserForRow(baseUser, target.url, target.srNo - 1, seed, settings);
  const page = await context.newPage();

  const summary: LeadFormResult = {
    srNo: target.srNo,
    id: target.id,
    url: target.url,
    bustedUrl,
    pageName: target.pageName,
    pageStatus: 'failed',
    leadSubmissionStatus: 'No lead submitted',
    formSubmissionStatus: 'not-submitted',
    submitButtonDuplicateStatus: 'not-checked',
    apiStatus: 'not-captured',
    apiResponseObjectStatus: 'not-fetched',
    payloadCheckStatus: 'not-fetched',
    thankYouIdMatchesApiId: 'not-checked',
    durationMs: 0,
    testedAt: '',
  };

  try {
    const landingPage = new LandingPage(page);

    summary.pageHttpStatus = await landingPage.goto(bustedUrl);
    await page.waitForTimeout(target.forcedHomepageNavForm ? 2_500 : 7_000);
    const seoTitle = await page.title().catch(() => target.pageName);
    summary.pageName = target.forcedHomepageNavForm
      ? `${seoTitle} - ${target.forcedHomepageNavForm}`
      : seoTitle || target.pageName;

    if (!summary.pageHttpStatus) {
      summary.pageStatusDetail = 'Page loading was slow; continued to search for form';
    }

    const pageText = await page.locator('body').innerText({ timeout: 1_500 }).catch(() => '');
    if (hasBlockedOrProtectedStatus(summary.pageHttpStatus)) {
      summary.pageStatus = 'skipped';
      summary.pageStatusDetail = `HTTP ${summary.pageHttpStatus} blocked/protected`;
      throw new Error(`Skipped protected page HTTP ${summary.pageHttpStatus || 'unknown'}`);
    }
    if (hasBlockedOrProtectedText(summary.pageName, pageText)) {
      const visibleLeadForm = await landingPage.detectPassiveLeadEntryPoint(750);
      if (!visibleLeadForm) {
        summary.pageStatus = 'skipped';
        summary.pageStatusDetail = summary.pageHttpStatus
          ? `HTTP ${summary.pageHttpStatus} but page content is blocked/protected`
          : 'Page content is blocked/protected';
        throw new Error(`Skipped protected page HTTP ${summary.pageHttpStatus || 'unknown'}`);
      }
    }
    if (summary.pageHttpStatus && summary.pageHttpStatus >= 400) {
      throw new Error(`Page returned HTTP ${summary.pageHttpStatus}`);
    }

    let entryPoint = target.forcedHomepageNavForm
      ? await landingPage.openHomepageNavCallForm(target.forcedHomepageNavForm)
      : await landingPage.detectLeadEntryPoint();
    summary.entryPointType = entryPoint.type;

    const latestVisibleForm = target.forcedHomepageNavForm
      ? undefined
      : await landingPage.detectPassiveLeadEntryPoint(1_200);
    if (latestVisibleForm?.type === 'popup') {
      entryPoint = latestVisibleForm;
    }

    const fillResult = await landingPage.fillLeadForm(entryPoint, fieldMap, currentTestUser);
    if (fillResult.unmatchedRequiredFields.length > 0) {
      throw new Error(
        `Required fields should be mapped: ${fillResult.unmatchedRequiredFields.join(', ')}`
      );
    }
    summary.basicSubmittedDetails = uiSubmittedDetails(currentTestUser, fillResult);

    const popupAfterFill = target.forcedHomepageNavForm
      ? undefined
      : await landingPage.detectPassiveLeadEntryPoint(1_500);
    let activeFillResult = fillResult;
    if (popupAfterFill?.type === 'popup') {
      entryPoint = popupAfterFill;
      activeFillResult = await landingPage.fillLeadForm(entryPoint, fieldMap, currentTestUser);
      if (activeFillResult.unmatchedRequiredFields.length > 0) {
        throw new Error(
          `Required fields should be mapped: ${activeFillResult.unmatchedRequiredFields.join(', ')}`
        );
      }
      summary.basicSubmittedDetails = uiSubmittedDetails(currentTestUser, activeFillResult);
    }

    if (activeFillResult.matchedFields.length === 0) {
      throw new Error('No form fields were matched to fill.');
    }

    let outcomePromise = waitForPostSubmitOutcome(page, context, bustedUrl, 10_000);
    let postSubmitOutcomeResult: PostSubmitOutcome | undefined;

    const recordCaptures = (captured: EnquiryCapture[]) => {
      const businessCaptures = captured.filter(
        (capture) =>
          apiIdFromResponse(capture.responseBody) ||
          JSON.stringify(capture.requestPayload || {}).includes('formData')
      );
      const firstCapture = businessCaptures[0] || captured[0];
      if (firstCapture) {
        summary.payloadData = firstCapture.requestPayload;
        summary.apiHttpStatus = firstCapture.responseStatus;
        summary.apiHeaderStatus = firstCapture.responseHeaderStatus;
        summary.apiResponseObjectValues = firstCapture.responseBody;
        summary.apiResponseObjectStatus = hasResponseObjectValues(firstCapture.responseBody)
          ? 'captured'
          : 'missing';
        summary.apiObjectId = apiIdFromResponse(firstCapture.responseBody);
      }
      if (!captured.length) {
        summary.apiResponseObjectStatus = 'not-fetched';
        summary.submitButtonDuplicateStatus = 'not-checked';
        summary.submitButtonDuplicateMessage =
          'No lead API was captured, so duplicate API check was not applicable.';
      }
    };

    const runSubmit = async (): Promise<EnquiryCapture[]> => {
      const captured = await waitForEnquiryResponses(
        page,
        async () => {
          let submitButton: Awaited<ReturnType<typeof landingPage.submitLeadForm>>;
          try {
            const popupBeforeSubmit = target.forcedHomepageNavForm
              ? undefined
              : await landingPage.detectPassiveLeadEntryPoint(1_200);
            if (popupBeforeSubmit?.type === 'popup') {
              entryPoint = popupBeforeSubmit;
              activeFillResult = await landingPage.fillLeadForm(
                entryPoint,
                fieldMap,
                currentTestUser
              );
              summary.basicSubmittedDetails = uiSubmittedDetails(currentTestUser, activeFillResult);
            }
            submitButton = await landingPage.submitLeadForm(entryPoint);
          } catch (error) {
            if (entryPoint.type === 'sticky' || !isRecoverableSubmitClickError(error)) {
              throw error;
            }
            const stickyEntryPoint = await landingPage.detectStickyLeadEntryPoint(6_000);
            if (!stickyEntryPoint) throw error;
            entryPoint = stickyEntryPoint;
            activeFillResult = await landingPage.fillLeadForm(
              entryPoint,
              fieldMap,
              currentTestUser
            );
            summary.basicSubmittedDetails = uiSubmittedDetails(currentTestUser, activeFillResult);
            submitButton = await landingPage.submitLeadForm(entryPoint);
          }

          if (
            settings.testDoubleSubmitButtonCheck &&
            !activeFillResult.fieldValues.captchaSolved
          ) {
            await page.waitForTimeout(300);
            const stillClickable = await landingPage.isSubmitStillClickable(submitButton);
            if (stillClickable) {
              summary.submitButtonDuplicateStatus = 'failed';
              summary.submitButtonDuplicateMessage =
                'Submit button is still clickable after the first click.';
              await submitButton?.click({ force: true }).catch(() => undefined);
            } else {
              summary.submitButtonDuplicateStatus = 'passed';
              summary.submitButtonDuplicateMessage =
                'Submit button became inactive after the first click.';
            }
          }
          summary.formSubmissionStatus = 'submitted';
        },
        process.env.ENQUIRY_API_PATH || '/api/enquiry',
        16_000,
        3_000
      );

      recordCaptures(captured);
      if (captured.length > 0 && settings.testDoubleSubmitButtonCheck) {
        if (activeFillResult.fieldValues.captchaSolved) {
          summary.submitButtonDuplicateStatus = 'not-checked';
          summary.submitButtonDuplicateMessage =
            'Duplicate-click check skipped because this form uses captcha.';
        } else {
          summary.submitButtonDuplicateStatus =
            summary.submitButtonDuplicateStatus || (captured.length === 1 ? 'passed' : 'failed');
          summary.submitButtonDuplicateMessage = `${
            summary.submitButtonDuplicateMessage || 'Submit button state was checked after first click.'
          } Enquiry API requests captured: ${captured.length}.`;
          if (captured.length > 1) {
            throw new Error(
              'Submit button should not trigger multiple enquiry API requests after a quick second click'
            );
          }
        }
      }
      return captured;
    };

    let captures = await runSubmit();

    if (!captures.length) {
      postSubmitOutcomeResult = await outcomePromise;
      if (postSubmitOutcomeResult.type === 'no-outcome') {
        outcomePromise = waitForPostSubmitOutcome(page, context, bustedUrl, 10_000);
        postSubmitOutcomeResult = undefined;
        captures = await waitForEnquiryResponses(
          page,
          async () => {
            const popupBeforeFallbackSubmit = target.forcedHomepageNavForm
              ? undefined
              : await landingPage.detectPassiveLeadEntryPoint(1_200);
            if (popupBeforeFallbackSubmit?.type === 'popup') {
              entryPoint = popupBeforeFallbackSubmit;
              activeFillResult = await landingPage.fillLeadForm(
                entryPoint,
                fieldMap,
                currentTestUser
              );
              summary.basicSubmittedDetails = uiSubmittedDetails(currentTestUser, activeFillResult);
            }
            await landingPage.submitLeadFormFallback(entryPoint);
            summary.formSubmissionStatus = 'submitted';
          },
          process.env.ENQUIRY_API_PATH || '/api/enquiry',
          15_000,
          3_000
        );
        recordCaptures(captures);
      }
    }

    if (captures.length) {
      const filledKinds = filledKindsFromResult(activeFillResult);
      const validation = validateSubmittedPayload(
        captures[0].requestPayload,
        payloadExpectationFromFilledData(currentTestUser, activeFillResult),
        filledKinds
      );
      summary.payloadCheckStatus = validation.status;
      summary.missingPayloadFields = validation.missingFields;
      summary.payloadMismatchFields = validation.mismatchFields;
      if (validation.status === 'failed') {
        const issueFields = [
          ...(summary.missingPayloadFields || []),
          ...(summary.payloadMismatchFields || []),
        ].filter(Boolean);
        summary.error = issueFields.length
          ? `Payload issue: submitted values need review for ${issueFields.join(', ')}.`
          : 'Payload issue: submitted API formData needs review.';
      }

      const hasAcceptedCapture = captures.some((capture) =>
        hasAcceptedLeadCapture(capture.requestPayload, capture.responseStatus)
      );
      summary.apiStatus = hasAcceptedCapture ? 'success' : 'failed';
      if (!hasAcceptedCapture) {
        const firstCapture = captures[0];
        throw new Error(
          `Lead API returned HTTP ${firstCapture?.responseStatus ?? 'unknown'}: ${responseBodySummary(
            firstCapture?.responseBody
          )}`
        );
      }
    }

    const outcome = postSubmitOutcomeResult ?? (await outcomePromise);
    try {
      summary.postSubmitOutcome =
        outcome.type === 'thankyou-redirect'
          ? 'Thank-you page opened'
          : 'The lead submission is working properly';
      summary.thankYouUrl = outcome.type === 'thankyou-redirect' ? outcome.url : '';

      if (outcome.type !== 'thankyou-redirect') {
        summary.thankYouIdMatchesApiId = 'not-checked';
        summary.idMatchSummary = 'No thank-you page opened, so ID match was not checked.';
      } else {
        const leadId = extractLeadId(outcome.url, target.leadIdParamNames || defaultLeadIdParams);
        summary.leadId = leadId;
        summary.thankYouPageId = leadId;
        if (!leadId) {
          throw new Error('Thank-you URL should contain lead/enquiry id');
        }
        if (captures.length) {
          if (!summary.apiObjectId) {
            summary.thankYouIdMatchesApiId = 'not-checked';
            summary.idMatchSummary = `Thank-you ID: ${leadId}; API Object ID was not returned clearly.`;
            summary.postSubmitOutcome = 'The lead submission is working properly';
          } else {
            summary.thankYouIdMatchesApiId =
              leadId === summary.apiObjectId ? 'matched' : 'mismatched';
            summary.idMatchSummary = `API Object ID: ${summary.apiObjectId}; Thank-you ID: ${leadId}; ID Match: ${summary.thankYouIdMatchesApiId}`;
            if (summary.thankYouIdMatchesApiId !== 'matched') {
              throw new Error('Thank-you URL id should match API response object Id');
            }
          }
        } else {
          summary.apiStatus = 'not-captured';
          summary.apiResponseObjectStatus = 'not-fetched';
          summary.payloadCheckStatus = 'not-fetched';
          summary.thankYouIdMatchesApiId = 'not-checked';
          summary.idMatchSummary = `Thank-you ID: ${leadId}; API Object ID was not captured.`;
          summary.postSubmitOutcome = 'The lead submission is working properly';
          summary.error = 'API/payload was not fetched, but thank-you ID was found after submission.';
        }
      }
    } finally {
      if (outcome.newTabOpened && outcome.page !== page && !outcome.page.isClosed()) {
        await outcome.page.close().catch(() => undefined);
      }
    }

    if (!summary.leadId) {
      const liveLeadId = currentPageLeadId(page, target.leadIdParamNames);
      if (liveLeadId) {
        summary.leadId = liveLeadId;
        summary.thankYouPageId = liveLeadId;
        summary.thankYouIdMatchesApiId = 'not-checked';
        summary.idMatchSummary = `Thank-you ID: ${liveLeadId}; API Object ID was not captured.`;
        summary.postSubmitOutcome = 'The lead submission is working properly';
        if (summary.apiStatus === 'not-captured') {
          summary.apiResponseObjectStatus = 'not-fetched';
          summary.payloadCheckStatus = 'not-fetched';
          summary.error = 'API/payload was not fetched, but thank-you ID was found after submission.';
        }
      }
    }

    const hasSubmissionProof =
      summary.apiStatus === 'success' || Boolean(summary.leadId || summary.thankYouPageId);
    if (!hasSubmissionProof) {
      throw new Error('No lead API was captured, and no thank-you URL ID was found.');
    }

    summary.pageStatus = 'passed';
    summary.leadSubmissionStatus = 'The lead submission is working properly';
  } catch (error) {
    if (summary.pageStatus === 'skipped') {
      summary.leadSubmissionStatus = 'No lead submitted';
      summary.postSubmitOutcome = 'Skipped because the page was blocked or password protected';
    } else if (summary.apiStatus === 'success') {
      summary.pageStatus = 'passed';
      summary.leadSubmissionStatus = 'The lead submission is working properly';
      summary.postSubmitOutcome =
        summary.postSubmitOutcome || 'Lead submitted, but a post-submit page check failed';
    } else if (summary.leadId || summary.thankYouPageId) {
      summary.pageStatus = 'passed';
      summary.leadSubmissionStatus = 'The lead submission is working properly';
      summary.postSubmitOutcome =
        summary.postSubmitOutcome || 'The lead submission is working properly';
    } else {
      summary.leadSubmissionStatus = 'No lead submitted';
      summary.postSubmitOutcome = 'No lead submitted';
    }
    if (summary.pageStatus !== 'skipped') {
      summary.formSubmissionStatus =
        summary.formSubmissionStatus === 'not-submitted' ? 'failed' : summary.formSubmissionStatus;
    }
    summary.error = friendlyErrorMessage(error);
  } finally {
    await page.close().catch(() => undefined);
    summary.durationMs = Date.now() - startedMs;
    summary.testedAt = formatIstDateTime(new Date());
  }

  return summary;
}

export async function runLeadFormBatch(
  targets: LeadFormTarget[],
  baseUser?: TestUserPayload,
  fieldMap?: FormFieldMap,
  settings?: LeadFormSettings,
  runSeed?: number
): Promise<LeadFormResult[]> {
  const effectiveUser =
    baseUser || (defaultSanityConfig.testUser as TestUserPayload);
  const effectiveFieldMap =
    fieldMap || (defaultSanityConfig.fieldMap as FormFieldMap);
  const effectiveSettings: LeadFormSettings = settings || {
    testDoubleSubmitButtonCheck: false,
    rotateTestDataPerUrl: true,
    rotateEmailOnlyPerUrl: false,
    betweenUrlDelaySeconds: 3,
  };
  const seed = runSeed || Date.now();

  const browser = await launchDeploymentSanityBrowser();
  const context = await createDeploymentSanityBrowserContext(browser);

  const results: LeadFormResult[] = [];
  try {
    for (const target of targets) {
      results.push(
        await runSingleLeadFormTarget(
          context,
          target,
          effectiveUser,
          effectiveFieldMap,
          effectiveSettings,
          seed
        )
      );
    }
  } finally {
    await context.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }

  return results;
}
