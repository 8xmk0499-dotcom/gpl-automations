import type { Page, Response } from 'playwright-core';
import type { EnquiryCapture } from './types';

export function isEnquiryRequest(response: Response, apiPath: string): boolean {
  const request = response.request();
  if (request.method() !== 'POST') return false;
  if (response.url().includes(apiPath)) return true;

  const postData = request.postData() || '';
  const url = response.url().toLowerCase();
  if (
    /facebook|fbevents|doubleclick|google-analytics|googletagmanager|google\.com|googleadservices|clarity|hotjar|tiktok|linkedin|bing|snapchat|openai|run\.app|amazonaws\.com/.test(
      url
    )
  ) {
    return false;
  }

  const looksLikeLeadEndpoint =
    /enquiry|enquire|lead|contact|callback|call-back|site-visit|sitevisit|brochure|submit|form|mail|email|send|crm|salesforce/.test(
      url
    );
  const looksLikeLeadPayload =
    /txt_email|txt_mobile|firstName|lastName|first_name|last_name|fullName|formData|email|phone|mobile|name|captcha|countryCode|country_code/i.test(
      postData
    );
  const looksLikeExplicitFormPayload = /txt_email|txt_mobile|txt_firstname|formData/i.test(
    postData
  );

  return (
    (looksLikeLeadEndpoint && looksLikeLeadPayload) ||
    (request.isNavigationRequest() && looksLikeLeadPayload) ||
    looksLikeExplicitFormPayload
  );
}

async function parseRequestPayload(response: Response): Promise<unknown> {
  const request = response.request();
  const postData = request.postData();
  if (!postData) return null;

  try {
    return JSON.parse(postData);
  } catch {
    return postData;
  }
}

async function responseText(response: Response): Promise<string> {
  return response.text().catch(() => '');
}

function parseResponseBodyText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function waitForEnquiryResponses(
  page: Page,
  submitAction: () => Promise<void>,
  apiPath = process.env.ENQUIRY_API_PATH || '/api/enquiry',
  timeoutMs = 18_000,
  settleAfterFirstCaptureMs = 3_500
): Promise<EnquiryCapture[]> {
  const captures: EnquiryCapture[] = [];
  let resolveFirstCapture: (() => void) | undefined;
  const firstCapturePromise = new Promise<void>((resolve) => {
    resolveFirstCapture = resolve;
  });

  const listener = async (response: Response): Promise<void> => {
    if (!isEnquiryRequest(response, apiPath)) return;
    const text = await responseText(response);
    captures.push({
      requestPayload: await parseRequestPayload(response),
      responseStatus: response.status(),
      responseHeaderStatus: response.headers()['status'],
      responseBody: parseResponseBodyText(text),
      responseBodyText: text,
      response,
    });
    resolveFirstCapture?.();
  };

  page.on('response', listener);
  try {
    await submitAction();
    await Promise.race([firstCapturePromise, page.waitForTimeout(timeoutMs)]);
    await page.waitForTimeout(settleAfterFirstCaptureMs);
  } finally {
    page.off('response', listener);
  }

  return captures;
}
