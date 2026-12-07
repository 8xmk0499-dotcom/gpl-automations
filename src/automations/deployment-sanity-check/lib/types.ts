import type { Locator, Page, Response } from 'playwright-core';

export type CtaType = 'sticky' | 'popup' | 'onpage' | 'navmenu';

export type ExpectedOutcome = 'thankyou-redirect' | 'new-tab-brochure' | 'other-page-redirect';

export interface TestUserPayload {
  fullName: string;
  email: string;
  phone: string;
  countryCode?: string;
  country: string;
  city: string;
  message: string;
  consent: boolean;
  property?: string;
}

export type FieldKind = keyof TestUserPayload;

export type FormFieldMap = Record<FieldKind, string[]>;

export interface EntryPoint {
  type: CtaType;
  root: Locator;
  trigger?: Locator;
  description: string;
}

export interface FillResult {
  matchedFields: Array<{
    kind: FieldKind | 'captcha' | 'autoOption';
    label: string;
  }>;
  unmatchedRequiredFields: string[];
  skippedFields: string[];
  fieldValues: {
    consentChecked?: boolean;
    consentVisible?: boolean;
    captchaSolved?: boolean;
    enteredValues?: Partial<Record<FieldKind, string[]>>;
  };
}

export interface EnquiryCapture {
  requestPayload: unknown;
  responseStatus: number;
  responseHeaderStatus?: string;
  responseBody: unknown;
  responseBodyText?: string;
  response: Response;
}

export interface PostSubmitOutcome {
  type: ExpectedOutcome | 'same-tab-pdf' | 'no-outcome';
  page: Page;
  url: string;
  newTabOpened: boolean;
}
