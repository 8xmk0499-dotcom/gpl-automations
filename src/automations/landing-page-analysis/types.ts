export interface FormFieldInfo {
  name: string;
  type: string;
  placeholder?: string;
  value?: string;
}

export interface CapturedForm {
  formId: string;
  formAction: string;
  formClass: string;
  fields: FormFieldInfo[];
  ctaButtonText?: string;
  isFilled: boolean;
  submissionAttempted: boolean;
}

export interface CapturedApiCall {
  url: string;
  method: string;
  status: number;
  requestHeaders?: Record<string, string>;
  requestPayload?: unknown;
  responseBody?: unknown;
  timestamp: string;
}

export interface NetworkRequestEntry {
  url: string;
  method: string;
  resourceType: string;
  postData?: string;
  headers?: Record<string, string>;
}

export interface LandingPageAnalysisConfig {
  urls: string[];
  submitForms?: boolean;
}

export interface LandingPageAuditResult {
  srNo: number;
  pageUrl: string;
  httpStatus: string;
  httpStatusCode: number;
  passwordProtection: 'Yes' | 'NO';
  gtmTag: 'Passed' | 'Failed';
  beaconCode?: 'Passed' | 'Failed';
  clarityCode?: 'Passed' | 'Failed';
  monotype: 'Passed' | 'Failed';
  gclid?: 'Passed' | 'Failed';
  ipAddress?: 'Passed' | 'Failed';
  formSubmission: string;
  payload: string;
  apiResponse: string;
  seoMetaTitle: string;
  metaDescription: string;
  canonicalUrl: string;
  indexFollow: string;
  otherGtmTags: string;
  desktopPageSpeed: number;
  mobilePageSpeed: number;

  gtmInspectionDetails?: string;
  clarityInspectionDetails?: string;
  beaconInspectionDetails?: string;
  monotypeDetails?: string;
  formDetails?: string;

  bustedUrl: string;
  bustedUrlLoaded: boolean;
  gtmFoundOnThankYouPage?: boolean;
  thankYouUrl?: string;
  subId?: string;
  detectedIpValue?: string;
  allGtmTagsList: string[];
  formsFound: CapturedForm[];
  apiCallsCaptured: CapturedApiCall[];
  consoleErrors: string[];
  loadTimeMs: number;
  testedAt: string;
}

export interface LandingPageAnalysisSummary {
  generatedAt: string;
  totalPages: number;
  fullyPassingPages: number;
  httpOkPages: number;
  httpFailedPages: number;
  passwordProtectedPages: number;
  gtmPassedPages: number;
  beaconPassedPages?: number;
  clarityPassedPages?: number;
  monotypePassedPages: number;
  gclidPassedPages?: number;
  ipPassedPages?: number;
  formPassedPages: number;
  avgDesktopSpeed: number;
  avgMobileSpeed: number;
  totalFormsDetected: number;
  totalApisIntercepted: number;
}
