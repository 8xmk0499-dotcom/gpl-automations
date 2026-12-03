export interface MonotypeConfig {
  urls: string[];
}

export interface MonotypePageResult {
  srNo: number;
  pageUrl: string;
  httpStatus: string;
  httpStatusCode: number;
  passwordProtection: 'Yes' | 'NO';
  monotype: 'Passed' | 'Failed';
  passwordDetails?: string;
  monotypeDetails?: string;
  fontsDetected?: string[];
  invalidFontsDetected?: string[];
  matchedFont?: string;
  bustedUrl: string;
  bustedUrlLoaded: boolean;
  loadTimeMs: number;
  testedAt: string;
}

export interface MonotypeSummary {
  generatedAt: string;
  totalPages: number;
  fullyPassingPages: number;
  httpOkPages: number;
  httpFailedPages: number;
  unprotectedPages: number;
  passwordProtectedPages: number;
  monotypePassedPages: number;
  monotypeFailedPages: number;
}
