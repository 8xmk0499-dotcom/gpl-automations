import type { FieldKind, TestUserPayload } from './types';

type FieldCheck = {
  field: string;
  expected: string;
  actual: string;
  status: 'passed' | 'failed' | 'missing';
};

export type PayloadValidationResult = {
  status: 'passed' | 'failed';
  checks: FieldCheck[];
  missingFields: string[];
  mismatchFields: string[];
  basicDetails: Record<string, unknown>;
};

function readPath(source: unknown, pathParts: string[]): unknown {
  return pathParts.reduce<unknown>((current, key) => {
    if (!current || typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[key];
  }, source);
}

function text(value: unknown): string {
  return String(value ?? '').trim();
}

export function formDataFromPayload(payload: unknown): Record<string, unknown> {
  const formData = readPath(payload, ['formData']);
  return formData && typeof formData === 'object' ? (formData as Record<string, unknown>) : {};
}

export function apiIdFromResponse(responseBody: unknown): string {
  const first = Array.isArray(responseBody) ? responseBody[0] : responseBody;
  if (!first || typeof first !== 'object') return '';
  return text((first as Record<string, unknown>).Id);
}

export function validateSubmittedPayload(
  requestPayload: unknown,
  testUser: TestUserPayload,
  filledKinds?: FieldKind[]
): PayloadValidationResult {
  const formData = formDataFromPayload(requestPayload);
  const submittedFirstName = text(formData.firstName);
  const submittedLastName = text(formData.lastName);
  const singleNameSubmittedAsLastName =
    !submittedFirstName && submittedLastName === testUser.fullName;
  const shouldCheck = (kind: FieldKind): boolean =>
    !filledKinds?.length || filledKinds.includes(kind);

  const requiredChecks: Array<{ field: string; expected: string; actual: string }> = [];
  if (shouldCheck('fullName')) {
    requiredChecks.push({
      field: 'name',
      expected: testUser.fullName,
      actual: singleNameSubmittedAsLastName
        ? submittedLastName
        : [submittedFirstName, submittedLastName].filter(Boolean).join(' '),
    });
  }
  if (shouldCheck('email')) {
    requiredChecks.push({
      field: 'email',
      expected: testUser.email,
      actual: text(formData.email),
    });
  }
  if (shouldCheck('phone')) {
    requiredChecks.push({
      field: 'phone',
      expected: testUser.phone,
      actual: text(formData.phone),
    });
  }
  if (shouldCheck('phone') || shouldCheck('countryCode') || shouldCheck('country')) {
    requiredChecks.push({
      field: 'countryCode',
      expected: testUser.countryCode || '+91',
      actual: text(formData.countryCode),
    });
  }

  const checks = requiredChecks.map((check) => {
    if (!check.actual) return { ...check, status: 'missing' as const };
    return {
      ...check,
      status: check.actual === check.expected ? ('passed' as const) : ('failed' as const),
    };
  });

  const missingFields = checks.filter((c) => c.status === 'missing').map((c) => c.field);
  const mismatchFields = checks.filter((c) => c.status === 'failed').map((c) => c.field);
  const basicDetails: Record<string, unknown> = {};
  if (shouldCheck('fullName')) {
    basicDetails['Name entered'] = singleNameSubmittedAsLastName
      ? submittedLastName
      : [formData.firstName, formData.lastName].filter(Boolean).join(' ');
  }
  if (shouldCheck('phone')) basicDetails['Mobile number entered'] = formData.phone;
  if (shouldCheck('email')) basicDetails['Email entered'] = formData.email;
  if (shouldCheck('phone') || shouldCheck('countryCode') || shouldCheck('country')) {
    basicDetails['Country code entered'] = formData.countryCode;
  }
  if (readPath(formData, ['property', 'addCode'])) {
    basicDetails['Project add code'] = readPath(formData, ['property', 'addCode']);
  }

  return {
    status: missingFields.length || mismatchFields.length ? 'failed' : 'passed',
    checks,
    missingFields,
    mismatchFields,
    basicDetails,
  };
}
