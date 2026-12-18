import defaultPpPagesConfigJson from '../../../data/deployment-sanity-pp-pages-config.json';
import { createDeploymentSanityAutomation } from '../deployment-sanity-check';

export const deploymentSanityCheckPpPagesAutomation = createDeploymentSanityAutomation({
  id: 'deployment-sanity-check-pp-pages',
  name: 'Deployment Sanity Check PP Pages',
  shortName: 'Deployment Sanity PP',
  description:
    'Runs deployment sanity checks across Godrej Properties project/PP microsite pages, verifying live lead form submissions, thank-you page sub_id capture, and per-page timestamps via headless Chromium.',
  includeTrackingChecks: false,
  includePayloadAndApiChecks: false,
  defaultConfigData: defaultPpPagesConfigJson,
});
