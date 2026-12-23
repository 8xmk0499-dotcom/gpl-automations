import { AutomationDefinition, AutomationPublicInfo } from '../lib/automations/types';
import { deploymentSanityCheckAutomation } from './deployment-sanity-check';
import { deploymentSanityCheckPpPagesAutomation } from './deployment-sanity-check-pp-pages';
import { landingPageAnalysisAutomation } from './landing-page-analysis';
import { leadFormSubmissionAutomation } from './lead-form-submission';
import { monotypePageAnalysisAutomation } from './monotype-page-analysis';
import { monthlyPatchingAutomation } from './monthly-patching';
import { ppGoLiveCheckAutomation } from './pp-go-live-check';
import { sslDomainExpiryAutomation } from './ssl-domain-expiry';

/**
 * Central Registry for GPL Automations.
 *
 * To add a new automation in the future:
 * 1. Create a folder under `src/automations/<your-automation-id>/index.ts`
 * 2. Implement the `AutomationDefinition` interface
 * 3. Add it to the `REGISTERED_AUTOMATIONS` array below
 *
 * Its reports and config will automatically be stored in an isolated namespace
 * (`reports/<your-automation-id>/`) so reports never mix with other automations.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const REGISTERED_AUTOMATIONS: Array<AutomationDefinition<any, any, any>> = [
  sslDomainExpiryAutomation,
  monotypePageAnalysisAutomation,
  landingPageAnalysisAutomation,
  ppGoLiveCheckAutomation,
  deploymentSanityCheckAutomation,
  deploymentSanityCheckPpPagesAutomation,
  monthlyPatchingAutomation,
  leadFormSubmissionAutomation,
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AUTOMATION_MAP = new Map<string, AutomationDefinition<any, any, any>>(
  REGISTERED_AUTOMATIONS.map((item) => [item.id, item])
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getAutomationById(id: string): AutomationDefinition<any, any, any> | undefined {
  return AUTOMATION_MAP.get(id);
}

export function listAutomationsPublic(): AutomationPublicInfo[] {
  return REGISTERED_AUTOMATIONS.map((a) => ({
    id: a.id,
    name: a.name,
    shortName: a.shortName,
    description: a.description,
    category: a.category,
    icon: a.icon,
    status: a.status,
    exportFormats: a.exportFormats,
    supportsBatchRun: a.supportsBatchRun,
    supportsConfigEdit: a.supportsConfigEdit,
  }));
}
