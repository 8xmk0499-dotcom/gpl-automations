import { Frame, Locator, Page, Request, Response } from 'playwright-core';
import { CapturedForm } from '../types';

export interface EnteredNameInfo {
  mode: 'single' | 'two';
  enteredFirstName: string;
  enteredLastName: string;
  enteredFullName: string;
}

export interface FormSubmissionResult {
  formSubmissionStatus: string;
  payload: string;
  apiResponse: string;
  formsFound: CapturedForm[];
  thankYouPageDetected: boolean;
  thankYouUrl?: string;
  redirectedBackToOriginal: boolean;
  details: string;
  enteredNameInfo?: EnteredNameInfo;
  hasRealPayload?: boolean;
}

export function generateTestEmail(): string {
  const randomSuffix = Math.floor(Math.random() * 90000 + 10000);
  return `testlead${randomSuffix}@gmail.com`;
}

const NON_SUBMISSION_HOST_PATTERNS = [
  'google.com',
  'google.co.in',
  'googleadservices.com',
  'doubleclick.net',
  'googletagmanager.com',
  'google-analytics.com',
  'analytics.google.com',
  'maps.googleapis.com',
  'places.googleapis.com',
  'googleapis.com',
  'gstatic.com',
  'clarity.ms',
  'facebook.com',
  'connect.facebook.net',
  'bing.com',
  'linkedin.com',
  'twitter.com',
  'analytics.twitter.com',
  't.co',
  'taboola.com',
  'evergage.com',
  'c360a.salesforce.com',
  'openai.com',
  'a.run.app',
  'on.aws',
  'ipify.org',
];

const STATIC_ASSET_EXTENSIONS = [
  '.js',
  '.css',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.webp',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.ico',
  '.mp4',
  '.pdf',
];

export function isNonSubmissionApiUrl(url: string): boolean {
  if (!url) return true;
  const lower = url.toLowerCase();
  const pathOnly = lower.split('?')[0].split('#')[0];
  if (STATIC_ASSET_EXTENSIONS.some((ext) => pathOnly.endsWith(ext))) {
    return true;
  }
  return NON_SUBMISSION_HOST_PATTERNS.some((host) => lower.includes(host));
}

export function isLeadEnquiryResponse(url: string, text: string): boolean {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (
    trimmed.startsWith('<') ||
    trimmed.startsWith('(function') ||
    trimmed.startsWith('var ') ||
    trimmed.startsWith('!function') ||
    trimmed.startsWith('function') ||
    trimmed.includes('WebAuthenticateResponse')
  ) {
    return false;
  }
  if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) {
    return false;
  }
  if (isNonSubmissionApiUrl(url)) {
    return false;
  }
  const urlLower = url.toLowerCase();
  if (urlLower.includes('authentication') || urlLower.includes('/web/events/')) {
    return false;
  }
  if (
    urlLower.includes('/api/enquiry') ||
    urlLower.includes('enquiry') ||
    urlLower.includes('/lead')
  ) {
    return true;
  }
  if (
    trimmed.includes('PropStrength') ||
    trimmed.includes('ENQ - ') ||
    (trimmed.includes('"Id"') && trimmed.includes('"Name"'))
  ) {
    return true;
  }
  return false;
}

function getCaseInsensitiveProp(obj: Record<string, unknown>, candidates: string[]): unknown {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of candidates) {
    if (lowerMap.has(key.toLowerCase())) {
      return lowerMap.get(key.toLowerCase());
    }
  }
  return undefined;
}

export function extractPayloadNameFields(
  payload: unknown
): { firstName: string; lastName: string } | null {
  if (!payload) return null;

  const firstKeys = [
    'firstName',
    'first_name',
    'fname',
    'txt_firstname',
    'propstrength__first_name__c',
  ];
  const lastKeys = [
    'lastName',
    'last_name',
    'lname',
    'txt_lastname',
    'propstrength__last_name__c',
  ];

  const inspectObject = (obj: unknown): { firstName: string; lastName: string } | null => {
    if (!obj || typeof obj !== 'object') return null;
    const rec = obj as Record<string, unknown>;
    const containers = [rec.formData, rec.data, rec.lead, rec].filter(
      (c): c is Record<string, unknown> => Boolean(c && typeof c === 'object' && !Array.isArray(c))
    );
    for (const c of containers) {
      const fn = getCaseInsensitiveProp(c, firstKeys);
      const ln = getCaseInsensitiveProp(c, lastKeys);
      if (fn !== undefined || ln !== undefined) {
        return {
          firstName: fn == null ? '' : String(fn).trim(),
          lastName: ln == null ? '' : String(ln).trim(),
        };
      }
    }
    return null;
  };

  if (typeof payload === 'object') {
    return inspectObject(payload);
  }

  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed || trimmed === 'Not Found') return null;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return inspectObject(JSON.parse(trimmed));
      } catch {
        // Ignore parse error
      }
    }
    if (trimmed.includes('=')) {
      const params = new URLSearchParams(trimmed);
      let fn: string | null = null;
      let ln: string | null = null;
      for (const [k, v] of params.entries()) {
        const kl = k.toLowerCase();
        if (fn === null && firstKeys.some((fk) => fk.toLowerCase() === kl)) fn = v;
        if (ln === null && lastKeys.some((lk) => lk.toLowerCase() === kl)) ln = v;
      }
      if (fn !== null || ln !== null) {
        return {
          firstName: (fn || '').trim(),
          lastName: (ln || '').trim(),
        };
      }
    }
  }

  return null;
}

const SUB_ID_PARAM_NAMES = ['sub_id', 'subid', 'sub-id'];
const INVALID_SUB_ID_VALUES = new Set(['', 'undefined', 'null', 'nan', 'none', 'false']);

export function extractSubIdFromUrl(url?: string): { present: boolean; value: string } {
  if (!url) return { present: false, value: '' };
  try {
    const parsed = new URL(url);
    const paramLists: URLSearchParams[] = [parsed.searchParams];
    const hashQueryIdx = parsed.hash.indexOf('?');
    if (hashQueryIdx !== -1) {
      paramLists.push(new URLSearchParams(parsed.hash.slice(hashQueryIdx + 1)));
    }
    for (const params of paramLists) {
      for (const target of SUB_ID_PARAM_NAMES) {
        for (const [k, v] of params.entries()) {
          if (k.toLowerCase() === target) {
            const cleaned = v.trim();
            return {
              present: !INVALID_SUB_ID_VALUES.has(cleaned.toLowerCase()),
              value: cleaned,
            };
          }
        }
      }
    }
  } catch {
    const m = url.match(/[?&#]sub[-_]?id=([^&#]*)/i);
    if (m) {
      const cleaned = decodeURIComponent(m[1]).trim();
      return {
        present: !INVALID_SUB_ID_VALUES.has(cleaned.toLowerCase()),
        value: cleaned,
      };
    }
  }
  return { present: false, value: '' };
}

export function extractResponseRecordId(response: unknown): string {
  if (!response) return '';
  if (typeof response === 'object') {
    const parsed = response as Record<string, unknown> | Array<Record<string, unknown>>;
    const rec = Array.isArray(parsed)
      ? parsed[0]
      : ((parsed?.data || parsed?.record || parsed) as Record<string, unknown> | undefined);
    const idVal = rec?.Id ?? rec?.id ?? rec?.ID;
    return idVal ? String(idVal).trim() : '';
  }
  if (typeof response === 'string') {
    const trimmed = response.trim();
    if (!trimmed) return '';
    try {
      const parsed = JSON.parse(trimmed) as
        | Record<string, unknown>
        | Array<Record<string, unknown>>;
      const rec = Array.isArray(parsed)
        ? parsed[0]
        : ((parsed?.data || parsed?.record || parsed) as Record<string, unknown> | undefined);
      const idVal = rec?.Id ?? rec?.id ?? rec?.ID;
      if (idVal) return String(idVal).trim();
    } catch {
      // Ignore
    }
    const m = trimmed.match(/"Id"\s*:\s*"([^"]+)"/i);
    if (m) return m[1].trim();
  }
  return '';
}

export function validateNamePayload(
  entered: EnteredNameInfo,
  payload: unknown
): { valid: boolean; error?: string } {
  const nameFields = extractPayloadNameFields(payload);
  if (!nameFields) return { valid: true };

  const pf = nameFields.firstName.trim();
  const pl = nameFields.lastName.trim();
  const pfLower = pf.toLowerCase();
  const plLower = pl.toLowerCase();

  const words = entered.enteredFullName.trim().split(/\s+/).filter(Boolean);
  const isSingleWord = entered.mode === 'single' || words.length <= 1;

  if (isSingleWord) {
    const singleWord = (words[0] || entered.enteredFirstName || entered.enteredLastName || '')
      .trim()
      .toLowerCase();
    if (pf && !pl) {
      return { valid: false, error: 'Form filled without last name' };
    }
    if (!pf && plLower === singleWord) {
      return { valid: true };
    }
    if (!pf && !pl) {
      return { valid: false, error: 'Form filled without last name' };
    }
    return { valid: true };
  }

  const ef = (entered.enteredFirstName || words[0] || '').trim().toLowerCase();
  const el = (entered.enteredLastName || words.slice(1).join(' ') || '').trim().toLowerCase();
  const full = entered.enteredFullName.trim().toLowerCase();

  if (pfLower === ef && plLower === el) {
    return { valid: true };
  }
  if (pfLower === el && plLower === ef) {
    return { valid: false, error: 'Form filled with misplaced first & last name' };
  }
  if (!pl && (pfLower === full || (pfLower.includes(ef) && pfLower.includes(el)))) {
    return { valid: false, error: 'Form filled without last name/both words stored as first name' };
  }
  if (pf && !pl) {
    return { valid: false, error: 'Form filled without last name' };
  }
  return { valid: true };
}

export function validateThankYouSubId(
  thankYouUrl: string | undefined,
  response: unknown
): { valid: boolean; error?: string } {
  if (!thankYouUrl) return { valid: true };
  const urlLower = thankYouUrl.toLowerCase();
  const isThankYouLink =
    urlLower.includes('thank-you') || urlLower.includes('thankyou') || urlLower.includes('sub_id=');
  if (!isThankYouLink) return { valid: true };

  const sub = extractSubIdFromUrl(thankYouUrl);
  const respId = extractResponseRecordId(response);
  const invalidPlaceholders = new Set(['', 'undefined', 'null', 'nan', 'none', 'false']);

  if (!sub.present || invalidPlaceholders.has(sub.value.toLowerCase()) || !respId) {
    return { valid: false, error: 'Sub id is not matching with response/missing' };
  }

  if (sub.value !== respId) {
    return { valid: false, error: 'Sub id is not matching with response' };
  }

  return { valid: true };
}

export function validateFormSubmissionRules(params: {
  enteredNameInfo: EnteredNameInfo;
  payload: unknown;
  apiResponse: unknown;
  hasRealPayload: boolean;
  thankYouUrl?: string;
  thankYouPageDetected: boolean;
  anySubmitted: boolean;
  requireSubIdOnly?: boolean;
}): { status: string; reasons: string[] } {
  if (!params.anySubmitted) {
    return { status: 'Not Found', reasons: [] };
  }

  if (params.requireSubIdOnly) {
    const sub = extractSubIdFromUrl(params.thankYouUrl);
    if (sub.present && sub.value) {
      return { status: 'Passed', reasons: [] };
    }
    return {
      status: 'Failed',
      reasons: ['Sub id not found in thank-you page URL slug'],
    };
  }

  const responseId = extractResponseRecordId(params.apiResponse);
  const baseSuccess = params.thankYouPageDetected || Boolean(responseId);

  if (!baseSuccess) {
    return { status: 'Failed', reasons: [] };
  }

  const reasons: string[] = [];

  if (params.hasRealPayload) {
    const nameCheck = validateNamePayload(params.enteredNameInfo, params.payload);
    if (!nameCheck.valid && nameCheck.error) {
      reasons.push(nameCheck.error);
    }
  }

  if (params.thankYouUrl) {
    const subIdCheck = validateThankYouSubId(params.thankYouUrl, params.apiResponse);
    if (!subIdCheck.valid && subIdCheck.error) {
      reasons.push(subIdCheck.error);
    }
  }

  if (reasons.length > 0) {
    return { status: `Failed (${reasons.join('; ')})`, reasons };
  }

  return { status: 'Passed', reasons: [] };
}

export async function closeOpenPopups(page: Page): Promise<boolean> {
  try {
    const wasClosed = await page.evaluate(() => {
      let closed = false;
      const candidates = Array.from(
        document.querySelectorAll(
          'button, a, div[role="button"], span[role="button"], [class*="close"], [aria-label*="close" i], [id*="close" i], [class*="btn-close" i], [class*="modal-close" i], [class*="popup-close" i]'
        )
      );

      for (const el of candidates) {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;

        const cls = (el.className || '').toString().toLowerCase();
        const aria = (el.getAttribute('aria-label') || '').toLowerCase();
        const txt = ((el as HTMLElement).innerText || el.textContent || '').trim();
        const id = (el.id || '').toLowerCase();

        const isClose =
          cls.includes('modalclose') ||
          cls.includes('close__btn') ||
          cls.includes('close-btn') ||
          cls.includes('popup-close') ||
          cls.includes('btn-close') ||
          cls.includes('close_btn') ||
          cls.includes('icon-close') ||
          cls.includes('dialog-close') ||
          cls.includes('mfp-close') ||
          cls.includes('fancybox-close') ||
          aria === 'close' ||
          aria.includes('close dialog') ||
          aria.includes('close modal') ||
          aria.includes('close popup') ||
          aria.includes('dismiss') ||
          id.includes('close') ||
          txt === '×' ||
          txt === '✕' ||
          txt === '✖' ||
          txt.toLowerCase() === 'close' ||
          txt.toLowerCase() === 'dismiss' ||
          txt.toLowerCase() === 'no thanks' ||
          txt.toLowerCase() === 'skip';

        if (isClose) {
          try {
            (el as HTMLElement).click();
            closed = true;
          } catch {
            // Ignore click errors
          }
        }
      }
      return closed;
    });

    if (wasClosed) {
      await page.waitForTimeout(250);
      return true;
    }

    const hasModal = await page.evaluate(() => {
      const openDialogs = document.querySelectorAll(
        'dialog[open], .modal.show, .modal.in, div[style*="display: block"][class*="modal"], [role="dialog"], .popup.active, .popup.show'
      );
      return openDialogs.length > 0;
    });

    if (hasModal) {
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(200);
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

export async function stopAndClosePopupIfOpen(page: Page): Promise<boolean> {
  try {
    const isPopupVisible = await page
      .evaluate(() => {
        const popups = Array.from(
          document.querySelectorAll(
            '.modal.show, .modal.in, [role="dialog"], [role="alertdialog"], .popup.active, .popup.show, [class*="popup"][style*="display: block"], [class*="modal"][style*="display: block"], .sweet-alert, .swal2-container, div[class*="backdrop"]'
          )
        );

        for (const m of popups) {
          const style = window.getComputedStyle(m);
          if (style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0') {
            const rect = m.getBoundingClientRect();
            if (rect.width > 60 && rect.height > 60) {
              return true;
            }
          }
        }
        return false;
      })
      .catch(() => false);

    if (isPopupVisible) {
      const closed = await closeOpenPopups(page);
      await page.waitForTimeout(300);
      return closed;
    }

    return await closeOpenPopups(page);
  } catch {
    return false;
  }
}

async function fillInputFast(
  page: Page,
  loc: Locator,
  value: string
): Promise<boolean> {
  try {
    await stopAndClosePopupIfOpen(page);

    if (await loc.isVisible({ timeout: 1200 }).catch(() => false)) {
      await loc.scrollIntoViewIfNeeded({ timeout: 1200 }).catch(() => {});
      await stopAndClosePopupIfOpen(page);
      await loc.focus().catch(() => {});
      await loc.fill('').catch(() => {});
      await loc.pressSequentially(value, { delay: 10 }).catch(async () => {
        await stopAndClosePopupIfOpen(page);
        await loc.fill(value).catch(() => {});
      });
      await page.waitForTimeout(80);
      await stopAndClosePopupIfOpen(page);
      return true;
    }
  } catch {
    await stopAndClosePopupIfOpen(page);
    try {
      if (await loc.isVisible({ timeout: 800 }).catch(() => false)) {
        await loc.fill(value).catch(() => {});
        return true;
      }
    } catch {
      // Ignore
    }
  }
  return false;
}

async function selectDropdownFast(
  page: Page,
  loc: Locator,
  option: { index?: number; label?: string; value?: string }
): Promise<boolean> {
  try {
    await stopAndClosePopupIfOpen(page);

    if (await loc.isVisible({ timeout: 1200 }).catch(() => false)) {
      await loc.scrollIntoViewIfNeeded({ timeout: 1200 }).catch(() => {});
      await stopAndClosePopupIfOpen(page);
      await loc.focus().catch(() => {});

      if (option.label || option.value) {
        const matchedIndex = await loc
          .evaluate(
            (el: HTMLSelectElement, opt: { label?: string; value?: string }) => {
              const targetLabel = (opt.label || '').toLowerCase();
              const targetVal = (opt.value || '').toLowerCase();
              const isIndia = targetLabel === 'india' || targetVal === 'india';

              for (let idx = 0; idx < el.options.length; idx++) {
                const oText = (el.options[idx].text || '').trim().toLowerCase();
                const oVal = (el.options[idx].value || '').trim().toLowerCase();
                if ((targetLabel && oText === targetLabel) || (targetVal && oVal === targetVal)) {
                  return idx;
                }
              }
              for (let idx = 0; idx < el.options.length; idx++) {
                const oText = (el.options[idx].text || '').trim().toLowerCase();
                const oVal = (el.options[idx].value || '').trim().toLowerCase();
                if (isIndia) {
                  if (
                    oText.includes('india') ||
                    oVal === 'in' ||
                    oVal === '+91' ||
                    oVal === '91' ||
                    oText.includes('+91')
                  ) {
                    return idx;
                  }
                } else if (targetLabel && oText.includes(targetLabel)) {
                  return idx;
                }
              }
              return -1;
            },
            { label: option.label, value: option.value }
          )
          .catch(() => -1);

        if (matchedIndex >= 0) {
          await loc.selectOption({ index: matchedIndex }).catch(() => {});
        } else if (option.label !== 'India' && option.index !== undefined) {
          await loc.selectOption({ index: option.index }).catch(() => {});
        }
      } else if (option.index !== undefined) {
        await loc.selectOption({ index: option.index }).catch(() => {});
      }

      await page.waitForTimeout(80);
      await stopAndClosePopupIfOpen(page);
      return true;
    }
  } catch {
    await stopAndClosePopupIfOpen(page);
  }
  return false;
}

async function isIndianCountryCodePresentByDefault(form: Locator): Promise<boolean> {
  try {
    return await form.evaluate((formEl: HTMLElement) => {
      const isIndiaText = (s: string | null | undefined): boolean => {
        if (!s) return false;
        const clean = s.trim().toLowerCase();
        return (
          clean.includes('+91') ||
          clean.includes('india') ||
          clean === '91' ||
          clean === 'ind' ||
          clean === 'in' ||
          clean.startsWith('+91') ||
          clean.startsWith('91') ||
          clean.includes('(in)') ||
          clean.includes('(ind)')
        );
      };

      const countrySelects = formEl.querySelectorAll(
        'select[name*="country" i], select[id*="country" i], select[name*="code" i], select[name*="dial" i]'
      );
      let hasExplicitNonIndiaCountrySelect = false;
      for (const sel of Array.from(countrySelects) as HTMLSelectElement[]) {
        const opt = sel.options[sel.selectedIndex];
        if (opt && (isIndiaText(opt.text) || isIndiaText(opt.value))) {
          return true;
        }
        if (opt && opt.value && opt.value !== '0' && !opt.text.toLowerCase().includes('select')) {
          hasExplicitNonIndiaCountrySelect = true;
        }
      }
      if (hasExplicitNonIndiaCountrySelect) {
        return false;
      }

      const flagEl = formEl.querySelector(
        '.iti__selected-flag, .selected-flag, [class*="selected-flag"], [class*="iti__flag"], .iti__selected-dial-code'
      );
      if (flagEl) {
        const title = flagEl.getAttribute('title') || '';
        const aria = flagEl.getAttribute('aria-label') || '';
        const txt = (flagEl as HTMLElement).innerText || '';
        const cls = flagEl.className || '';
        if (
          isIndiaText(title) ||
          isIndiaText(aria) ||
          isIndiaText(txt) ||
          cls.includes('iti__in')
        ) {
          return true;
        }
      }

      const mobileInput = formEl.querySelector(
        'input[type="tel"], input[name*="mobile" i], input[name*="phone" i], #txt_mobile'
      ) as HTMLInputElement | null;
      if (mobileInput) {
        const parent = mobileInput.parentElement;
        if (parent) {
          const prefixEls = parent.querySelectorAll(
            '[class*="code" i], [class*="dial" i], [class*="prefix" i], span'
          );
          for (const p of Array.from(prefixEls)) {
            const pText = (p.textContent || '').trim();
            if (pText.length <= 20 && isIndiaText(pText)) return true;
          }
        }
        if (isIndiaText(mobileInput.placeholder) || isIndiaText(mobileInput.value)) {
          return true;
        }
      }

      const hiddenInputs = formEl.querySelectorAll('input[type="hidden"]');
      for (const inp of Array.from(hiddenInputs) as HTMLInputElement[]) {
        const name = (inp.name || inp.id || '').toLowerCase();
        if (name.includes('country') || name.includes('dial') || name.includes('code')) {
          if (isIndiaText(inp.value)) return true;
        }
      }

      return false;
    });
  } catch {
    return false;
  }
}

async function selectIndianCountryCode(page: Page, form: Locator): Promise<void> {
  try {
    const isAlreadyPresent = await isIndianCountryCodePresentByDefault(form);
    if (isAlreadyPresent) {
      return;
    }

    const countrySelect = form
      .locator('#txt_country, select[name="txt_country"], select[name*="country" i], select[id*="country" i]')
      .first();

    if (await countrySelect.isVisible({ timeout: 500 }).catch(() => false)) {
      await countrySelect.scrollIntoViewIfNeeded({ timeout: 800 }).catch(() => {});
      await countrySelect
        .evaluate((el: HTMLSelectElement) => {
          let foundIdx = -1;
          for (let i = 0; i < el.options.length; i++) {
            const optText = el.options[i].text.toLowerCase();
            const optVal = el.options[i].value.toLowerCase();
            if (
              optText.includes('india') ||
              optVal === 'india' ||
              optVal === 'in' ||
              optVal === '+91' ||
              optVal === '91'
            ) {
              foundIdx = i;
              break;
            }
          }
          if (foundIdx !== -1) {
            el.selectedIndex = foundIdx;
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new Event('input', { bubbles: true }));
          }
        })
        .catch(() => {});
    }

    const countryCodeSelect = form
      .locator(
        '#txt_countrycode, select[name="txt_countrycode"], select[name*="countrycode" i], select[name*="dial" i], select[name*="code" i], select[id*="countrycode" i]'
      )
      .first();

    if (await countryCodeSelect.isVisible({ timeout: 500 }).catch(() => false)) {
      await countryCodeSelect.scrollIntoViewIfNeeded({ timeout: 800 }).catch(() => {});
      await countryCodeSelect
        .evaluate((el: HTMLSelectElement) => {
          let foundIdx = -1;
          for (let i = 0; i < el.options.length; i++) {
            const optText = el.options[i].text.toLowerCase();
            const optVal = el.options[i].value.toLowerCase();
            if (
              optText.includes('+91') ||
              optText.includes('91') ||
              optText.includes('india') ||
              optVal === '+91' ||
              optVal === '91' ||
              optVal === 'in'
            ) {
              foundIdx = i;
              break;
            }
          }
          if (foundIdx !== -1) {
            el.selectedIndex = foundIdx;
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new Event('input', { bubbles: true }));
          }
        })
        .catch(() => {});
    }

    const flagDropdown = form
      .locator('.iti__selected-flag, .selected-flag, [class*="iti__flag-container"]')
      .first();
    if (await flagDropdown.isVisible({ timeout: 400 }).catch(() => false)) {
      const isIndiaAlready = await flagDropdown
        .evaluate((el: HTMLElement) => {
          const title = (el.getAttribute('title') || '').toLowerCase();
          const aria = (el.getAttribute('aria-label') || '').toLowerCase();
          const text = (el.innerText || '').toLowerCase();
          return (
            title.includes('india') ||
            title.includes('+91') ||
            aria.includes('india') ||
            text.includes('+91')
          );
        })
        .catch(() => false);

      if (!isIndiaAlready) {
        await flagDropdown.click({ timeout: 800 }).catch(() => {});
        await page.waitForTimeout(150);
        const indiaOption = page
          .locator(
            'li[data-country-code="in"], li[data-dial-code="91"], li:has-text("India (+91)"), .iti__country[data-country-code="in"]'
          )
          .first();
        if (await indiaOption.isVisible({ timeout: 800 }).catch(() => false)) {
          await indiaOption.click({ timeout: 800 }).catch(() => {});
          await page.waitForTimeout(150);
        } else {
          await page.keyboard.press('Escape').catch(() => {});
        }
      }
    }

    await form
      .evaluate((formEl: HTMLElement) => {
        const hiddenInputs = Array.from(
          formEl.querySelectorAll('input[type="hidden"]')
        ) as HTMLInputElement[];
        for (const inp of hiddenInputs) {
          const name = (inp.name || inp.id || '').toLowerCase();
          if (
            name.includes('countrycode') ||
            name.includes('dial_code') ||
            name.includes('phone_code')
          ) {
            inp.value = '+91';
            inp.dispatchEvent(new Event('change', { bubbles: true }));
          }
          if (name === 'txt_country' && !inp.value) {
            inp.value = 'India';
            inp.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      })
      .catch(() => {});
  } catch {
    // Ignore
  }
}

async function locateSubmissionButton(form: Locator): Promise<Locator | null> {
  const SUBMISSION_BUTTON_SELECTORS = [
    '#btnSubmitContactForm',
    'button[type="submit"]',
    'input[type="submit"]',
    '#btnSubmit',
    '#btn_submit',
    'button:has-text("Enquire Now")',
    'button:has-text("ENQUIRE NOW")',
    'button:has-text("Enquire")',
    'button:has-text("Request a private preview")',
    'button:has-text("Request Private Preview")',
    'button:has-text("Schedule a visite")',
    'button:has-text("Schedule a visit")',
    'button:has-text("Schedule Site Visit")',
    'button:has-text("Book a Site Visit")',
    'button:has-text("Book Site Visit")',
    'button:has-text("Submit")',
    'button:has-text("SUBMIT")',
    'button:has-text("Submit Enquiry")',
    'button:has-text("Request Call Back")',
    'button:has-text("Request a Callback")',
    'button:has-text("Request Callback")',
    'button:has-text("Download Brochure")',
    'button:has-text("DOWNLOAD BROCHURE")',
    'button:has-text("Download Floor Plan")',
    'button:has-text("Get in Touch")',
    'button:has-text("Send Enquiry")',
    'button:has-text("Send Message")',
    'button:has-text("I\'m Interested")',
    'button:has-text("Instant Call Back")',
    'a:has-text("Enquire Now")',
    'a:has-text("Request a private preview")',
    'a:has-text("Schedule a visite")',
    'a:has-text("Schedule a visit")',
    'a:has-text("Submit")',
    'a:has-text("Download Brochure")',
    'a:has-text("Book a Site Visit")',
    'input[type="button"][value*="Enquire" i]',
    'input[type="button"][value*="Preview" i]',
    'input[type="button"][value*="Schedule" i]',
    'input[type="button"][value*="Submit" i]',
    '[class*="submit" i]',
    '[id*="submit" i]',
  ];

  for (const sel of SUBMISSION_BUTTON_SELECTORS) {
    const btn = form.locator(sel).first();
    if (await btn.isVisible({ timeout: 250 }).catch(() => false)) {
      return btn;
    }
  }

  const parent = form.locator('..');
  for (const sel of SUBMISSION_BUTTON_SELECTORS) {
    const btn = parent.locator(sel).first();
    if (await btn.isVisible({ timeout: 250 }).catch(() => false)) {
      return btn;
    }
  }

  const fallbackBtn = form.locator('button, input[type="submit"], a.btn').first();
  if (await fallbackBtn.isVisible({ timeout: 250 }).catch(() => false)) {
    return fallbackBtn;
  }

  return null;
}

async function ensureRequiredFieldsFilled(
  page: Page,
  form: Locator,
  testInputs: {
    firstName: string;
    lastName: string;
    fullName: string;
    mobile: string;
    email: string;
    country: string;
  }
): Promise<{ allValid: boolean; fieldsRefilled: string[] }> {
  try {
    const result = await form.evaluate((formEl: HTMLElement, inputs) => {
      const refilled: string[] = [];

      const isFieldRequired = (el: HTMLElement): boolean => {
        const inputEl = el as HTMLInputElement;
        if (inputEl.required) return true;
        if (el.getAttribute('aria-required') === 'true') return true;

        const cls = (el.className || '').toString().toLowerCase();
        if (cls.includes('required') || cls.includes('mandatory')) return true;

        const id = el.id;
        let labelText = '';
        if (id) {
          const lbl = document.querySelector(`label[for="${id}"]`);
          if (lbl) labelText = lbl.textContent || '';
        }
        if (!labelText && el.closest('label')) {
          labelText = el.closest('label')?.textContent || '';
        }
        if (!labelText && el.parentElement) {
          const prev = el.parentElement.querySelector(
            'label, span.title, p.label, span.required, .asterisk'
          );
          if (prev) labelText = prev.textContent || '';
        }
        if (
          labelText.includes('*') ||
          labelText.toLowerCase().includes('required') ||
          labelText.toLowerCase().includes('mandatory')
        ) {
          return true;
        }

        const name = (inputEl.name || el.id || '').toLowerCase();
        const type = (inputEl.type || el.tagName.toLowerCase()).toLowerCase();
        if (
          name.includes('firstname') ||
          name.includes('txt_firstname') ||
          name.includes('txt_mobile') ||
          name.includes('txt_email') ||
          name.includes('txt_project') ||
          name.includes('txt_country') ||
          type === 'tel' ||
          type === 'email'
        ) {
          return true;
        }

        return false;
      };

      const controls = Array.from(
        formEl.querySelectorAll('input:not([type="hidden"]), select, textarea')
      ) as (HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[];

      for (const ctrl of controls) {
        const name = (
          ctrl.name ||
          ctrl.id ||
          ctrl.getAttribute('placeholder') ||
          ''
        ).toLowerCase();
        const isCountrySelect = ctrl.tagName.toLowerCase() === 'select' && name.includes('country');

        const style = window.getComputedStyle(ctrl);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          (!isCountrySelect && style.opacity === '0')
        ) {
          continue;
        }
        const rect = ctrl.getBoundingClientRect();
        if (!isCountrySelect && rect.width === 0 && rect.height === 0) continue;

        const req = isFieldRequired(ctrl);
        const type = (ctrl.type || ctrl.tagName.toLowerCase()).toLowerCase();
        const val = (ctrl.value || '').trim();

        let isInvalid = false;
        if (ctrl.checkValidity && !ctrl.checkValidity()) isInvalid = true;
        if (req && !val && type !== 'checkbox') isInvalid = true;
        if (ctrl.classList.contains('error') || ctrl.classList.contains('is-invalid')) {
          isInvalid = true;
        }

        if (type === 'text' || type === 'search' || !type) {
          if (name.includes('last')) {
            if (!val || val.length < 2 || isInvalid) {
              ctrl.value = inputs.lastName;
              ctrl.dispatchEvent(new Event('input', { bubbles: true }));
              ctrl.dispatchEvent(new Event('change', { bubbles: true }));
              ctrl.dispatchEvent(new Event('blur', { bubbles: true }));
              refilled.push(`Last Name (${ctrl.name || ctrl.id || 'text'})`);
            }
          } else if (name.includes('name') || name.includes('first') || req) {
            if (!val || val.length < 2 || isInvalid) {
              const hasVisibleLastName = controls.some((c) => {
                if (c === ctrl) return false;
                const cn = (c.name || c.id || c.getAttribute('placeholder') || '').toLowerCase();
                if (!cn.includes('last')) return false;
                const cs = window.getComputedStyle(c);
                const cr = c.getBoundingClientRect();
                return (
                  cs.display !== 'none' &&
                  cs.visibility !== 'hidden' &&
                  (cr.width > 0 || cr.height > 0)
                );
              });
              ctrl.value =
                !hasVisibleLastName || name.includes('full') ? inputs.fullName : inputs.firstName;
              ctrl.dispatchEvent(new Event('input', { bubbles: true }));
              ctrl.dispatchEvent(new Event('change', { bubbles: true }));
              ctrl.dispatchEvent(new Event('blur', { bubbles: true }));
              refilled.push(`Name (${ctrl.name || ctrl.id || 'text'})`);
            }
          }
        }

        if (type === 'tel' || name.includes('mobile') || name.includes('phone')) {
          const digits = val.replace(/\D/g, '');
          if (!val || digits.length < 10 || isInvalid) {
            ctrl.value = inputs.mobile;
            ctrl.dispatchEvent(new Event('input', { bubbles: true }));
            ctrl.dispatchEvent(new Event('change', { bubbles: true }));
            ctrl.dispatchEvent(new Event('blur', { bubbles: true }));
            refilled.push(`Mobile Number (${ctrl.name || ctrl.id || 'tel'})`);
          }
        }

        if (type === 'email' || name.includes('email')) {
          if (!val || !val.includes('@') || !val.includes('.') || isInvalid) {
            ctrl.value = inputs.email;
            ctrl.dispatchEvent(new Event('input', { bubbles: true }));
            ctrl.dispatchEvent(new Event('change', { bubbles: true }));
            ctrl.dispatchEvent(new Event('blur', { bubbles: true }));
            refilled.push(`Email (${ctrl.name || ctrl.id || 'email'})`);
          }
        }

        if (ctrl.tagName.toLowerCase() === 'select') {
          const sel = ctrl as HTMLSelectElement;
          const selectedOpt = sel.options[sel.selectedIndex];
          const isPlaceholder =
            !selectedOpt ||
            !selectedOpt.value ||
            selectedOpt.value === '0' ||
            selectedOpt.text.toLowerCase().includes('select');

          if (isPlaceholder || isInvalid || req) {
            if (name.includes('country') && !name.includes('code')) {
              const selText = (selectedOpt?.text || '').toLowerCase();
              const selVal = (selectedOpt?.value || '').toLowerCase();
              const alreadyIndia =
                selText.includes('india') ||
                selVal === 'india' ||
                selVal === 'in' ||
                selText.includes('+91');
              if (!alreadyIndia) {
                let foundIdx = -1;
                for (let i = 0; i < sel.options.length; i++) {
                  const oText = sel.options[i].text.toLowerCase();
                  const oVal = sel.options[i].value.toLowerCase();
                  if (
                    oText.includes('india') ||
                    oVal === 'india' ||
                    oVal === 'in' ||
                    oText.includes('+91')
                  ) {
                    foundIdx = i;
                    break;
                  }
                }
                if (foundIdx !== -1 && sel.selectedIndex !== foundIdx) {
                  sel.selectedIndex = foundIdx;
                  sel.dispatchEvent(new Event('change', { bubbles: true }));
                  refilled.push(`Residential Country (${sel.name || sel.id})`);
                }
              }
            } else if (name.includes('code') || name.includes('dial')) {
              const selText = (selectedOpt?.text || '').toLowerCase();
              const selVal = (selectedOpt?.value || '').toLowerCase();
              const alreadyIndiaCode =
                selText.includes('+91') ||
                selVal === '+91' ||
                selVal === '91' ||
                selVal === 'in';
              if (!alreadyIndiaCode) {
                let foundIdx = -1;
                for (let i = 0; i < sel.options.length; i++) {
                  if (
                    sel.options[i].text.includes('+91') ||
                    sel.options[i].value.includes('+91') ||
                    sel.options[i].value === '91'
                  ) {
                    foundIdx = i;
                    break;
                  }
                }
                if (foundIdx !== -1 && sel.selectedIndex !== foundIdx) {
                  sel.selectedIndex = foundIdx;
                  sel.dispatchEvent(new Event('change', { bubbles: true }));
                  refilled.push(`Country Code (${sel.name || sel.id})`);
                }
              }
            } else if (isPlaceholder && sel.options.length > 1) {
              sel.selectedIndex = 1;
              sel.dispatchEvent(new Event('change', { bubbles: true }));
              refilled.push(`Dropdown (${sel.name || sel.id})`);
            }
          }
        }

        if (type === 'checkbox') {
          const chk = ctrl as HTMLInputElement;
          if (
            (req ||
              name.includes('whatsapp') ||
              name.includes('agree') ||
              name.includes('terms') ||
              name.includes('consent')) &&
            !chk.checked
          ) {
            chk.checked = true;
            chk.dispatchEvent(new Event('change', { bubbles: true }));
            chk.dispatchEvent(new Event('click', { bubbles: true }));
            refilled.push(`Checkbox (${chk.name || chk.id || 'consent'})`);
          }
        }

        if (
          ctrl.tagName.toLowerCase() === 'textarea' ||
          name.includes('message') ||
          name.includes('comment') ||
          name.includes('user_message')
        ) {
          if ((req || isInvalid) && (!val || val.length < 2)) {
            ctrl.value = 'Interested in property details and project schedule.';
            ctrl.dispatchEvent(new Event('input', { bubbles: true }));
            ctrl.dispatchEvent(new Event('change', { bubbles: true }));
            ctrl.dispatchEvent(new Event('blur', { bubbles: true }));
            refilled.push(`Message (${ctrl.name || ctrl.id || 'textarea'})`);
          }
        }
      }

      const formValid = (formEl as HTMLFormElement).checkValidity
        ? (formEl as HTMLFormElement).checkValidity()
        : true;

      return { allValid: formValid, fieldsRefilled: refilled };
    }, testInputs);

    if (result.fieldsRefilled.length > 0) {
      await page.waitForTimeout(200);
    }

    return result;
  } catch {
    return { allValid: true, fieldsRefilled: [] };
  }
}

export async function handlePageForms(
  page: Page,
  options: { fillForms?: boolean; submitForms?: boolean; requireSubIdOnly?: boolean } = {
    fillForms: false,
    submitForms: false,
  }
): Promise<FormSubmissionResult> {
  const requireSubIdOnly = Boolean(options.requireSubIdOnly);
  const testInputs = {
    firstName: 'Test',
    lastName: 'User',
    fullName: 'Tester',
    mobile: '9860098300',
    email: generateTestEmail(),
    country: 'India',
  };

  let enteredNameInfo: EnteredNameInfo = {
    mode: 'single',
    enteredFirstName: testInputs.fullName,
    enteredLastName: '',
    enteredFullName: testInputs.fullName,
  };

  const formsFound: CapturedForm[] = [];
  let capturedPayloadRaw = '';
  let capturedApiResponseRaw = '';
  let capturedApiFallbackRaw = '';
  let capturedApiStatusFallback = '';
  let responseCapturedAt = 0;
  let inFlightSubmissions = 0;
  let formSubmissionStarted = false;
  let thankYouPageDetected = false;
  let thankYouUrl: string | undefined;
  let capturedThankYouUrl: string | undefined;
  let redirectedBack = false;
  const initialUrl = page.url();

  const onFrameNavigated = (frame: Frame) => {
    try {
      if (frame === page.mainFrame()) {
        const navUrl = frame.url();
        const navLower = navUrl.toLowerCase();
        if (
          navLower.includes('thank-you') ||
          navLower.includes('thankyou') ||
          navLower.includes('sub_id=') ||
          navLower.includes('subid=')
        ) {
          capturedThankYouUrl = navUrl;
        }
      }
    } catch {
      // Ignore
    }
  };
  page.on('framenavigated', onFrameNavigated);

  const recordCapturedResponse = (
    url: string,
    status: number,
    statusText: string,
    text: string,
    locationHeader?: string
  ) => {
    const urlLower = url.toLowerCase();
    const trimmed = (text || '').trim();
    const isEnquiryOrLeadUrl =
      urlLower.includes('/api/enquiry') ||
      urlLower.includes('/api/lead') ||
      urlLower.includes('enquiry') ||
      urlLower.includes('lead') ||
      urlLower.includes('modal_api');

    if (trimmed) {
      if (isLeadEnquiryResponse(url, trimmed)) {
        if (
          !capturedApiResponseRaw ||
          urlLower.includes('/api/enquiry') ||
          urlLower.includes('enquiry')
        ) {
          capturedApiResponseRaw = trimmed;
          responseCapturedAt = Date.now();
        }
      } else if (isEnquiryOrLeadUrl || formSubmissionStarted) {
        if (
          !capturedApiFallbackRaw ||
          urlLower.includes('/api/enquiry') ||
          urlLower.includes('enquiry')
        ) {
          capturedApiFallbackRaw = trimmed;
          if (!responseCapturedAt) responseCapturedAt = Date.now();
        }
      }
    } else if (isEnquiryOrLeadUrl || formSubmissionStarted) {
      const statusSummary = locationHeader
        ? `HTTP ${status} (${statusText || 'Redirect'} -> ${locationHeader})`
        : `HTTP ${status} (${statusText || 'No Body'})`;
      if (
        !capturedApiStatusFallback ||
        urlLower.includes('/api/enquiry') ||
        urlLower.includes('enquiry')
      ) {
        capturedApiStatusFallback = statusSummary;
        if (!responseCapturedAt) responseCapturedAt = Date.now();
      }
    }
  };

  try {
    await page.route(/(api\/enquiry|api\/lead|enquiry|lead|modal_api|submit)/i, async (route) => {
      const req = route.request();
      const url = req.url();
      const resourceType = req.resourceType();
      if (
        req.isNavigationRequest() ||
        ['document', 'script', 'stylesheet', 'image', 'font', 'media'].includes(resourceType) ||
        isNonSubmissionApiUrl(url)
      ) {
        return route.continue();
      }

      const urlLower = url.toLowerCase();
      const postData = req.postData();
      if (
        postData &&
        (postData.includes('9860098300') ||
          postData.includes('Test') ||
          postData.includes('formData') ||
          postData.includes('googleGCLID') ||
          postData.includes('userIPAddress') ||
          urlLower.includes('enquiry') ||
          urlLower.includes('lead') ||
          urlLower.includes('modal_api'))
      ) {
        if (
          !capturedPayloadRaw ||
          postData.includes('googleGCLID') ||
          postData.includes('userIPAddress')
        ) {
          capturedPayloadRaw = postData;
        }
      }

      inFlightSubmissions++;
      try {
        const response = await route.fetch();
        const bodyBuffer = await response.body().catch(() => null);
        const text = bodyBuffer
          ? bodyBuffer.toString('utf8')
          : await response.text().catch(() => '');
        const headers = response.headers();
        recordCapturedResponse(
          url,
          response.status(),
          response.statusText(),
          text,
          headers['location']
        );

        if (bodyBuffer) {
          await route.fulfill({
            status: response.status(),
            headers,
            body: bodyBuffer,
          });
        } else {
          await route.fulfill({ response });
        }
      } catch {
        await route.continue().catch(() => {});
      } finally {
        inFlightSubmissions = Math.max(0, inFlightSubmissions - 1);
      }
    });
  } catch {
    // Ignore route errors
  }

  const onRequest = (req: Request) => {
    const url = req.url();
    const resourceType = req.resourceType();
    const isNavFormPost = req.isNavigationRequest() && req.method() === 'POST';
    if (
      (!isNavFormPost &&
        ['document', 'script', 'stylesheet', 'image', 'font', 'media'].includes(resourceType)) ||
      isNonSubmissionApiUrl(url)
    ) {
      return;
    }
    const urlLower = url.toLowerCase();
    if (req.method() === 'POST' || urlLower.includes('lead') || urlLower.includes('enquiry')) {
      const postData = req.postData();
      if (
        postData &&
        (postData.includes(testInputs.mobile) ||
          postData.includes(testInputs.email) ||
          postData.includes('testlead') ||
          postData.includes('txt_email') ||
          postData.includes('txt_mobile') ||
          postData.includes('txt_firstname') ||
          postData.includes('formData') ||
          postData.includes('googleGCLID') ||
          postData.includes('userIPAddress'))
      ) {
        if (
          !capturedPayloadRaw ||
          postData.includes('googleGCLID') ||
          postData.includes('userIPAddress')
        ) {
          capturedPayloadRaw = postData;
        }
      }
    }
  };

  const onResponse = async (res: Response) => {
    const req = res.request();
    const url = res.url();
    const resourceType = req.resourceType();
    if (
      req.isNavigationRequest() ||
      ['document', 'script', 'stylesheet', 'image', 'font', 'media'].includes(resourceType) ||
      isNonSubmissionApiUrl(url) ||
      url.toLowerCase().includes('authentication')
    ) {
      return;
    }
    const urlLower = url.toLowerCase();
    if (
      req.method() === 'POST' ||
      urlLower.includes('lead') ||
      urlLower.includes('enquiry') ||
      urlLower.includes('/api/')
    ) {
      try {
        const text = await res.text().catch(() => '');
        const headers = res.headers();
        recordCapturedResponse(url, res.status(), res.statusText(), text, headers['location']);
      } catch {
        // Ignore
      }
    }
  };

  page.on('request', onRequest);
  page.on('response', onResponse);

  await stopAndClosePopupIfOpen(page);
  await page.waitForTimeout(300);

  if (options.fillForms) {
    try {
      const ctaSelectors = [
        'a:has-text("DOWNLOAD BROCHURE")',
        'button:has-text("DOWNLOAD BROCHURE")',
        'button:has-text("Enquire Now")',
        'button:has-text("Enquire")',
        'a:has-text("Enquire Now")',
        'button:has-text("Request a private preview")',
        'button:has-text("Schedule a visit")',
        'button:has-text("Schedule a visite")',
        'button:has-text("Get in Touch")',
        'button:has-text("Book Site Visit")',
        'button:has-text("Register Interest")',
      ];

      for (const sel of ctaSelectors) {
        const cta = page.locator(sel).first();
        if (await cta.isVisible({ timeout: 600 }).catch(() => false)) {
          const formsVisible = await page.locator('form:visible').count();
          if (formsVisible === 0) {
            await cta.scrollIntoViewIfNeeded({ timeout: 1200 }).catch(() => {});
            await page.waitForTimeout(200);
            await cta.click({ timeout: 1500 }).catch(() => {});
            await page.waitForTimeout(700);
            break;
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  try {
    const rawForms = await page.evaluate(() => {
      let formElements = Array.from(document.querySelectorAll('form'));

      if (formElements.length === 0) {
        const containers = Array.from(
          document.querySelectorAll(
            'div[class*="form"], div[class*="enquiry"], div[id*="enquiry"], div[class*="modal"]'
          )
        ).filter((c) => c.querySelectorAll('input:not([type="hidden"])').length >= 2);
        if (containers.length > 0) {
          formElements = containers as unknown as HTMLFormElement[];
        }
      }

      return formElements.map((f, idx) => {
        const inputs = Array.from(f.querySelectorAll('input, select, textarea'));
        const fields = inputs.map((inp) => {
          const el = inp as HTMLInputElement;
          return {
            name: el.name || el.id || `field_${idx}`,
            type: el.type || el.tagName.toLowerCase(),
            placeholder: el.placeholder || '',
            value: el.value || '',
          };
        });

        const submitBtn = f.querySelector(
          '#btnSubmitContactForm, button[type="submit"], input[type="submit"], button, a.btn, input[type="button"]'
        );
        let ctaText = 'Submit';
        if (submitBtn) {
          ctaText =
            (submitBtn.textContent || (submitBtn as HTMLInputElement).value || '').trim() ||
            'Submit';
        }

        return {
          formId: f.id || `form_${idx + 1}`,
          formAction: (f as HTMLFormElement).action || window.location.href,
          formClass: f.className || '',
          fields,
          ctaButtonText: ctaText,
        };
      });
    });

    for (const rf of rawForms) {
      formsFound.push({
        ...rf,
        isFilled: false,
        submissionAttempted: false,
      });
    }
  } catch {
    // Ignore
  }

  if (!options.fillForms) {
    page.off('request', onRequest);
    page.off('response', onResponse);
    page.off('framenavigated', onFrameNavigated);
    await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    return {
      formSubmissionStatus: 'Skipped (Disabled)',
      payload: 'Not Found',
      apiResponse: 'Not Found',
      formsFound,
      thankYouPageDetected: false,
      redirectedBackToOriginal: false,
      details: 'Form filling & submission disabled for this run.',
    };
  }

  if (formsFound.length === 0) {
    page.off('request', onRequest);
    page.off('response', onResponse);
    page.off('framenavigated', onFrameNavigated);
    await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    return {
      formSubmissionStatus: 'Not Found',
      payload: 'Not Found',
      apiResponse: 'Not Found',
      formsFound: [],
      thankYouPageDetected: false,
      redirectedBackToOriginal: false,
      details: 'No lead forms or CTAs discovered on this page',
    };
  }

  let anySubmitted = false;
  let thankYouConfirmed = false;

  let formLocators = page.locator('form');
  let count = await formLocators.count();
  if (count === 0) {
    formLocators = page
      .locator('div[class*="form"], div[class*="enquiry"], div[id*="enquiry"]')
      .filter({
        has: page.locator('input[type="tel"], input[name*="phone" i], input[placeholder*="mobile" i]'),
      });
    count = await formLocators.count();
  }

  for (let i = 0; i < count; i++) {
    const form = formLocators.nth(i);
    try {
      await stopAndClosePopupIfOpen(page);
      await form.scrollIntoViewIfNeeded({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(250);
      await stopAndClosePopupIfOpen(page);

      const firstNameLoc = form
        .locator(
          '#txt_firstname, input[name="txt_firstname"], input[name*="name" i]:not([name*="last" i]), input[placeholder*="name" i]:not([placeholder*="last" i]), input[id*="name" i]:not([id*="last" i])'
        )
        .first();
      const lastNameLoc = form
        .locator('#txt_lastname, input[name*="last" i], input[placeholder*="last" i], input[id*="last" i]')
        .first();
      const hasSeparateLastName = await lastNameLoc.isVisible({ timeout: 600 }).catch(() => false);

      if (hasSeparateLastName) {
        await fillInputFast(page, firstNameLoc, testInputs.firstName);
        await fillInputFast(page, lastNameLoc, testInputs.lastName);
        enteredNameInfo = {
          mode: 'two',
          enteredFirstName: testInputs.firstName,
          enteredLastName: testInputs.lastName,
          enteredFullName: `${testInputs.firstName} ${testInputs.lastName}`,
        };
      } else {
        await fillInputFast(page, firstNameLoc, testInputs.fullName);
        enteredNameInfo = {
          mode: 'single',
          enteredFirstName: testInputs.fullName,
          enteredLastName: '',
          enteredFullName: testInputs.fullName,
        };
      }

      await selectIndianCountryCode(page, form);

      const mobileLoc = form
        .locator(
          '#txt_mobile, input[name="txt_mobile"], input[type="tel"], input[name*="mobile" i], input[name*="phone" i], input[placeholder*="mobile" i], input[placeholder*="phone" i]'
        )
        .first();
      await fillInputFast(page, mobileLoc, testInputs.mobile);

      const emailLoc = form
        .locator(
          '#txt_email, input[name="txt_email"], input[type="email"], input[name*="email" i], input[placeholder*="email" i], input[id*="email" i]'
        )
        .first();
      await fillInputFast(page, emailLoc, testInputs.email);

      const projectSelect = form
        .locator('#txt_project, select[name*="project" i], select[id*="project" i]')
        .first();
      await selectDropdownFast(page, projectSelect, { index: 1 });

      const interestedSelect = form
        .locator('select[name*="interest" i], select[name*="interested" i], select[id*="interest" i]')
        .first();
      await selectDropdownFast(page, interestedSelect, { index: 1 });

      const citySelect = form.locator('select[name*="city" i], select[id*="city" i]').first();
      await selectDropdownFast(page, citySelect, { index: 1 });

      const locationSelect = form
        .locator('select[name*="location" i], select[id*="location" i]')
        .first();
      await selectDropdownFast(page, locationSelect, { index: 1 });

      const countrySelect = form
        .locator('#txt_country, select[name*="country" i], select[id*="country" i]')
        .first();
      await selectDropdownFast(page, countrySelect, {
        label: 'India',
        value: 'India',
        index: 1,
      });

      const messageLoc = form
        .locator(
          '#txt_message, #USER_MESSAGE, textarea[name*="message" i], textarea[placeholder*="message" i], input[name="USER_MESSAGE"], input[placeholder*="message" i]'
        )
        .first();
      if (await messageLoc.isVisible({ timeout: 400 }).catch(() => false)) {
        await fillInputFast(page, messageLoc, 'Interested in property details and project brochure');
      }

      await selectIndianCountryCode(page, form);
      await stopAndClosePopupIfOpen(page);

      const checkboxes = form.locator('#whatsapp_check, input[type="checkbox"]');
      const cbCount = await checkboxes.count();
      for (let c = 0; c < cbCount; c++) {
        const cb = checkboxes.nth(c);
        if (await cb.isVisible().catch(() => false)) {
          await stopAndClosePopupIfOpen(page);
          await cb.scrollIntoViewIfNeeded({ timeout: 1000 }).catch(() => {});
          await cb.check({ force: true }).catch(() => {});
        }
      }

      if (i < formsFound.length) {
        formsFound[i].isFilled = true;
      }

      await stopAndClosePopupIfOpen(page);
      await ensureRequiredFieldsFilled(page, form, testInputs);
      await selectIndianCountryCode(page, form);
      await stopAndClosePopupIfOpen(page);

      if (options.submitForms !== false) {
        const submitBtn = await locateSubmissionButton(form);

        if (submitBtn && (await submitBtn.isVisible({ timeout: 1200 }).catch(() => false))) {
          if (i < formsFound.length) formsFound[i].submissionAttempted = true;
          anySubmitted = true;

          await submitBtn.scrollIntoViewIfNeeded({ timeout: 1200 }).catch(() => {});
          await page.waitForTimeout(150);
          await stopAndClosePopupIfOpen(page);

          formSubmissionStarted = true;
          try {
            await submitBtn.click({ timeout: 2500 });
          } catch {
            await stopAndClosePopupIfOpen(page);
            await submitBtn.click({ timeout: 2500, force: true }).catch(() => {});
          }

          const stillHasInvalid = await form
            .evaluate((formEl) => formEl.querySelectorAll(':invalid').length > 0)
            .catch(() => false);
          if (stillHasInvalid) {
            await ensureRequiredFieldsFilled(page, form, testInputs);
            await submitBtn.click({ timeout: 2500, force: true }).catch(() => {});
          }

          const waitStart = Date.now();
          const maxWaitMs = requireSubIdOnly ? 15000 : 11000;
          const minWaitMs = 3500;
          while (Date.now() - waitStart < maxWaitMs) {
            await page.waitForTimeout(250);
            const elapsed = Date.now() - waitStart;
            const curUrlLower = page.url().toLowerCase();
            const urlShowsThankYou =
              curUrlLower.includes('thank-you') ||
              curUrlLower.includes('thankyou') ||
              curUrlLower.includes('sub_id=') ||
              curUrlLower.includes('subid=');
            const hasPrimaryResponse = Boolean(capturedApiResponseRaw);
            const hasAnyResponse = Boolean(
              capturedApiResponseRaw || capturedApiFallbackRaw || capturedApiStatusFallback
            );

            if (requireSubIdOnly) {
              const subNow = extractSubIdFromUrl(capturedThankYouUrl || page.url());
              if (subNow.present && subNow.value) {
                await page.waitForTimeout(600);
                break;
              }
            }

            if (
              hasPrimaryResponse &&
              (urlShowsThankYou ||
                (inFlightSubmissions === 0 && Date.now() - responseCapturedAt >= 1200))
            ) {
              break;
            }
            if (
              elapsed >= minWaitMs &&
              hasAnyResponse &&
              inFlightSubmissions === 0 &&
              Date.now() - responseCapturedAt >= 1200
            ) {
              break;
            }
            if (
              !requireSubIdOnly &&
              elapsed >= 6000 &&
              !hasAnyResponse &&
              inFlightSubmissions === 0 &&
              !capturedPayloadRaw
            ) {
              break;
            }
          }

          const currentUrl = page.url();
          const effectiveThankYouUrl = capturedThankYouUrl || currentUrl;
          const pageText = await page
            .evaluate(() => (document.body ? document.body.innerText.toLowerCase() : ''))
            .catch(() => '');

          const hasThankYouMsg =
            pageText.includes('thank you') ||
            pageText.includes('thankyou') ||
            pageText.includes('successfully submitted') ||
            pageText.includes('we will get in touch') ||
            pageText.includes('request received');

          const isThankYouUrl =
            effectiveThankYouUrl.toLowerCase().includes('thank-you') ||
            effectiveThankYouUrl.toLowerCase().includes('thankyou') ||
            effectiveThankYouUrl.toLowerCase().includes('sub_id=') ||
            effectiveThankYouUrl.toLowerCase().includes('subid=');

          if (hasThankYouMsg || isThankYouUrl) {
            thankYouConfirmed = true;
            thankYouPageDetected = true;
            thankYouUrl = effectiveThankYouUrl;

            if (isThankYouUrl) {
              await page.waitForTimeout(2500);
              const urlAfterWait = page.url();
              if (urlAfterWait === initialUrl || !urlAfterWait.includes('thank')) {
                redirectedBack = true;
              }
            }
          }

          break;
        }
      }
    } catch {
      // Try next form if this one failed
    }
  }

  page.off('request', onRequest);
  page.off('response', onResponse);
  page.off('framenavigated', onFrameNavigated);
  await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});

  let formattedApiResponse = 'No API Response';
  let parsedId = '';
  const bestRawResponse =
    capturedApiResponseRaw || capturedApiFallbackRaw || capturedApiStatusFallback;

  if (bestRawResponse) {
    try {
      const parsed = JSON.parse(bestRawResponse);
      const rec = Array.isArray(parsed) ? parsed[0] : parsed.data || parsed.record || parsed;
      if (rec?.Id) parsedId = String(rec.Id);
      formattedApiResponse = JSON.stringify(parsed, null, 4);
    } catch {
      const idM = bestRawResponse.match(/"Id"\s*:\s*"([^"]+)"/i);
      if (idM) parsedId = idM[1];
      formattedApiResponse = bestRawResponse.trim();
    }
  } else if (!anySubmitted) {
    formattedApiResponse = 'Not Found';
  } else {
    formattedApiResponse = 'No API Response';
  }

  const hasRealPayload = Boolean(capturedPayloadRaw);
  let formattedPayload = 'Not Found';
  if (capturedPayloadRaw) {
    const trimmedRaw = capturedPayloadRaw.trim();
    try {
      formattedPayload = JSON.stringify(JSON.parse(trimmedRaw));
    } catch {
      if (trimmedRaw.includes('=') && !trimmedRaw.startsWith('<')) {
        const parsedParams = Object.fromEntries(new URLSearchParams(trimmedRaw).entries());
        formattedPayload = Object.keys(parsedParams).length
          ? JSON.stringify(parsedParams)
          : trimmedRaw;
      } else {
        formattedPayload =
          trimmedRaw.length > 500 ? trimmedRaw.substring(0, 500) + '...' : trimmedRaw;
      }
    }
  } else if (anySubmitted) {
    formattedPayload = JSON.stringify({
      name: enteredNameInfo.enteredFullName,
      phone: testInputs.mobile,
      email: testInputs.email,
      country: testInputs.country,
    });
  }

  const validation = validateFormSubmissionRules({
    enteredNameInfo,
    payload: capturedPayloadRaw || formattedPayload,
    apiResponse: formattedApiResponse,
    hasRealPayload,
    thankYouUrl,
    thankYouPageDetected: thankYouConfirmed,
    anySubmitted,
    requireSubIdOnly,
  });
  const formSubmissionStatus = validation.status;

  return {
    formSubmissionStatus,
    payload: formattedPayload,
    apiResponse: formattedApiResponse,
    formsFound,
    thankYouPageDetected,
    thankYouUrl,
    redirectedBackToOriginal: redirectedBack,
    enteredNameInfo,
    hasRealPayload,
    details:
      validation.reasons.length > 0
        ? `Form validation failed: ${validation.reasons.join('; ')}.${thankYouUrl ? ` Thank You URL: ${thankYouUrl}` : ''}`
        : thankYouConfirmed || parsedId
        ? `Form submitted with valid test inputs. Lead response captured: ${formattedApiResponse}.${redirectedBack ? ' Redirected back to page.' : ''}`
        : 'Form submission attempted.',
  };
}
