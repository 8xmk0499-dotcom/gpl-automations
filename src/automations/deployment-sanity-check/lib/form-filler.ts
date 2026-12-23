import type { Locator } from 'playwright-core';
import type { FieldKind, FillResult, FormFieldMap, TestUserPayload } from './types';

function normalize(value: string): string {
  return value.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

async function fieldIdentityParts(field: Locator): Promise<{ own: string; full: string }> {
  return field.evaluate((node) => {
    const input = node as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    const id = input.id;
    const explicitLabel = id
      ? document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent || ''
      : '';
    // Keep core input attributes separate from wrapper/aria labels so intl-tel-input
    // aria-labels ("Mobile number, country code +91") don't override txt_mobile.
    const coreParts = [
      input.getAttribute('name'),
      input.id,
      input.getAttribute('placeholder'),
    ].filter(Boolean);
    const extraParts = [
      input.getAttribute('aria-label'),
      explicitLabel,
      input.closest('label')?.textContent,
    ].filter(Boolean);
    return {
      own: coreParts.join(' '),
      full: [...coreParts, ...extraParts].join(' '),
    };
  });
}

async function fieldIdentity(field: Locator): Promise<string> {
  const { full } = await fieldIdentityParts(field);
  return full;
}

async function rememberConsentState(
  form: Locator,
  fieldMap: FormFieldMap,
  result: FillResult
): Promise<void> {
  if (result.fieldValues.consentChecked !== undefined) return;

  const checkboxes = form.locator("input[type='checkbox']");
  const count = await checkboxes.count();
  for (let index = 0; index < count; index += 1) {
    const checkbox = checkboxes.nth(index);
    const identity = await fieldIdentity(checkbox);
    const kind = matchKind(identity, fieldMap);
    if (kind === 'consent') {
      const visible = await checkbox.isVisible().catch(() => false);
      result.fieldValues.consentVisible = visible;
      result.fieldValues.consentChecked = visible
        ? await checkbox.isChecked().catch(() => false)
        : false;
      return;
    }
  }
}

function isCaptchaIdentity(identity: string): boolean {
  return /captcha|security code|verification|verify|human|answer|\d+\s*(?:[+\-*]|plus|minus|times|x|×)\s*\d+/i.test(
    identity
  );
}

function calculateMathCaptcha(text: string): string | undefined {
  const normalized = text
    .replace(/plus/gi, '+')
    .replace(/minus/gi, '-')
    .replace(/times|multiplied by/gi, '*')
    .replace(/x|×/gi, '*');
  const match = normalized.match(/(-?\d+)\s*([+\-*])\s*(-?\d+)/);
  if (!match) return undefined;

  const left = Number(match[1]);
  const operator = match[2];
  const right = Number(match[3]);

  if (operator === '+') return String(left + right);
  if (operator === '-') return String(left - right);
  if (operator === '*') return String(left * right);
  return undefined;
}

function isKnownLeadField(identity: string): boolean {
  return /name|email|e-mail|mobile|phone|telephone|txt_mobile|txt_email|txt_firstname|country|city|location|message|comment|query/i.test(
    identity
  );
}

async function fillCaptchaIfPossible(
  field: Locator,
  form: Locator,
  identity: string
): Promise<boolean> {
  const nearbyText = await field
    .evaluate((node) => {
      const element = node as HTMLElement;
      return [
        element.closest('.fieldwrapper, .form-group, .input-group, div')?.textContent,
        element.parentElement?.textContent,
      ]
        .filter(Boolean)
        .join(' ');
    })
    .catch(() => '');
  const fieldText = `${identity} ${nearbyText}`;

  if (isKnownLeadField(identity)) return false;
  if (!isCaptchaIdentity(fieldText)) return false;

  const formText = await form.evaluate((node) => node.textContent || '').catch(() => '');
  const answer = calculateMathCaptcha(`${fieldText} ${formText}`);

  if (!answer) {
    throw new Error(
      'Captcha field was found, but the script could not calculate the captcha value. Only visible text math captchas are supported.'
    );
  }

  await field.fill(answer);
  await field.evaluate((node, nextValue) => {
    const input = node as HTMLInputElement | HTMLTextAreaElement;
    input.value = nextValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, answer);
  return true;
}

async function selectFirstRealOption(field: Locator): Promise<boolean> {
  const optionValue = await field
    .evaluate((node) => {
      const select = node as HTMLSelectElement;
      const option = Array.from(select.options).find(
        (item) =>
          !item.disabled &&
          item.value.trim() !== '' &&
          !/select|choose/i.test(item.textContent || '')
      );
      return option?.value || '';
    })
    .catch(() => '');

  if (!optionValue) return false;
  await field.selectOption(optionValue);
  return true;
}

function matchKindFromParts(
  parts: { own: string; full: string },
  fieldMap: FormFieldMap
): FieldKind | undefined {
  if (parts.own.trim()) {
    const ownMatch = matchKind(parts.own, fieldMap);
    if (ownMatch) return ownMatch;
  }
  return matchKind(parts.full, fieldMap);
}

function matchKind(identity: string, fieldMap: FormFieldMap): FieldKind | undefined {
  const normalizedIdentity = normalize(identity);

  if (/\b(country code|countrycode|txt countrycode|isd code|dial code)\b/.test(normalizedIdentity)) {
    return 'countryCode';
  }
  if (
    /\b(phonecountry|phone number country|phone input country|phoneinputcountryselect|txt country)\b/.test(
      normalizedIdentity
    )
  ) {
    return 'country';
  }
  if (/\b(email|e mail|txt email|form user email)\b/.test(normalizedIdentity)) {
    return 'email';
  }
  if (/\b(mobile|phone|telephone|tel|txt mobile|form user mobile)\b/.test(normalizedIdentity)) {
    return 'phone';
  }
  if (
    /\b(first name|firstname|last name|lastname|full name|txt firstname|form user first name|form user last name|form user name)\b/.test(
      normalizedIdentity
    )
  ) {
    return 'fullName';
  }
  if (/^name\b|\bname\*$/.test(normalizedIdentity)) {
    return 'fullName';
  }
  if (
    /\b(property|project|txt property|txt project|project name|property name)\b/.test(
      normalizedIdentity
    )
  ) {
    return 'property';
  }

  return (Object.keys(fieldMap) as FieldKind[]).find(
    (kind) =>
      kind !== 'fullName' &&
      fieldMap[kind].some((pattern) => normalizedIdentity.includes(normalize(pattern)))
  );
}

function valueForField(
  kind: FieldKind,
  payload: TestUserPayload,
  identity: string
): string | boolean {
  if (kind !== 'fullName') return payload[kind] ?? '';

  const nameParts = payload.fullName.trim().split(/\s+/).filter(Boolean);
  const normalizedIdentity = normalize(identity);
  if (/\bfull\s*name\b|\bform user name\b|^name\b|\bname\*$/.test(normalizedIdentity)) {
    return payload.fullName;
  }
  if (/last\s*name|lastname/.test(normalizedIdentity))
    return nameParts.slice(1).join(' ') || nameParts[0] || payload.fullName;
  if (/first\s*name|firstname/.test(normalizedIdentity)) return nameParts[0] || payload.fullName;
  return payload.fullName;
}

function rememberEnteredValue(
  result: FillResult,
  kind: FieldKind,
  value: string | boolean
): void {
  if (kind === 'consent') return;
  result.fieldValues.enteredValues = result.fieldValues.enteredValues || {};
  result.fieldValues.enteredValues[kind] = [
    ...(result.fieldValues.enteredValues[kind] || []),
    String(value),
  ];
}

async function fillByKind(
  field: Locator,
  kind: FieldKind,
  payload: TestUserPayload,
  identity: string
): Promise<void> {
  const tagName = await field.evaluate((node) => node.tagName.toLowerCase());
  const type = (await field.getAttribute('type')) || '';
  const fieldValue = valueForField(kind, payload, identity);

  if (type === 'checkbox') {
    if (fieldValue) await field.check({ force: true });
    return;
  }

  if (tagName === 'select') {
    const value = String(fieldValue);
    const selected = await field.evaluate((node, expectedValue) => {
      const select = node as HTMLSelectElement;
      const normalized = expectedValue.trim().toLowerCase();
      const option =
        Array.from(select.options).find(
          (item) =>
            item.textContent?.trim().toLowerCase() === normalized ||
            item.value.trim().toLowerCase() === normalized
        ) ||
        Array.from(select.options).find(
          (item) =>
            normalized.length > 0 &&
            (item.textContent?.trim().toLowerCase().includes(normalized) ||
              item.value.trim().toLowerCase().includes(normalized))
        ) ||
        Array.from(select.options).find(
          (item) =>
            normalized === 'india' &&
            (item.value.trim().toLowerCase() === 'in' ||
              item.textContent?.trim().toLowerCase().startsWith('india'))
        ) ||
        Array.from(select.options).find(
          (item) =>
            !item.disabled &&
            item.value.trim() !== '' &&
            !/select|choose/i.test(item.textContent || '')
        );
      if (!option) return '';
      select.value = option.value;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return option.value;
    }, value);
    if (!selected) await field.selectOption({ index: 1 });
    return;
  }

  const value = String(fieldValue);
  await field.fill(value);
  await field.evaluate((node, nextValue) => {
    const input = node as HTMLInputElement | HTMLTextAreaElement;
    input.value = nextValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

export async function fillLeadForm(
  form: Locator,
  fieldMap: FormFieldMap,
  payload: TestUserPayload
): Promise<FillResult> {
  const result: FillResult = {
    matchedFields: [],
    unmatchedRequiredFields: [],
    skippedFields: [],
    fieldValues: {},
  };

  const fields = form.locator(
    "input:not([type='hidden']):not([type='submit']):not([type='button']), textarea, select"
  );
  const count = await fields.count();

  for (let index = 0; index < count; index += 1) {
    const field = fields.nth(index);
    const parts = await fieldIdentityParts(field);
    const identity = parts.full;
    const kind = matchKindFromParts(parts, fieldMap);
    const type = (await field.getAttribute('type')) || '';

    if (kind === 'consent' && type === 'checkbox') {
      const visible = await field.isVisible().catch(() => false);
      result.fieldValues.consentVisible = visible;

      if (visible && !(await field.isDisabled().catch(() => true))) {
        await fillByKind(field, kind, payload, identity);
      }
      result.fieldValues.consentChecked = visible
        ? await field.isChecked().catch(() => false)
        : false;
      result.matchedFields.push({ kind, label: identity });
      continue;
    }

    if (!(await field.isVisible().catch(() => false))) continue;
    if (await field.isDisabled().catch(() => true)) continue;

    if (!kind && (await fillCaptchaIfPossible(field, form, identity))) {
      result.fieldValues.captchaSolved = true;
      result.matchedFields.push({ kind: 'captcha', label: identity || `captcha field index ${index}` });
      continue;
    }

    if (!kind) {
      const required = await field.evaluate(
        (node) =>
          (node as HTMLInputElement).required || node.getAttribute('aria-required') === 'true'
      );
      const tagName = await field.evaluate((node) => node.tagName.toLowerCase());
      if (required && tagName === 'select' && (await selectFirstRealOption(field))) {
        result.matchedFields.push({
          kind: 'autoOption',
          label: identity || `required select index ${index}`,
        });
      } else if (required) result.unmatchedRequiredFields.push(identity || `field index ${index}`);
      else result.skippedFields.push(identity || `field index ${index}`);
      continue;
    }

    await fillByKind(field, kind, payload, identity);
    rememberEnteredValue(result, kind, valueForField(kind, payload, identity));
    result.matchedFields.push({ kind, label: identity });
  }

  await rememberConsentState(form, fieldMap, result);

  return result;
}

function submitCandidates(form: Locator): Locator {
  return form.locator("button[type='submit'], input[type='submit'], button, a, [role='button']").filter({
    hasText:
      /submit|send|get\s*in\s*touch|contact|enquire|inquire|book|apply|continue|request|callback|call back/i,
  });
}

export async function firstClickableSubmit(form: Locator): Promise<Locator | undefined> {
  const candidates = submitCandidates(form);
  const count = await candidates.count();
  for (let index = 0; index < count; index += 1) {
    const submit = candidates.nth(index);
    if (!(await submit.isVisible().catch(() => false))) continue;
    if (await submit.isDisabled().catch(() => false)) continue;
    return submit;
  }
  return undefined;
}

export async function submitLeadForm(form: Locator): Promise<Locator | undefined> {
  const submit = await firstClickableSubmit(form);
  if (submit) {
    await submit.scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
    await submit
      .evaluate((node) => {
        const button = node as HTMLElement;
        button.scrollIntoView({
          block: 'center',
          inline: 'nearest',
          behavior: 'instant',
        });
        button.click();
      })
      .catch(async () => {
        await submit.click({ force: true }).catch(() => undefined);
      });
    return submit;
  }

  await form.evaluate((node) => {
    const root = node as HTMLElement;
    const formElement = root.matches('form')
      ? (root as HTMLFormElement)
      : root.querySelector('form');
    if (formElement) {
      formElement.requestSubmit();
      return;
    }

    const fallbackSubmit = Array.from(
      root.querySelectorAll("button, input[type='submit'], a, [role='button']")
    ).find((button) => {
      const element = button as HTMLElement;
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      const text = [
        element.textContent,
        element.getAttribute('value'),
        element.getAttribute('aria-label'),
        element.getAttribute('title'),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        /submit|send|get\s*in\s*touch|contact|enquire|inquire|book|apply|continue/i.test(text)
      );
    }) as HTMLElement | undefined;
    fallbackSubmit?.click();
  });
  return undefined;
}

export async function isSubmitStillClickable(submit: Locator | undefined): Promise<boolean> {
  if (!submit) return false;
  return Boolean(
    (await submit.isVisible().catch(() => false)) &&
      !(await submit.isDisabled().catch(() => true)) &&
      (await submit
        .evaluate((node) => {
          const element = node as HTMLElement;
          const style = window.getComputedStyle(element);
          const ariaDisabled = element.getAttribute('aria-disabled') === 'true';
          const className = typeof element.className === 'string' ? element.className.toLowerCase() : '';
          return (
            style.pointerEvents !== 'none' &&
            style.visibility !== 'hidden' &&
            style.display !== 'none' &&
            !ariaDisabled &&
            !/disabled|inactive|loading|processing/.test(className)
          );
        })
        .catch(() => false))
  );
}

export async function submitLeadFormFallback(form: Locator): Promise<Locator | undefined> {
  const submit = await firstClickableSubmit(form);
  await form
    .evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      active?.blur();
    })
    .catch(() => undefined);

  await form.evaluate((node) => {
    const root = node as HTMLElement;
    const formElement = root.matches('form')
      ? (root as HTMLFormElement)
      : root.querySelector('form');
    const submitControl = Array.from(
      root.querySelectorAll("button, input[type='submit'], a, [role='button']")
    ).find((button) => {
      const element = button as HTMLElement;
      const text = [
        element.textContent,
        element.getAttribute('value'),
        element.getAttribute('aria-label'),
        element.getAttribute('title'),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return /submit|send|get\s*in\s*touch|contact|enquire|inquire|book|apply|continue/i.test(text);
    }) as HTMLElement | undefined;

    submitControl?.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window })
    );
    submitControl?.dispatchEvent(
      new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window })
    );
    submitControl?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
    );

    if (formElement) {
      if (typeof formElement.requestSubmit === 'function') {
        formElement.requestSubmit();
      } else {
        formElement.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
    }
  });

  return submit;
}

