import type { FormFieldMap, TestUserPayload } from './lib/types';

export type DeploymentSanitySuite = 'GTM' | 'Forms';

export interface DeploymentSanityTarget {
  id: string;
  suite: DeploymentSanitySuite;
  name: string;
  url: string;
  homepageNavForm?: 'Get In Touch' | 'Request Callback';
  property?: string;
  leadIdParamNames?: string[];
  includeTrackingChecks?: boolean;
  includePayloadAndApiChecks?: boolean;
}

export interface DeploymentSanityConfig {
  targets: DeploymentSanityTarget[];
  testUser: TestUserPayload;
  fieldMap?: FormFieldMap;
  /** Kept in sync with targets so platform summary counts work seamlessly. */
  urls: string[];
}

export interface DeploymentSanityResult {
  srNo: number;
  id: string;
  suite: DeploymentSanitySuite;
  name: string;
  url: string;
  bustedUrl: string;
  status: 'passed' | 'failed' | 'skipped';
  httpStatus?: number;
  details: string;
  formFound?: boolean;
  formSubmitted?: boolean;
  apiStatus?: number;
  apiResponseObjectStatus?: 'captured' | 'missing' | 'not-fetched';
  thankYouId?: string;
  subId?: string;
  thankYouUrl?: string;
  payloadStatus?: 'passed' | 'failed' | 'not-fetched';
  payloadData?: string;
  apiResponseData?: string;
  gtmIds?: string[];
  clarityStatus?: 'Passed' | 'Failed';
  clarityDetails?: string;
  beaconStatus?: 'Passed' | 'Failed';
  beaconDetails?: string;
  error?: string;
  durationMs: number;
  testedAt: string;
}

export interface DeploymentSanitySummary {
  generatedAt: string;
  totalChecks: number;
  passedChecks: number;
  failedChecks: number;
  skippedChecks: number;
  gtmTotal: number;
  gtmPassed: number;
  formsTotal: number;
  formsPassed: number;
  clarityTotal?: number;
  clarityPassed?: number;
  beaconTotal?: number;
  beaconPassed?: number;
}
