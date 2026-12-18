import { BrowserContext } from 'playwright-core';
import { createLandingPageBrowserContext, launchLandingPageBrowser } from './browser';
import {
  extractSubIdFromUrl,
  handlePageForms,
  isLeadEnquiryResponse,
  isNonSubmissionApiUrl,
  validateFormSubmissionRules,
} from './checks/form-handler';
import {
  calculatePageSpeed,
  checkBeaconCode,
  checkBustedUrl,
  checkClarityCode,
  checkGclidAndIp,
  checkGtmTags,
  checkHttpStatus,
  checkMonotypeFont,
  checkPasswordProtection,
  checkSeoData,
  TARGET_GTM_TAG,
} from './checks/page-checks';
import { CapturedApiCall, LandingPageAuditResult, NetworkRequestEntry } from './types';

export interface AuditPageOptions {
  srNo?: number;
  submitForms?: boolean;
  timeoutMs?: number;
  includeBeaconClarityGclidIp?: boolean;
}

function truncateValue(val: unknown, maxLen: number = 3000): unknown {
  if (val == null) return val;
  if (typeof val === 'string') {
    return val.length > maxLen ? val.substring(0, maxLen) + '...' : val;
  }
  try {
    const str = JSON.stringify(val);
    if (str.length > maxLen) {
      return str.substring(0, maxLen) + '...';
    }
    return val;
  } catch {
    return String(val).substring(0, maxLen);
  }
}

export async function auditSingleLandingPage(
  context: BrowserContext,
  targetUrl: string,
  options: AuditPageOptions = {}
): Promise<LandingPageAuditResult> {
  const page = await context.newPage();
  const submitForms = options.submitForms !== false;
  const timeoutMs = options.timeoutMs ?? 28_000;
  const includeTrackingAndGclidIp = options.includeBeaconClarityGclidIp !== false;

  try {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      (window as unknown as { __name: (t: unknown) => unknown }).__name = function (t: unknown) {
        return t;
      };

      (
        window as unknown as {
          __perfMetrics: { lcp: number; cls: number; tbt: number; longTasksCount: number };
        }
      ).__perfMetrics = { lcp: 0, cls: 0, tbt: 0, longTasksCount: 0 };

      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            (
              window as unknown as { __perfMetrics: { lcp: number } }
            ).__perfMetrics.lcp = Math.round(entry.startTime);
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {
        // Ignore
      }

      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
            if (!shift.hadRecentInput) {
              (
                window as unknown as { __perfMetrics: { cls: number } }
              ).__perfMetrics.cls += shift.value || 0;
            }
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {
        // Ignore
      }

      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const blocking = entry.duration - 50;
            const metrics = (
              window as unknown as {
                __perfMetrics: { tbt: number; longTasksCount: number };
              }
            ).__perfMetrics;
            if (blocking > 0) {
              metrics.tbt += Math.round(blocking);
            }
            metrics.longTasksCount++;
          }
        }).observe({ type: 'longtask', buffered: true });
      } catch {
        // Ignore
      }
    });

    const networkRequests: NetworkRequestEntry[] = [];
    const capturedNetworkData: { url: string; postData?: string; responseBody?: string }[] = [];
    const apiCallsCaptured: CapturedApiCall[] = [];
    const consoleErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error' && consoleErrors.length < 25) {
        consoleErrors.push(msg.text());
      }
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

    page.on('request', (req) => {
      const url = req.url();
      const method = req.method();
      const resourceType = req.resourceType();
      const postData = req.postData() || undefined;

      if (networkRequests.length < 500) {
        networkRequests.push({
          url,
          method,
          resourceType,
          postData,
        });
      }

      const isApi =
        method === 'POST' ||
        url.includes('/api/') ||
        url.includes('lead') ||
        url.includes('enquiry') ||
        url.includes('submit') ||
        url.includes('c360a') ||
        url.includes('ipify');

      if (isApi && capturedNetworkData.length < 100) {
        capturedNetworkData.push({ url, postData });
      }
    });

    page.on('response', async (res) => {
      const url = res.url();
      const method = res.request().method();
      const status = res.status();

      const isApi =
        (method === 'POST' ||
          url.includes('/api/') ||
          url.includes('lead') ||
          url.includes('enquiry')) &&
        !url.includes('.js') &&
        !url.includes('.css') &&
        !url.includes('.png') &&
        !url.includes('.svg');

      if (isApi && apiCallsCaptured.length < 40) {
        let responseBody: unknown = null;
        try {
          const text = await res.text();
          try {
            responseBody = truncateValue(JSON.parse(text), 2500);
          } catch {
            responseBody = text.length > 500 ? text.substring(0, 500) + '...' : text;
          }
        } catch {
          // Ignore
        }

        let postPayload: unknown = null;
        try {
          const postData = res.request().postData();
          if (postData) {
            try {
              postPayload = truncateValue(JSON.parse(postData), 2500);
            } catch {
              postPayload = postData.length > 1000 ? postData.substring(0, 1000) + '...' : postData;
            }
          }
        } catch {
          // Ignore
        }

        apiCallsCaptured.push({
          url,
          method,
          status,
          requestPayload: postPayload,
          responseBody,
          timestamp: new Date().toISOString(),
        });
      }
    });

    const startTime = Date.now();
    const { result: bustedResult, response } = await checkBustedUrl(page, targetUrl, timeoutMs);
    const loadTimeMs = Date.now() - startTime;

    const httpCheck = checkHttpStatus(response);
    const passwordCheck = await checkPasswordProtection(
      page,
      response,
      passwordPromptDetected,
      passwordPromptMessage
    );
    const seoCheck = await checkSeoData(page);
    const monotypeCheck = await checkMonotypeFont(page);
    const pageSpeed = await calculatePageSpeed(page);

    const formResult = await handlePageForms(page, {
      fillForms: submitForms,
      submitForms,
      requireSubIdOnly: !includeTrackingAndGclidIp,
    });

    const gtmCheck = await checkGtmTags(
      page,
      networkRequests,
      TARGET_GTM_TAG,
      formResult.thankYouPageDetected
    );
    const clarityCheck = includeTrackingAndGclidIp
      ? await checkClarityCode(page, networkRequests)
      : undefined;
    const beaconCheck = includeTrackingAndGclidIp
      ? await checkBeaconCode(page, networkRequests)
      : undefined;
    const trackingCheck =
      includeTrackingAndGclidIp && !submitForms
        ? await checkGclidAndIp(page, capturedNetworkData)
        : undefined;

    let finalApiResponse = (formResult.apiResponse || '').trim();
    const isFormApiResponseMissing =
      !finalApiResponse ||
      finalApiResponse === 'No API Response' ||
      finalApiResponse === 'Not Found' ||
      finalApiResponse.startsWith('HTTP ');

    if (
      submitForms &&
      (isFormApiResponseMissing || !isLeadEnquiryResponse('', finalApiResponse))
    ) {
      const submissionCalls = apiCallsCaptured.filter(
        (c) => !isNonSubmissionApiUrl(c.url) && !c.url.toLowerCase().includes('authentication')
      );

      const enquiryCall =
        submissionCalls.find((c) => c.url.toLowerCase().includes('/api/enquiry') && c.responseBody) ||
        submissionCalls.find(
          (c) => c.url.toLowerCase().includes('enquiry') && c.responseBody && c.method === 'POST'
        ) ||
        submissionCalls.find(
          (c) => c.url.toLowerCase().includes('lead') && c.responseBody && c.method === 'POST'
        ) ||
        submissionCalls.find(
          (c) =>
            c.responseBody &&
            (JSON.stringify(c.responseBody).includes('PropStrength') ||
              JSON.stringify(c.responseBody).includes('ENQ - '))
        ) ||
        (isFormApiResponseMissing
          ? submissionCalls.find((c) => c.method === 'POST' && c.responseBody)
          : undefined) ||
        (isFormApiResponseMissing
          ? submissionCalls.find(
              (c) =>
                c.url.toLowerCase().includes('/api/enquiry') ||
                (c.method === 'POST' && c.url.toLowerCase().includes('api'))
            )
          : undefined);

      if (enquiryCall && enquiryCall.responseBody) {
        finalApiResponse =
          typeof enquiryCall.responseBody === 'object'
            ? JSON.stringify(enquiryCall.responseBody, null, 4)
            : String(enquiryCall.responseBody);
      } else if (enquiryCall && isFormApiResponseMissing) {
        finalApiResponse = `HTTP ${enquiryCall.status}`;
      } else if (!finalApiResponse) {
        finalApiResponse =
          formResult.formSubmissionStatus === 'Not Found' ? 'Not Found' : 'No API Response';
      }
    }

    let finalPayload = formResult.payload;
    let hasRealPayload = Boolean(formResult.hasRealPayload);
    if (
      submitForms &&
      (!finalPayload || finalPayload === 'Not Found' || !finalPayload.includes('formData'))
    ) {
      const enquiryCall =
        apiCallsCaptured.find(
          (c) => c.url.toLowerCase().includes('/api/enquiry') && c.requestPayload
        ) ||
        apiCallsCaptured.find(
          (c) => c.url.toLowerCase().includes('enquiry') && c.requestPayload
        ) ||
        apiCallsCaptured.find(
          (c) => c.requestPayload && JSON.stringify(c.requestPayload).includes('formData')
        );

      if (enquiryCall && enquiryCall.requestPayload) {
        finalPayload =
          typeof enquiryCall.requestPayload === 'object'
            ? JSON.stringify(enquiryCall.requestPayload, null, 4)
            : String(enquiryCall.requestPayload);
        hasRealPayload = true;
      }
    }

    let finalFormSubmission = formResult.formSubmissionStatus;
    let finalFormDetails = formResult.details;
    if (
      submitForms &&
      formResult.enteredNameInfo &&
      formResult.formsFound.some((f) => f.submissionAttempted)
    ) {
      const revalidation = validateFormSubmissionRules({
        enteredNameInfo: formResult.enteredNameInfo,
        payload: finalPayload,
        apiResponse: finalApiResponse,
        hasRealPayload,
        thankYouUrl: formResult.thankYouUrl,
        thankYouPageDetected: formResult.thankYouPageDetected,
        anySubmitted: true,
        requireSubIdOnly: !includeTrackingAndGclidIp,
      });
      finalFormSubmission = revalidation.status;
      if (revalidation.reasons.length > 0) {
        finalFormDetails = `Form validation failed: ${revalidation.reasons.join('; ')}.${formResult.thankYouUrl ? ` Thank You URL: ${formResult.thankYouUrl}` : ''}`;
      }
    }

    let gclidStatus: 'Passed' | 'Failed' = 'Failed';
    let ipAddressStatus: 'Passed' | 'Failed' = 'Failed';

    if (includeTrackingAndGclidIp) {
      if (submitForms) {
        const payloadStr = finalPayload || '';
        const payloadLower = payloadStr.toLowerCase();

        if (payloadStr && payloadStr !== 'Not Found') {
          const hasGclidInPayload =
            payloadLower.includes('gclid') || payloadLower.includes('gcl_id');
          const hasIpInPayload =
            payloadLower.includes('useripaddress') ||
            payloadLower.includes('ipaddress') ||
            payloadLower.includes('ip_address') ||
            payloadLower.includes('client_ip') ||
            payloadLower.includes('user_ip') ||
            (payloadLower.includes('userip') && payloadLower.includes('address')) ||
            /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(payloadStr);

          gclidStatus = hasGclidInPayload ? 'Passed' : 'Failed';
          ipAddressStatus = hasIpInPayload ? 'Passed' : 'Failed';
        }
      } else if (trackingCheck) {
        gclidStatus = trackingCheck.gclidStatus;
        ipAddressStatus = trackingCheck.ipStatus;
      }
    }

    const extractedSub = extractSubIdFromUrl(formResult.thankYouUrl);
    const ppSubId = !submitForms
      ? 'Skipped (Form Check Disabled)'
      : extractedSub.present && extractedSub.value
      ? extractedSub.value
      : 'Not Found';
    if (!includeTrackingAndGclidIp && submitForms && extractedSub.present && extractedSub.value) {
      finalFormSubmission = 'Passed';
      finalFormDetails = `Thank-you sub_id captured: ${extractedSub.value}.${
        formResult.thankYouUrl ? ` Thank You URL: ${formResult.thankYouUrl}` : ''
      }`;
    }

    return {
      srNo: options.srNo || 1,
      pageUrl: targetUrl,
      httpStatus: httpCheck.formattedOutput,
      httpStatusCode: httpCheck.statusCode,
      passwordProtection: passwordCheck.status,
      seoMetaTitle: seoCheck.metaTitle,
      metaDescription: seoCheck.metaDescription,
      canonicalUrl: seoCheck.canonicalUrl,
      indexFollow: seoCheck.indexFollowStatus,
      gtmTag: gtmCheck.standardGtmPassed,
      otherGtmTags: gtmCheck.otherGtmTags,
      ...(includeTrackingAndGclidIp
        ? {
            beaconCode: beaconCheck?.status ?? 'Failed',
            clarityCode: clarityCheck?.status ?? 'Failed',
            gclid: gclidStatus,
            ipAddress: ipAddressStatus,
            clarityInspectionDetails: clarityCheck?.inspectionDetails,
            beaconInspectionDetails: beaconCheck?.inspectionDetails,
            detectedIpValue: trackingCheck?.detectedIp,
          }
        : {
            thankYouUrl: formResult.thankYouUrl,
            subId: ppSubId,
          }),
      formSubmission: finalFormSubmission,
      payload: finalPayload,
      apiResponse: includeTrackingAndGclidIp ? finalApiResponse : ppSubId,
      monotype: monotypeCheck.status,
      desktopPageSpeed: pageSpeed.desktopScore,
      mobilePageSpeed: pageSpeed.mobileScore,
      gtmInspectionDetails: gtmCheck.inspectionDetails,
      monotypeDetails: monotypeCheck.details,
      formDetails: finalFormDetails,
      bustedUrl: bustedResult.bustedUrl,
      bustedUrlLoaded: bustedResult.loadedSuccessfully,
      gtmFoundOnThankYouPage: formResult.thankYouPageDetected,
      allGtmTagsList: gtmCheck.allGtmTags,
      formsFound: formResult.formsFound,
      apiCallsCaptured,
      consoleErrors,
      loadTimeMs,
      testedAt: new Date().toISOString(),
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Audit Error';
    return {
      srNo: options.srNo || 1,
      pageUrl: targetUrl,
      httpStatus: '0 (Failed)',
      httpStatusCode: 0,
      passwordProtection: 'Yes',
      seoMetaTitle: 'Audit Error',
      metaDescription: message,
      canonicalUrl: targetUrl,
      indexFollow: 'Failed (Error)',
      gtmTag: 'Failed',
      otherGtmTags: 'None',
      ...(includeTrackingAndGclidIp
        ? {
            beaconCode: 'Failed' as const,
            clarityCode: 'Failed' as const,
            gclid: 'Failed' as const,
            ipAddress: 'Failed' as const,
          }
        : {
            subId: 'Not Found',
          }),
      formSubmission: 'Failed',
      payload: 'Not Found',
      apiResponse: includeTrackingAndGclidIp ? `Error: ${message}` : 'Not Found',
      monotype: 'Failed',
      desktopPageSpeed: 0,
      mobilePageSpeed: 0,
      bustedUrl: targetUrl,
      bustedUrlLoaded: false,
      allGtmTagsList: [],
      formsFound: [],
      apiCallsCaptured: [],
      consoleErrors: [message],
      loadTimeMs: 0,
      testedAt: new Date().toISOString(),
    };
  } finally {
    await page.close().catch(() => {});
  }
}

export async function auditLandingPageBatch(
  urls: string[],
  startSrNo: number = 1,
  options: { submitForms?: boolean; timeoutMs?: number; includeBeaconClarityGclidIp?: boolean } = {}
): Promise<LandingPageAuditResult[]> {
  const browser = await launchLandingPageBrowser();
  const context = await createLandingPageBrowserContext(browser);
  const results: LandingPageAuditResult[] = [];

  try {
    for (let idx = 0; idx < urls.length; idx++) {
      const res = await auditSingleLandingPage(context, urls[idx], {
        srNo: startSrNo + idx,
        submitForms: options.submitForms !== false,
        timeoutMs: options.timeoutMs ?? 28_000,
        includeBeaconClarityGclidIp: options.includeBeaconClarityGclidIp,
      });
      results.push(res);
    }
    return results.sort((a, b) => a.srNo - b.srNo);
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
