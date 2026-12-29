import type { Page, Response } from 'playwright-core';
import type { EnquiryCapture } from './types';

function isExcludedTrackingOrAnalyticsPost(rawUrl: string, postData: string): boolean {
  const url = rawUrl.toLowerCase();
  if (
    /facebook|fbevents|doubleclick|google-analytics|googletagmanager|google\.com|googleadservices|clarity|hotjar|tiktok|linkedin|bing|snapchat|openai|run\.app|cloud\.run|amazonaws\.com|\.on\.aws|evergage|taboola|\/events(?:\?|$)/i.test(
      url
    )
  ) {
    return true;
  }

  return /"event_name"\s*:|"smart_setup"\s*:|"auto_web_details_data"\s*:|"fb\.pixel_id"\s*:|"obref"\s*:/i.test(
    postData
  );
}

export function isEnquiryRequest(response: Response, apiPath: string): boolean {
  const request = response.request();
  if (request.method() !== 'POST') return false;
  if (response.url().includes(apiPath)) return true;

  const postData = request.postData() || '';
  const url = response.url().toLowerCase();
  if (isExcludedTrackingOrAnalyticsPost(url, postData)) {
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

type CdpResponseBodyTap = {
  consume: (url: string) => string;
  dispose: () => Promise<void>;
};

async function createCdpResponseBodyTap(
  page: Page,
  apiPath: string
): Promise<CdpResponseBodyTap> {
  const bodiesByUrl = new Map<string, string[]>();
  const consume = (url: string): string => {
    const queue = bodiesByUrl.get(url);
    if (!queue || queue.length === 0) return '';
    return queue.shift() || '';
  };

  const cdp = await page
    .context()
    .newCDPSession(page)
    .catch(() => null);
  if (!cdp) {
    return {
      consume,
      dispose: async () => undefined,
    };
  }

  const inflight = new Set<Promise<void>>();
  const onPaused = (ev: {
    requestId: string;
    request: { url?: string; method?: string; postData?: string };
    responseStatusCode?: number;
  }) => {
    const task = (async () => {
      try {
        const method = (ev.request?.method || 'GET').toUpperCase();
        const status = ev.responseStatusCode ?? 0;
        const url = ev.request?.url || '';
        const postData = ev.request?.postData || '';
        if (
          method === 'POST' &&
          (status === 0 || status < 300 || status >= 400) &&
          !isExcludedTrackingOrAnalyticsPost(url, postData)
        ) {
          const bodyRes = await cdp
            .send('Fetch.getResponseBody', { requestId: ev.requestId })
            .catch(() => null);
          if (bodyRes && typeof bodyRes.body === 'string' && bodyRes.body.length > 0) {
            const decoded = bodyRes.base64Encoded
              ? Buffer.from(bodyRes.body, 'base64').toString('utf8')
              : bodyRes.body;
            if (decoded.trim().length > 0) {
              const queue = bodiesByUrl.get(url) ?? [];
              queue.push(decoded);
              bodiesByUrl.set(url, queue);
            }
          }
        }
      } finally {
        await cdp
          .send('Fetch.continueResponse', { requestId: ev.requestId })
          .catch(async () => {
            await cdp
              .send('Fetch.continueRequest', { requestId: ev.requestId })
              .catch(() => undefined);
          });
      }
    })();
    inflight.add(task);
    void task.finally(() => inflight.delete(task));
  };

  cdp.on('Fetch.requestPaused', onPaused);
  const urlPatterns = Array.from(
    new Set([`*${apiPath}*`, '*enquiry*', '*modal_api*', '*lead*', '*submit*'].filter(Boolean))
  );
  const patterns = urlPatterns.flatMap((urlPattern) => [
    { urlPattern, resourceType: 'XHR' as const, requestStage: 'Response' as const },
    { urlPattern, resourceType: 'Fetch' as const, requestStage: 'Response' as const },
  ]);

  const enabled = await cdp
    .send('Fetch.enable', { patterns })
    .then(() => true)
    .catch(() => false);

  if (!enabled) {
    cdp.off('Fetch.requestPaused', onPaused);
    await cdp.detach().catch(() => undefined);
    return {
      consume,
      dispose: async () => undefined,
    };
  }

  return {
    consume,
    dispose: async () => {
      await Promise.allSettled(Array.from(inflight));
      cdp.off('Fetch.requestPaused', onPaused);
      await cdp.send('Fetch.disable').catch(() => undefined);
      await cdp.detach().catch(() => undefined);
    },
  };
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

  const bodyTap = await createCdpResponseBodyTap(page, apiPath);

  const listener = async (response: Response): Promise<void> => {
    if (!isEnquiryRequest(response, apiPath)) return;
    const preBufferedText = bodyTap.consume(response.url());
    const directText = await responseText(response);
    const text = directText.trim().length > 0 ? directText : preBufferedText;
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
    await bodyTap.dispose();
  }

  return captures;
}
