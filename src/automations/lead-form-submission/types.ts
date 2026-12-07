import type { CtaType, FormFieldMap, TestUserPayload } from '../deployment-sanity-check/lib/types';

export interface LeadFormSettings {
  testDoubleSubmitButtonCheck: boolean;
  rotateTestDataPerUrl: boolean;
  rotateEmailOnlyPerUrl: boolean;
  betweenUrlDelaySeconds: number;
}

export interface LeadFormConfig {
  urls: string[];
  settings: LeadFormSettings;
  testUser: TestUserPayload;
  fieldMap?: FormFieldMap;
}

export interface LeadFormTarget {
  srNo: number;
  id: string;
  url: string;
  pageName: string;
  expectedCtaTypes: CtaType[];
  forcedHomepageNavForm?: 'Get In Touch' | 'Request Callback';
  leadIdParamNames?: string[];
}

export interface LeadFormResult {
  srNo: number;
  id: string;
  url: string;
  bustedUrl: string;
  pageName: string;
  pageStatus: 'passed' | 'failed' | 'skipped';
  pageHttpStatus?: number;
  pageStatusDetail?: string;
  leadSubmissionStatus: 'The lead submission is working properly' | 'No lead submitted';
  entryPointType?: CtaType;
  formSubmissionStatus: 'submitted' | 'not-submitted' | 'failed';
  submitButtonDuplicateStatus?: 'passed' | 'failed' | 'not-checked';
  submitButtonDuplicateMessage?: string;
  apiStatus: 'success' | 'failed' | 'not-captured';
  apiHttpStatus?: number;
  apiHeaderStatus?: string;
  apiResponseObjectStatus?: 'captured' | 'missing' | 'not-fetched';
  payloadData?: unknown;
  apiResponseObjectValues?: unknown;
  basicSubmittedDetails?: Record<string, unknown>;
  payloadCheckStatus?: 'passed' | 'failed' | 'not-fetched';
  missingPayloadFields?: string[];
  payloadMismatchFields?: string[];
  apiObjectId?: string;
  thankYouIdMatchesApiId?: 'matched' | 'mismatched' | 'not-checked';
  idMatchSummary?: string;
  postSubmitOutcome?: string;
  thankYouUrl?: string;
  leadId?: string;
  thankYouPageId?: string;
  error?: string;
  durationMs: number;
  testedAt: string;
}

export interface LeadFormSummary {
  generatedAt: string;
  totalTargets: number;
  passedTargets: number;
  failedTargets: number;
  skippedTargets: number;
  apiSuccessCount: number;
  payloadPassedCount: number;
  idMatchedCount: number;
}
