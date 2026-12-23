import type { Page, Request, Response } from 'playwright-core';

export const CLARITY_ID = 'ulvpk6eqzz';
export const CLARITY_TAG_URL = 'https://www.clarity.ms/tag/ulvpk6eqzz';

export const BEACON_SCRIPT = 'c360a.min.js';
export const BEACON_ID = 'cbcc8cf2-7aa1-40cc-bbe7-3e0f21d02509';

export interface CapturedTrackingRequest {
  url: string;
  method: string;
  resourceType: string;
  postData?: string;
}

export interface TrackingCollector {
  requests: CapturedTrackingRequest[];
  htmlSources: string[];
  detach: () => void;
}

export interface TrackingCheckOutput {
  status: 'Passed' | 'Failed';
  foundInDom: boolean;
  foundInHtml: boolean;
  foundInNetwork: boolean;
  details: string;
}

export function attachTrackingRequestCollector(page: Page): TrackingCollector {
  const requests: CapturedTrackingRequest[] = [];
  const htmlSources: string[] = [];

  const onRequest = (req: Request): void => {
    const url = req.url();
    const isPriorityTracking =
      /clarity\.ms|ulvpk6eqzz|c360a|cbcc8cf2|salesforce|googletagmanager|securiti/i.test(url);
    if (requests.length >= 600 && !isPriorityTracking) return;
    requests.push({
      url,
      method: req.method(),
      resourceType: req.resourceType(),
      postData: req.postData() || undefined,
    });
  };

  const onResponse = async (res: Response): Promise<void> => {
    try {
      if (htmlSources.length >= 5) return;
      const req = res.request();
      if (req.resourceType() !== 'document') return;
      const contentType = (res.headers()['content-type'] || '').toLowerCase();
      if (contentType && !contentType.includes('html') && !contentType.includes('text')) return;
      const text = await res.text().catch(() => '');
      if (text) {
        htmlSources.push(text);
      }
    } catch {
      // Ignore response read failures on redirects or closed pages
    }
  };

  page.on('request', onRequest);
  page.on('response', onResponse);

  return {
    requests,
    htmlSources,
    detach: () => {
      page.off('request', onRequest);
      page.off('response', onResponse);
    },
  };
}

async function readAllHtmlSources(page: Page, collector: TrackingCollector): Promise<string[]> {
  const sources = [...collector.htmlSources];
  const renderedHtml = await page.content().catch(() => '');
  if (renderedHtml) {
    sources.push(renderedHtml);
  }
  return sources;
}

export async function checkMicrosoftClarity(
  page: Page,
  collector: TrackingCollector,
  clarityId: string = CLARITY_ID
): Promise<TrackingCheckOutput> {
  const normalizedId = clarityId.toLowerCase();
  const normalizedTagPath = `clarity.ms/tag/${normalizedId}`;

  const matchedNetworkReq = collector.requests.find((req) => {
    const combined = `${req.url} ${req.postData || ''}`.toLowerCase();
    return combined.includes(normalizedTagPath) || combined.includes(normalizedId);
  });
  const foundInNetwork = Boolean(matchedNetworkReq);

  const domResult = await page
    .evaluate(
      ({ id, tagPath }) => {
        const scripts = Array.from(document.querySelectorAll('script'));
        for (const s of scripts) {
          const src = (s.getAttribute('src') || '').toLowerCase();
          const text = (s.textContent || '').toLowerCase();
          if (src.includes(tagPath) || src.includes(id) || text.includes(tagPath) || text.includes(id)) {
            const snippet = s.getAttribute('src') || (s.textContent || '').trim().slice(0, 120);
            return { found: true, snippet };
          }
        }
        return { found: false, snippet: '' };
      },
      { id: normalizedId, tagPath: normalizedTagPath }
    )
    .catch(() => ({ found: false, snippet: '' }));
  const foundInDom = domResult.found;

  const htmlSources = await readAllHtmlSources(page, collector);
  const foundInHtml = htmlSources.some((html) => {
    const lower = html.toLowerCase();
    return lower.includes(normalizedTagPath) || lower.includes(normalizedId);
  });

  const passed = foundInDom || foundInHtml || foundInNetwork;
  const locations: string[] = [];
  if (foundInDom) locations.push(`DOM scripts (${domResult.snippet || clarityId})`);
  if (foundInHtml) locations.push('HTML source');
  if (foundInNetwork && matchedNetworkReq) {
    locations.push(`Network (${matchedNetworkReq.method} ${matchedNetworkReq.url})`);
  }

  return {
    status: passed ? 'Passed' : 'Failed',
    foundInDom,
    foundInHtml,
    foundInNetwork,
    details: passed
      ? `Clarity ID '${clarityId}' verified in [${locations.join(' | ')}]`
      : `Clarity ID '${clarityId}' (${CLARITY_TAG_URL}) not found in DOM scripts, HTML source, or network requests.`,
  };
}

export async function checkSalesforceBeacon(
  page: Page,
  collector: TrackingCollector,
  beaconId: string = BEACON_ID,
  scriptName: string = BEACON_SCRIPT
): Promise<TrackingCheckOutput> {
  const normalizedId = beaconId.toLowerCase();
  const normalizedScript = scriptName.toLowerCase();

  let scriptInNetwork = false;
  let idInNetwork = false;
  let matchedNetworkUrl = '';

  for (const req of collector.requests) {
    const combined = `${req.url} ${req.postData || ''}`.toLowerCase();
    const hasScript = combined.includes(normalizedScript);
    const hasId = combined.includes(normalizedId);
    if (hasScript) scriptInNetwork = true;
    if (hasId) idInNetwork = true;
    if ((hasScript && hasId) || (!matchedNetworkUrl && (hasScript || hasId))) {
      matchedNetworkUrl = `${req.method} ${req.url}`;
    }
  }
  const foundInNetwork = scriptInNetwork && idInNetwork;

  const domResult = await page
    .evaluate(
      ({ id, script }) => {
        let hasScript = false;
        let hasId = false;
        let snippet = '';
        const scripts = Array.from(document.querySelectorAll('script'));
        for (const s of scripts) {
          const src = (s.getAttribute('src') || '').toLowerCase();
          const text = (s.textContent || '').toLowerCase();
          const combined = `${src} ${text}`;
          const sMatch = combined.includes(script);
          const idMatch = combined.includes(id);
          if (sMatch) hasScript = true;
          if (idMatch) hasId = true;
          if ((sMatch && idMatch) || (!snippet && (sMatch || idMatch))) {
            snippet = s.getAttribute('src') || (s.textContent || '').trim().slice(0, 120);
          }
        }
        return { hasScript, hasId, snippet };
      },
      { id: normalizedId, script: normalizedScript }
    )
    .catch(() => ({ hasScript: false, hasId: false, snippet: '' }));
  const foundInDom = domResult.hasScript && domResult.hasId;

  const htmlSources = await readAllHtmlSources(page, collector);
  let scriptInHtml = false;
  let idInHtml = false;
  for (const html of htmlSources) {
    const lower = html.toLowerCase();
    if (lower.includes(normalizedScript)) scriptInHtml = true;
    if (lower.includes(normalizedId)) idInHtml = true;
  }
  const foundInHtml = scriptInHtml && idInHtml;

  const anyScriptFound = domResult.hasScript || scriptInHtml || scriptInNetwork;
  const anyIdFound = domResult.hasId || idInHtml || idInNetwork;
  const passed = anyScriptFound && anyIdFound;

  const locations: string[] = [];
  if (domResult.hasScript || domResult.hasId) {
    const parts = [domResult.hasScript ? scriptName : '', domResult.hasId ? beaconId : '']
      .filter(Boolean)
      .join(' & ');
    locations.push(`DOM scripts (${parts}${domResult.snippet ? `: ${domResult.snippet}` : ''})`);
  }
  if (scriptInHtml || idInHtml) {
    const parts = [scriptInHtml ? scriptName : '', idInHtml ? beaconId : '']
      .filter(Boolean)
      .join(' & ');
    locations.push(`HTML source (${parts})`);
  }
  if (scriptInNetwork || idInNetwork) {
    const parts = [scriptInNetwork ? scriptName : '', idInNetwork ? beaconId : '']
      .filter(Boolean)
      .join(' & ');
    locations.push(`Network (${parts}: ${matchedNetworkUrl})`);
  }

  let details = '';
  if (passed) {
    details = `Salesforce Beacon '${scriptName}' + '${beaconId}' verified in [${locations.join(' | ')}]`;
  } else {
    const missing: string[] = [];
    if (!anyScriptFound) missing.push(scriptName);
    if (!anyIdFound) missing.push(`beacon ID ${beaconId}`);
    const partialNote = locations.length > 0 ? ` Found only: [${locations.join(' | ')}].` : '';
    details = `Salesforce Beacon missing ${missing.join(' and ')} across DOM scripts, HTML source, and network requests.${partialNote}`;
  }

  return {
    status: passed ? 'Passed' : 'Failed',
    foundInDom,
    foundInHtml,
    foundInNetwork,
    details,
  };
}

const COOKIE_CONSENT_SELECTOR = [
  '.cc-btn.cc-allow',
  '#acceptAllCookies',
  "button:has-text('Accept Optional Cookies')",
  "button:has-text('Accept All Cookies')",
  "button:has-text('Accept Cookies')",
  "a:has-text('Accept Optional Cookies')",
  "a:has-text('Accept All Cookies')",
].join(', ');

/**
 * Clicks a visible cookie consent accept button if present (including DOM click fallback
 * when another overlay modal covers it).
 */
export async function acceptCookieConsentIfPresent(page: Page): Promise<boolean> {
  const btn = page.locator(COOKIE_CONSENT_SELECTOR).first();
  if (!(await btn.isVisible().catch(() => false))) {
    return false;
  }
  try {
    await btn.click({ timeout: 2_000 });
    return true;
  } catch {
    return btn
      .evaluate((node) => {
        (node as HTMLElement).click();
        return true;
      })
      .catch(() => false);
  }
}

/**
 * Accepts Securiti / cookie consent banners that gate GTM execution in fresh sessions
 * and waits for Clarity & Salesforce Beacon tags to initialize.
 */
export async function ensureTrackingTagsLoaded(
  page: Page,
  collector: TrackingCollector,
  maxWaitMs = 14_000
): Promise<void> {
  let consentClicked = false;
  const deadline = Date.now() + maxWaitMs;

  while (Date.now() < deadline) {
    if (!consentClicked) {
      consentClicked = await acceptCookieConsentIfPresent(page);
    }

    const [clarity, beacon] = await Promise.all([
      checkMicrosoftClarity(page, collector),
      checkSalesforceBeacon(page, collector),
    ]);
    if (clarity.status === 'Passed' && beacon.status === 'Passed') {
      return;
    }

    await page.waitForTimeout(500);
  }
}
