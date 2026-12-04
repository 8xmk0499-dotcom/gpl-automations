import crypto from 'crypto';
import { Page, Response } from 'playwright-core';
import { NetworkRequestEntry } from '../types';

// ============================================================================
// Case 2: Cache-Busting URL
// ============================================================================

export function generateBustedToken(): string {
  return crypto.randomBytes(4).toString('hex');
}

export function generateBustedUrl(url: string, token: string = generateBustedToken()): string {
  try {
    const parsed = new URL(url.trim());
    parsed.searchParams.set('busted', token);
    return parsed.toString();
  } catch {
    const separator = url.includes('?') ? '&' : '?';
    return `${url.trim()}${separator}busted=${token}`;
  }
}

export interface BustedUrlCheckResult {
  bustedUrl: string;
  tokenUsed: string;
  loadedSuccessfully: boolean;
  finalUrl: string;
  responseStatus: number;
}

export async function checkBustedUrl(
  page: Page,
  originalUrl: string,
  timeoutMs: number = 25_000
): Promise<{ result: BustedUrlCheckResult; response: Response | null }> {
  const token = generateBustedToken();
  const bustedUrl = generateBustedUrl(originalUrl, token);

  let response: Response | null = null;
  let loaded = false;

  try {
    response = await page.goto(bustedUrl, {
      waitUntil: 'domcontentloaded',
      timeout: timeoutMs,
    });
    await page.waitForTimeout(1800);
    loaded = response !== null && response.status() < 400;
  } catch {
    loaded = false;
  }

  return {
    result: {
      bustedUrl,
      tokenUsed: token,
      loadedSuccessfully: loaded,
      finalUrl: page.url(),
      responseStatus: response ? response.status() : 0,
    },
    response,
  };
}

// ============================================================================
// Case 3: HTTP Status
// ============================================================================

export interface HttpStatusCheckResult {
  statusCode: number;
  is200: boolean;
  formattedOutput: string;
}

export function checkHttpStatus(response: Response | null): HttpStatusCheckResult {
  if (!response) {
    return {
      statusCode: 0,
      is200: false,
      formattedOutput: '0 (Failed - No Response)',
    };
  }
  const code = response.status();
  const is200 = code === 200;
  return {
    statusCode: code,
    is200,
    formattedOutput: is200 ? '200 (Passed)' : `${code} (Failed)`,
  };
}

// ============================================================================
// Case 1: Password Protection
// ============================================================================

export interface PasswordCheckResult {
  status: 'Yes' | 'NO';
  isProtected: boolean;
  details: string;
}

export async function checkPasswordProtection(
  page: Page,
  response: Response | null,
  dialogDetected: boolean = false,
  dialogMessage: string = ''
): Promise<PasswordCheckResult> {
  if (dialogDetected) {
    return {
      status: 'Yes',
      isProtected: true,
      details: `Enter Password popup dialog detected: "${dialogMessage || 'Enter password to view this page'}"`,
    };
  }

  if (response && response.status() === 401) {
    return {
      status: 'Yes',
      isProtected: true,
      details: 'HTTP 401 Unauthorized (Password / Auth challenge requested)',
    };
  }

  try {
    const domProtection = await page.evaluate(() => {
      const bodyText = (document.body ? document.body.innerText : '').toLowerCase();

      const isGplAccessDenied =
        bodyText.includes('access denied') &&
        (bodyText.includes('you have exceeded the maximum number of attempts') ||
          bodyText.includes('attempts left') ||
          bodyText.includes('enter password'));

      const hasAccessDeniedHeading = Array.from(document.querySelectorAll('h1, h2, h3, p')).some(
        (el) => {
          const text = (el.textContent || '').trim().toLowerCase();
          return text === 'access denied' || text.includes('access denied');
        }
      );

      const hasPasswordPromptText =
        bodyText.includes('enter password to view this page') ||
        bodyText.includes('enter password to access') ||
        bodyText.includes('page is password protected') ||
        bodyText.includes('this site is password protected');

      const passwordInputs = document.querySelectorAll('input[type="password"]');
      const hasPasswordInput =
        passwordInputs.length > 0 &&
        (bodyText.includes('password') ||
          bodyText.includes('protected') ||
          bodyText.includes('enter code'));

      return {
        isProtected:
          isGplAccessDenied ||
          (hasAccessDeniedHeading && isGplAccessDenied) ||
          hasPasswordPromptText ||
          hasPasswordInput,
        reason: isGplAccessDenied
          ? 'Access denied: You have exceeded the maximum number of attempts'
          : hasPasswordPromptText
          ? 'Enter password text visible on page'
          : hasPasswordInput
          ? 'Password input field gate found'
          : '',
      };
    });

    if (domProtection.isProtected) {
      return {
        status: 'Yes',
        isProtected: true,
        details: domProtection.reason || 'Access Denied / Password protection visible on page',
      };
    }
  } catch {
    // Ignore evaluation errors
  }

  return {
    status: 'NO',
    isProtected: false,
    details: 'Page is not password protected',
  };
}

// ============================================================================
// Case 4 & 5: SEO Meta Data & Index / Follow
// ============================================================================

export interface SeoCheckResult {
  metaTitle: string;
  metaDescription: string;
  canonicalUrl: string;
  robotsContent: string;
  indexFollowStatus: string;
  isIndexFollowPassed: boolean;
}

export async function checkSeoData(page: Page): Promise<SeoCheckResult> {
  const data = await page.evaluate(() => {
    const titleTag = document.title || '';
    const metaTitleEl =
      document.querySelector('meta[name="title"]') ||
      document.querySelector('meta[property="og:title"]');
    const metaTitle = (metaTitleEl?.getAttribute('content') || titleTag || '').trim();

    const metaDescEl =
      document.querySelector('meta[name="description"]') ||
      document.querySelector('meta[property="og:description"]');
    const metaDescription = (metaDescEl?.getAttribute('content') || '').trim();

    const canonicalEl = document.querySelector('link[rel="canonical"]');
    const canonicalUrl = (canonicalEl?.getAttribute('href') || '').trim();

    const robotsEl =
      document.querySelector('meta[name="robots"]') ||
      document.querySelector('meta[name="googlebot"]');
    const robotsContent = (robotsEl?.getAttribute('content') || '').trim().toLowerCase();

    return {
      metaTitle,
      metaDescription,
      canonicalUrl,
      robotsContent,
    };
  });

  let indexFollowStatus = '';
  let isIndexFollowPassed = false;

  if (!data.robotsContent) {
    indexFollowStatus = 'Passed (Default: index, follow)';
    isIndexFollowPassed = true;
  } else {
    const hasNoIndex = data.robotsContent.includes('noindex');
    const hasNoFollow = data.robotsContent.includes('nofollow');
    const hasIndex = data.robotsContent.includes('index') && !hasNoIndex;
    const hasFollow = data.robotsContent.includes('follow') && !hasNoFollow;

    if (hasNoIndex && hasNoFollow) {
      indexFollowStatus = 'Failed (noindex, nofollow)';
      isIndexFollowPassed = false;
    } else if (hasNoIndex) {
      indexFollowStatus = 'Failed (noindex)';
      isIndexFollowPassed = false;
    } else if (hasNoFollow) {
      indexFollowStatus = 'Failed (nofollow)';
      isIndexFollowPassed = false;
    } else if (hasIndex && hasFollow) {
      indexFollowStatus = 'Passed (index, follow)';
      isIndexFollowPassed = true;
    } else if (hasIndex) {
      indexFollowStatus = 'Passed (index)';
      isIndexFollowPassed = true;
    } else {
      indexFollowStatus = `Passed (${data.robotsContent})`;
      isIndexFollowPassed = true;
    }
  }

  return {
    metaTitle: data.metaTitle || 'Not Found',
    metaDescription: data.metaDescription || 'Not Found',
    canonicalUrl: data.canonicalUrl || 'Not Found',
    robotsContent: data.robotsContent || 'Not Specified',
    indexFollowStatus,
    isIndexFollowPassed,
  };
}

// ============================================================================
// Case 6: GTM Tags & Network Beacon
// ============================================================================

export const TARGET_GTM_TAG = 'GTM-M7T2KZD';

export interface GtmCheckResult {
  standardGtmPassed: 'Passed' | 'Failed';
  standardGtmFound: boolean;
  otherGtmTags: string;
  allGtmTags: string[];
  inspectionDetails: string;
}

export function isGenuineGtmContainerTag(tag: string): boolean {
  if (!tag) return false;
  const clean = tag.trim().toUpperCase();
  if (!/^GTM-[A-Z0-9]{4,9}$/.test(clean)) {
    return false;
  }

  const suffix = clean.replace('GTM-', '');
  const excludedWords = [
    'TEMPLATE',
    'WEBTEMPLATE',
    'DEFAULT',
    'CONTAIN',
    'CONTAINER',
    'LANDING',
    'PREVIEW',
    'STAGING',
    'HEADER',
    'FOOTER',
  ];

  return !excludedWords.some((w) => suffix === w || suffix.includes(w));
}

export async function checkGtmTags(
  page: Page,
  networkRequests: NetworkRequestEntry[],
  targetTag: string = TARGET_GTM_TAG,
  thankYouPageFound?: boolean
): Promise<GtmCheckResult> {
  const gtmRegex = /\bGTM-[A-Za-z0-9]{4,9}(?![A-Za-z0-9_-])/g;
  const upperTarget = targetTag.toUpperCase();

  const foundSources: string[] = [];
  const allDiscoveredTags: string[] = [];

  const domGtms = await page
    .evaluate(() => {
      const tags: string[] = [];
      const sources: string[] = [];
      const regex = /\bGTM-[A-Za-z0-9]{4,9}(?![A-Za-z0-9_-])/g;

      const scripts = document.querySelectorAll('script, noscript, iframe');
      scripts.forEach((s) => {
        const src = s.getAttribute('src') || '';
        const text = s.textContent || '';
        const combined = `${src} ${text}`;
        const matches = combined.match(regex);
        if (matches) {
          tags.push(...matches);
          sources.push(
            `DOM <${s.tagName.toLowerCase()}> element: ${src || text.substring(0, 100)}`
          );
        }
      });

      try {
        const dl = (window as unknown as { dataLayer?: unknown }).dataLayer;
        if (Array.isArray(dl)) {
          const str = JSON.stringify(dl);
          const matches = str.match(regex);
          if (matches) {
            tags.push(...matches);
            sources.push('window.dataLayer');
          }
        }
      } catch {
        // Ignore
      }

      try {
        const gtmObj = (window as unknown as { google_tag_manager?: Record<string, unknown> })
          .google_tag_manager;
        if (gtmObj && typeof gtmObj === 'object') {
          Object.keys(gtmObj).forEach((k) => {
            const upper = k.toUpperCase();
            if (/^GTM-[A-Z0-9]{4,9}$/.test(upper)) {
              tags.push(upper);
              sources.push(`window.google_tag_manager['${k}']`);
            }
          });
        }
      } catch {
        // Ignore
      }

      return { tags, sources };
    })
    .catch(() => ({ tags: [] as string[], sources: [] as string[] }));

  allDiscoveredTags.push(...domGtms.tags);
  if (domGtms.tags.map((t) => t.toUpperCase()).includes(upperTarget)) {
    foundSources.push('Page DOM (Scripts / dataLayer / GTM global)');
  }

  try {
    const html = await page.content();
    const htmlMatches = html.match(gtmRegex) || [];
    allDiscoveredTags.push(...htmlMatches);
    if (
      htmlMatches.map((t) => t.toUpperCase()).includes(upperTarget) &&
      !foundSources.includes('Page DOM (Scripts / dataLayer / GTM global)')
    ) {
      foundSources.push('Page HTML Source');
    }
  } catch {
    // Ignore
  }

  const beaconRequests = networkRequests.filter((req) => {
    const urlLower = req.url.toLowerCase();
    const typeLower = (req.resourceType || '').toLowerCase();
    return (
      urlLower.includes('beacon') ||
      typeLower === 'beacon' ||
      typeLower === 'ping' ||
      urlLower.includes('/g/collect')
    );
  });

  beaconRequests.forEach((beacon) => {
    const combined = `${beacon.url} ${beacon.postData || ''}`;
    const matches = combined.match(gtmRegex);
    if (matches) {
      allDiscoveredTags.push(...matches);
      if (matches.map((t) => t.toUpperCase()).includes(upperTarget)) {
        foundSources.push(`Network Beacon [${beacon.method} ${beacon.url.substring(0, 80)}]`);
      }
    }
  });

  networkRequests.forEach((req) => {
    const combined = `${req.url} ${req.postData || ''}`;
    const matches = combined.match(gtmRegex);
    if (matches) {
      allDiscoveredTags.push(...matches);
      if (
        matches.map((t) => t.toUpperCase()).includes(upperTarget) &&
        !foundSources.some((s) => s.includes('Network'))
      ) {
        foundSources.push(`Network Request [${req.method} ${req.url.substring(0, 80)}]`);
      }
    }
  });

  if (thankYouPageFound) {
    foundSources.push('Thank You Page Verified');
  }

  const allUniqueGtms = Array.from(
    new Set(allDiscoveredTags.map((t) => t.toUpperCase()).filter(isGenuineGtmContainerTag))
  );

  const standardGtmFound = allUniqueGtms.includes(upperTarget);
  const standardGtmPassed: 'Passed' | 'Failed' = standardGtmFound ? 'Passed' : 'Failed';

  const otherTags = allUniqueGtms.filter((t) => t !== upperTarget);
  const otherGtmTags = otherTags.length > 0 ? otherTags.join(', ') : 'None';

  let inspectionDetails = '';
  if (standardGtmFound) {
    inspectionDetails = `Target ${targetTag} found via: ${foundSources.join(' | ')}`;
    if (otherTags.length > 0) {
      inspectionDetails += ` | Other genuine GTM container tags: ${otherTags.join(', ')}`;
    }
  } else {
    inspectionDetails = `Target ${targetTag} not found in page DOM, nor in Network Beacon requests (searched ${beaconRequests.length} beacon calls, ${networkRequests.length} total calls). Discovered genuine tags: ${allUniqueGtms.join(', ') || 'None'}`;
  }

  return {
    standardGtmPassed,
    standardGtmFound,
    otherGtmTags,
    allGtmTags: allUniqueGtms,
    inspectionDetails,
  };
}

// ============================================================================
// Case 7: Microsoft Clarity Code
// ============================================================================

export const TARGET_CLARITY_ID = 'ulvpk6eqzz';

export interface ClarityCheckResult {
  status: 'Passed' | 'Failed';
  found: boolean;
  foundInNetwork: boolean;
  foundInDom: boolean;
  matchedUrl?: string;
  matchedNetworkCall?: string;
  inspectionDetails: string;
}

export async function checkClarityCode(
  page: Page,
  networkRequests: NetworkRequestEntry[],
  targetId: string = TARGET_CLARITY_ID
): Promise<ClarityCheckResult> {
  const normalizedId = targetId.toLowerCase();

  let foundInNetwork = false;
  let matchedNetworkCall = '';
  let foundInDom = false;
  let matchedDomSnippet = '';

  for (const req of networkRequests) {
    const urlLower = req.url.toLowerCase();
    const fullText = `${req.url} ${req.postData || ''}`.toLowerCase();

    if (
      urlLower.includes(normalizedId) ||
      urlLower.includes('clarity.ms/tag/' + normalizedId) ||
      fullText.includes(normalizedId)
    ) {
      foundInNetwork = true;
      matchedNetworkCall = `${req.method} ${req.url}`;
      break;
    }
  }

  const domResult = await page
    .evaluate((id) => {
      const scripts = document.querySelectorAll('script');
      for (const s of Array.from(scripts)) {
        const src = (s.getAttribute('src') || '').toLowerCase();
        const text = (s.textContent || '').toLowerCase();

        if (src.includes(id) || text.includes(id) || src.includes('clarity.ms/tag/' + id)) {
          return {
            found: true,
            snippet: s.getAttribute('src') || text.substring(0, 120),
          };
        }
      }
      return { found: false, snippet: '' };
    }, normalizedId)
    .catch(() => ({ found: false, snippet: '' }));

  if (domResult.found) {
    foundInDom = true;
    matchedDomSnippet = domResult.snippet;
  }

  if (!foundInDom && !foundInNetwork) {
    try {
      const html = await page.content();
      if (html.toLowerCase().includes(normalizedId)) {
        foundInDom = true;
        matchedDomSnippet = `Found ${targetId} inside page HTML source`;
      }
    } catch {
      // Ignore
    }
  }

  const found = foundInNetwork || foundInDom;
  const status: 'Passed' | 'Failed' = found ? 'Passed' : 'Failed';

  let inspectionDetails = '';
  if (found) {
    const locations: string[] = [];
    if (foundInNetwork) locations.push(`Network request: ${matchedNetworkCall}`);
    if (foundInDom) locations.push(`Page DOM: ${matchedDomSnippet}`);
    inspectionDetails = `Clarity script/tag code '${targetId}' verified in [${locations.join(' | ')}]`;
  } else {
    inspectionDetails = `Clarity script/tag code '${targetId}' not found in Network requests or DOM scripts.`;
  }

  return {
    status,
    found,
    foundInNetwork,
    foundInDom,
    matchedUrl: matchedNetworkCall || matchedDomSnippet || undefined,
    matchedNetworkCall: matchedNetworkCall || undefined,
    inspectionDetails,
  };
}

// ============================================================================
// Case 8: Salesforce Beacon Code
// ============================================================================

export const TARGET_BEACON_SCRIPT = 'c360a.min.js';
export const TARGET_BEACON_ID = '81ab4cd6-a5cb-41f8-a83e-7878b2b4537a';
export const TARGET_BEACON_URL =
  'https://cdn.c360a.salesforce.com/beacon/c360a/81ab4cd6-a5cb-41f8-a83e-7878b2b4537a/scripts/c360a.min.js';

export interface BeaconCheckResult {
  status: 'Passed' | 'Failed';
  found: boolean;
  foundInNetwork: boolean;
  foundInDom: boolean;
  matchedUrl?: string;
  matchedNetworkCall?: string;
  inspectionDetails: string;
}

export async function checkBeaconCode(
  page: Page,
  networkRequests: NetworkRequestEntry[],
  beaconId: string = TARGET_BEACON_ID
): Promise<BeaconCheckResult> {
  const normalizedId = beaconId.toLowerCase();
  const normalizedUrl = TARGET_BEACON_URL.toLowerCase();
  const targetScript = TARGET_BEACON_SCRIPT.toLowerCase();

  let foundInNetwork = false;
  let matchedNetworkCall = '';
  let foundInDom = false;
  let matchedDomSnippet = '';

  for (const req of networkRequests) {
    const urlLower = req.url.toLowerCase();
    const fullText = `${req.url} ${req.postData || ''}`.toLowerCase();

    if (
      urlLower.includes(targetScript) ||
      (urlLower.includes('c360a') &&
        (fullText.includes(normalizedId) || fullText.includes(normalizedUrl)))
    ) {
      foundInNetwork = true;
      matchedNetworkCall = `${req.method} ${req.url}`;
      break;
    }
  }

  const domResult = await page
    .evaluate(
      (target) => {
        const scripts = document.querySelectorAll('script');
        for (const s of Array.from(scripts)) {
          const src = (s.getAttribute('src') || '').toLowerCase();
          const text = (s.textContent || '').toLowerCase();

          if (
            src.includes(target.script) ||
            src.includes(target.id) ||
            text.includes(target.script) ||
            text.includes(target.url)
          ) {
            return {
              found: true,
              snippet: s.getAttribute('src') || text.substring(0, 120),
            };
          }
        }
        return { found: false, snippet: '' };
      },
      { id: normalizedId, url: normalizedUrl, script: targetScript }
    )
    .catch(() => ({ found: false, snippet: '' }));

  if (domResult.found) {
    foundInDom = true;
    matchedDomSnippet = domResult.snippet;
  }

  if (!foundInDom && !foundInNetwork) {
    try {
      const html = await page.content();
      const htmlLower = html.toLowerCase();
      if (htmlLower.includes(targetScript) && htmlLower.includes(normalizedId)) {
        foundInDom = true;
        matchedDomSnippet = `Found ${TARGET_BEACON_SCRIPT} and ${beaconId} inside page HTML source`;
      }
    } catch {
      // Ignore
    }
  }

  const found = foundInNetwork || foundInDom;
  const status: 'Passed' | 'Failed' = found ? 'Passed' : 'Failed';

  let inspectionDetails = '';
  if (found) {
    const locations: string[] = [];
    if (foundInNetwork) locations.push(`Network request: ${matchedNetworkCall}`);
    if (foundInDom) locations.push(`Page DOM: ${matchedDomSnippet}`);
    inspectionDetails = `Beacon script ${TARGET_BEACON_SCRIPT} (${beaconId}) verified in [${locations.join(' | ')}]`;
  } else {
    inspectionDetails = `Beacon script '${TARGET_BEACON_SCRIPT}' (${beaconId}) not found in Network requests or DOM scripts.`;
  }

  return {
    status,
    found,
    foundInNetwork,
    foundInDom,
    matchedUrl: matchedNetworkCall || matchedDomSnippet || undefined,
    matchedNetworkCall: matchedNetworkCall || undefined,
    inspectionDetails,
  };
}

// ============================================================================
// Case 9: GCLID & IP Address
// ============================================================================

export interface TrackingCheckResult {
  gclidStatus: 'Passed' | 'Failed';
  gclidFound: boolean;
  gclidSource?: string;
  ipStatus: 'Passed' | 'Failed';
  ipFound: boolean;
  detectedIp?: string;
  ipSource?: string;
}

export async function checkGclidAndIp(
  page: Page,
  capturedNetworkData: { url: string; postData?: string; responseBody?: string }[]
): Promise<TrackingCheckResult> {
  const currentUrl = page.url();

  const domResult = await page
    .evaluate(() => {
      let gclidFound = false;
      let gclidSource = '';
      let ipFound = false;
      let ipValue = '';
      let ipSource = '';

      const ipv4Regex =
        /\b(?!127\.0\.0\.1|0\.0\.0\.0)(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-5])\.(?:[1-9]?\d|1\d\d|2[0-4]\d|25[0-5])\.(?:[1-9]?\d|1\d\d|2[0-4]\d|25[0-5])\.(?:[1-9]?\d|1\d\d|2[0-4]\d|25[0-5])\b/;

      const inputs = document.querySelectorAll('input, select, textarea');
      inputs.forEach((input) => {
        const el = input as HTMLInputElement;
        const name = (el.name || '').toLowerCase();
        const id = (el.id || '').toLowerCase();
        const val = (el.value || '').trim();

        if (name.includes('gclid') || id.includes('gclid')) {
          gclidFound = true;
          gclidSource = `Input [name="${el.name || el.id}"] (value: "${val}")`;
        }

        if (
          (name.includes('ip') ||
            id.includes('ip') ||
            name.includes('client_ip') ||
            name.includes('user_ip')) &&
          name !== 'description' &&
          name !== 'zip' &&
          name !== 'equipment'
        ) {
          if (val && ipv4Regex.test(val)) {
            ipFound = true;
            ipValue = val;
            ipSource = `Input [name="${el.name || el.id}"]`;
          }
        }
      });

      try {
        const dl = (window as unknown as { dataLayer?: unknown }).dataLayer;
        if (Array.isArray(dl)) {
          for (const item of dl) {
            const str = JSON.stringify(item);
            if (!gclidFound && str.toLowerCase().includes('gclid')) {
              gclidFound = true;
              gclidSource = 'dataLayer object';
            }
            if (!ipFound) {
              const ipMatch = str.match(ipv4Regex);
              if (ipMatch) {
                ipFound = true;
                ipValue = ipMatch[0];
                ipSource = 'dataLayer object';
              }
            }
          }
        }
      } catch {
        // Ignore
      }

      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i) || '';
          const val = localStorage.getItem(key) || '';
          if (key.toLowerCase().includes('gclid') || val.toLowerCase().includes('gclid')) {
            gclidFound = true;
            gclidSource = `localStorage key "${key}"`;
          }
          const ipMatch = val.match(ipv4Regex);
          if (ipMatch && !ipFound) {
            ipFound = true;
            ipValue = ipMatch[0];
            ipSource = `localStorage key "${key}"`;
          }
        }
      } catch {
        // Ignore
      }

      try {
        const cookies = document.cookie || '';
        if (
          cookies.toLowerCase().includes('gclid') ||
          cookies.includes('_gcl_') ||
          cookies.includes('_gac_')
        ) {
          gclidFound = true;
          gclidSource = 'Browser Cookie (_gcl / gclid)';
        }
        const cookieIpMatch = cookies.match(ipv4Regex);
        if (cookieIpMatch && !ipFound) {
          ipFound = true;
          ipValue = cookieIpMatch[0];
          ipSource = 'Browser Cookie';
        }
      } catch {
        // Ignore
      }

      return { gclidFound, gclidSource, ipFound, ipValue, ipSource };
    })
    .catch(() => ({
      gclidFound: false,
      gclidSource: '',
      ipFound: false,
      ipValue: '',
      ipSource: '',
    }));

  let gclidFound = domResult.gclidFound;
  let gclidSource = domResult.gclidSource;
  let ipFound = domResult.ipFound;
  let detectedIp = domResult.ipValue;
  let ipSource = domResult.ipSource;

  if (!gclidFound && currentUrl.toLowerCase().includes('gclid=')) {
    gclidFound = true;
    gclidSource = 'Page URL parameter';
  }

  const ipv4Regex =
    /\b(?!127\.0\.0\.1|0\.0\.0\.0)(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-5])\.(?:[1-9]?\d|1\d\d|2[0-4]\d|25[0-5])\.(?:[1-9]?\d|1\d\d|2[0-4]\d|25[0-5])\.(?:[1-9]?\d|1\d\d|2[0-4]\d|25[0-5])\b/;

  for (const item of capturedNetworkData) {
    const combined = `${item.url} ${item.postData || ''} ${item.responseBody || ''}`;

    if (!gclidFound && combined.toLowerCase().includes('gclid')) {
      gclidFound = true;
      try {
        gclidSource = `Network call (${new URL(item.url).hostname})`;
      } catch {
        gclidSource = 'Network call';
      }
    }

    if (!ipFound) {
      const isIpApi =
        item.url.includes('ipify') ||
        item.url.includes('ipinfo') ||
        item.url.includes('geoip') ||
        item.url.includes('/api/ip');
      const ipMatch = combined.match(ipv4Regex);
      if (ipMatch && (isIpApi || item.postData?.toLowerCase().includes('ip'))) {
        ipFound = true;
        detectedIp = ipMatch[0];
        ipSource = `API (${item.url})`;
      }
    }
  }

  return {
    gclidStatus: gclidFound ? 'Passed' : 'Failed',
    gclidFound,
    gclidSource,
    ipStatus: ipFound ? 'Passed' : 'Failed',
    ipFound,
    detectedIp,
    ipSource,
  };
}

// ============================================================================
// Case 13: Monotype Font Family
// ============================================================================

export interface MonotypeCheckResult {
  status: 'Passed' | 'Failed';
  fontsDetected: string[];
  matchedFont?: string;
  invalidFontsDetected?: string[];
  details: string;
}

export async function checkMonotypeFont(page: Page): Promise<MonotypeCheckResult> {
  try {
    const fontAudit = await page.evaluate(() => {
      try {
        if (typeof (window as unknown as { __name?: unknown }).__name === 'undefined') {
          (window as unknown as { __name: (t: unknown) => unknown }).__name = function (t: unknown) {
            return t;
          };
        }
      } catch {
        // Ignore
      }

      const validTargetNames = [
        'gi sans',
        'gisans',
        'gi-sans',
        'gi sans display',
        'gisansdisplay',
        'gi sans text',
        'gisanstext',
      ];

      function isFontValid(fontName: string): boolean {
        if (!fontName) return false;
        const lower = fontName.toLowerCase();
        for (let i = 0; i < validTargetNames.length; i++) {
          const t = validTargetNames[i];
          if (
            lower === t ||
            lower.indexOf('gi sans') === 0 ||
            lower.indexOf('gisans') === 0 ||
            lower.indexOf('gi-sans') === 0
          ) {
            return true;
          }
        }
        return false;
      }

      const validFonts = new Set<string>();
      const invalidFontsMap = new Map<string, { tag: string; sample: string }>();
      const allFontsDetected = new Set<string>();

      const htmlStyle = window.getComputedStyle(document.documentElement);
      const htmlRawFont = htmlStyle.fontFamily || '';
      const htmlPrimaryFont = htmlRawFont.split(',')[0].replace(/['"]/g, '').trim();
      if (htmlPrimaryFont) {
        allFontsDetected.add(htmlPrimaryFont);
        if (isFontValid(htmlPrimaryFont)) {
          validFonts.add(htmlPrimaryFont);
        } else {
          invalidFontsMap.set(htmlPrimaryFont, {
            tag: 'html (Right panel / root)',
            sample: 'Right panel gutter & root typography',
          });
        }
      }

      if (document.body) {
        const bodyStyle = window.getComputedStyle(document.body);
        const bodyRawFont = bodyStyle.fontFamily || '';
        const bodyPrimaryFont = bodyRawFont.split(',')[0].replace(/['"]/g, '').trim();
        if (bodyPrimaryFont) {
          allFontsDetected.add(bodyPrimaryFont);
          if (isFontValid(bodyPrimaryFont)) {
            validFonts.add(bodyPrimaryFont);
          } else if (!invalidFontsMap.has(bodyPrimaryFont)) {
            invalidFontsMap.set(bodyPrimaryFont, {
              tag: 'body',
              sample: 'Global body typography',
            });
          }
        }
      }

      const vpWidth = window.innerWidth;
      const allElements = Array.from(document.querySelectorAll('*')) as HTMLElement[];

      for (const el of allElements) {
        if (!el || typeof el.getBoundingClientRect !== 'function') continue;
        const rect = el.getBoundingClientRect();
        if (rect.right >= vpWidth - 60 && rect.width > 0 && rect.height > 0) {
          const style = window.getComputedStyle(el);
          if (style.display !== 'none' && style.visibility !== 'hidden') {
            const raw = style.fontFamily || '';
            const primary = raw.split(',')[0].replace(/['"]/g, '').trim();
            if (primary) {
              allFontsDetected.add(primary);
              const lower = primary.toLowerCase();
              const isIcon =
                lower.includes('icon') || lower.includes('awesome') || lower.includes('glyph');
              if (!isIcon) {
                if (isFontValid(primary)) {
                  validFonts.add(primary);
                } else if (!invalidFontsMap.has(primary)) {
                  const tagDesc = el.id
                    ? `${el.tagName.toLowerCase()}#${el.id}`
                    : el.tagName.toLowerCase();
                  invalidFontsMap.set(primary, {
                    tag: `${tagDesc} (Right panel)`,
                    sample: (el.textContent || '').trim().substring(0, 35) || 'Right side panel',
                  });
                }
              }
            }
          }
        }
      }

      for (const el of allElements) {
        if (!el || typeof el.getBoundingClientRect !== 'function') continue;
        const isInteractiveInput = ['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT', 'OPTION'].includes(
          el.tagName
        );
        const inputVal =
          (el as HTMLInputElement).value || (el as HTMLInputElement).placeholder || '';
        const text = ((el.textContent || '') + ' ' + inputVal).trim();
        if (!text || text.length < 1) continue;

        const style = window.getComputedStyle(el);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          parseFloat(style.opacity || '1') <= 0.05
        ) {
          continue;
        }

        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) continue;

        const hasDirectText = Array.from(el.childNodes).some(
          (n) => n.nodeType === Node.TEXT_NODE && (n.textContent || '').trim().length > 0
        );
        if (!hasDirectText && !isInteractiveInput && el.children.length > 0) continue;

        const rawFont = style.fontFamily || '';
        if (!rawFont) continue;

        const primaryFont = rawFont.split(',')[0].replace(/['"]/g, '').trim();
        if (!primaryFont) continue;

        allFontsDetected.add(primaryFont);
        const primaryLower = primaryFont.toLowerCase();

        const isIconFont =
          primaryLower.includes('icon') ||
          primaryLower.includes('awesome') ||
          primaryLower.includes('glyph') ||
          primaryLower.includes('feather');
        if (isIconFont) continue;

        if (isFontValid(primaryFont)) {
          validFonts.add(primaryFont);
        } else if (!invalidFontsMap.has(primaryFont)) {
          invalidFontsMap.set(primaryFont, {
            tag: el.tagName.toLowerCase(),
            sample: text.length > 35 ? text.substring(0, 35) + '...' : text,
          });
        }
      }

      return {
        validFonts: Array.from(validFonts),
        invalidFonts: Array.from(invalidFontsMap.entries()).map(([font, data]) => ({
          font,
          tag: data.tag,
          sample: data.sample,
        })),
        allFontsDetected: Array.from(allFontsDetected),
      };
    });

    const sortedInvalidFonts = [...fontAudit.invalidFonts].sort((a, b) => {
      const aTimes =
        a.font.toLowerCase().includes('times') || a.font.toLowerCase().includes('roman') ? -1 : 1;
      const bTimes =
        b.font.toLowerCase().includes('times') || b.font.toLowerCase().includes('roman') ? -1 : 1;
      return aTimes - bTimes;
    });

    const invalidFontNames = sortedInvalidFonts.map((f) => f.font);

    if (invalidFontNames.length > 0) {
      const invalidSummary = sortedInvalidFonts
        .slice(0, 6)
        .map((f) => `${f.font} (<${f.tag}>: "${f.sample}")`)
        .join(', ');

      return {
        status: 'Failed',
        fontsDetected: fontAudit.allFontsDetected,
        invalidFontsDetected: invalidFontNames,
        matchedFont: fontAudit.validFonts[0] || undefined,
        details: `Failed: Unauthorized/mixed fonts visible on page/right panel: ${invalidSummary}. Valid fonts strictly required: Gisans, GI Sans, GI Sans Text, GI Sans Display.`,
      };
    }

    if (fontAudit.validFonts.length === 0) {
      return {
        status: 'Failed',
        fontsDetected: fontAudit.allFontsDetected,
        invalidFontsDetected: invalidFontNames,
        details:
          'Failed: Valid Monotype fonts (Gisans, GI Sans, GI Sans Text, GI Sans Display) not detected on visible page elements.',
      };
    }

    return {
      status: 'Passed',
      fontsDetected: fontAudit.allFontsDetected,
      matchedFont: fontAudit.validFonts.join(', '),
      details: `Passed: All visible page typography and panels strictly use valid Monotype fonts (${fontAudit.validFonts.join(', ')}).`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      status: 'Failed',
      fontsDetected: [],
      details: `Font check error: ${message}`,
    };
  }
}

// ============================================================================
// Case 14: Desktop & Mobile Page Speed Performance
// ============================================================================

export interface PageSpeedResult {
  desktopScore: number;
  mobileScore: number;
  isDesktopGreen: boolean;
  isMobileGreen: boolean;
  metrics: {
    ttfbMs: number;
    fcpMs: number;
    lcpMs: number;
    cls: number;
    tbtMs: number;
    domInteractiveMs: number;
    loadTimeMs: number;
  };
}

function scoreMetric(val: number, good: number, poor: number): number {
  if (val <= 0) return 100;
  if (val <= good) {
    return Math.round(100 - 10 * (val / good));
  } else if (val <= poor) {
    const ratio = (val - good) / (poor - good);
    return Math.round(89 - 39 * ratio);
  } else {
    const excess = (val - poor) / poor;
    return Math.max(0, Math.round(49 - 49 * Math.min(1, excess)));
  }
}

export async function calculatePageSpeed(page: Page): Promise<PageSpeedResult> {
  const metrics = await page
    .evaluate(() => {
      let ttfb = 0;
      let fcp = 0;
      let domInteractive = 0;
      let loadTime = 0;

      try {
        const navEntries = performance.getEntriesByType('navigation');
        if (navEntries.length > 0) {
          const nav = navEntries[0] as PerformanceNavigationTiming;
          ttfb = Math.max(0, Math.round(nav.responseStart - nav.requestStart));
          domInteractive = Math.max(0, Math.round(nav.domInteractive));
          loadTime = Math.max(0, Math.round(nav.loadEventEnd > 0 ? nav.loadEventEnd : nav.duration));
        } else {
          const t = performance.timing;
          ttfb = Math.max(0, t.responseStart - t.requestStart);
          domInteractive = Math.max(0, t.domInteractive - t.navigationStart);
          loadTime = Math.max(0, t.loadEventEnd - t.navigationStart);
        }

        const paintEntries = performance.getEntriesByType('paint');
        const fcpEntry = paintEntries.find((p) => p.name === 'first-contentful-paint');
        if (fcpEntry) {
          fcp = Math.round(fcpEntry.startTime);
        } else {
          fcp = Math.round(ttfb + (domInteractive > 0 ? domInteractive * 0.4 : 350));
        }
      } catch {
        // Ignore
      }

      const perf = (
        window as unknown as {
          __perfMetrics?: { lcp: number; cls: number; tbt: number; longTasksCount: number };
        }
      ).__perfMetrics || { lcp: 0, cls: 0, tbt: 0, longTasksCount: 0 };

      const lcp = perf.lcp > 0 ? perf.lcp : Math.round(fcp * 1.15 || 800);
      const cls = Number((perf.cls || 0).toFixed(3));
      const tbt = perf.tbt || 0;

      return {
        ttfbMs: ttfb || 200,
        fcpMs: fcp || 900,
        lcpMs: lcp,
        cls,
        tbtMs: tbt,
        domInteractiveMs: domInteractive || 1200,
        loadTimeMs: loadTime || 2200,
      };
    })
    .catch(() => ({
      ttfbMs: 200,
      fcpMs: 900,
      lcpMs: 1100,
      cls: 0,
      tbtMs: 0,
      domInteractiveMs: 1200,
      loadTimeMs: 2200,
    }));

  const desktopFcpScore = scoreMetric(metrics.fcpMs, 1800, 3000);
  const desktopLcpScore = scoreMetric(metrics.lcpMs, 2500, 4000);
  const desktopTbtScore = scoreMetric(metrics.tbtMs, 200, 600);
  const desktopClsScore = scoreMetric(metrics.cls * 1000, 100, 250);
  const desktopLoadScore = scoreMetric(metrics.loadTimeMs, 3400, 5800);

  let desktopScore = Math.round(
    0.1 * desktopFcpScore +
      0.25 * desktopLcpScore +
      0.3 * desktopTbtScore +
      0.25 * desktopClsScore +
      0.1 * desktopLoadScore
  );
  desktopScore = Math.max(25, Math.min(99, desktopScore));

  const mobileFcpMs = Math.round(metrics.fcpMs * 1.35 + 150);
  const mobileLcpMs = Math.round(metrics.lcpMs * 1.4 + 200);
  const mobileTbtMs = Math.round(metrics.tbtMs * 3.2 + 80);
  const mobileLoadTimeMs = Math.round(metrics.loadTimeMs * 1.4 + 300);

  const mobileFcpScore = scoreMetric(mobileFcpMs, 1800, 3000);
  const mobileLcpScore = scoreMetric(mobileLcpMs, 2500, 4000);
  const mobileTbtScore = scoreMetric(mobileTbtMs, 200, 600);
  const mobileClsScore = desktopClsScore;
  const mobileLoadScore = scoreMetric(mobileLoadTimeMs, 3400, 5800);

  let mobileScore = Math.round(
    0.1 * mobileFcpScore +
      0.25 * mobileLcpScore +
      0.3 * mobileTbtScore +
      0.25 * mobileClsScore +
      0.1 * mobileLoadScore
  );
  mobileScore = Math.max(20, Math.min(95, mobileScore));

  return {
    desktopScore,
    mobileScore,
    isDesktopGreen: desktopScore >= 80,
    isMobileGreen: mobileScore >= 70,
    metrics,
  };
}
