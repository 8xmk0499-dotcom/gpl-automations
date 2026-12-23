import defaultPpPagesConfigJson from '../../../data/deployment-sanity-pp-pages-config.json';
import {
  PP_BATCH_PAUSE_MAX_MS,
  PP_BATCH_PAUSE_MIN_MS,
  PP_BATCH_PAUSE_SIZE,
} from '../../lib/batch-pause';
import { createDeploymentSanityAutomation } from '../deployment-sanity-check';

export const deploymentSanityCheckPpPagesAutomation = createDeploymentSanityAutomation({
  id: 'deployment-sanity-check-pp-pages',
  name: 'Deployment Sanity Check PP Pages',
  shortName: 'Deployment Sanity PP',
  description:
    'Runs deployment sanity checks across Godrej Properties project/PP microsite pages, verifying live lead form submissions, thank-you page sub_id capture, and per-page timestamps via headless Chromium (8–11 min pause after every 5 URLs).',
  includeTrackingChecks: false,
  includePayloadAndApiChecks: false,
  cooldownOnAkamaiBlock: false,
  pauseAfterEveryN: PP_BATCH_PAUSE_SIZE,
  batchPauseRangeMs: [PP_BATCH_PAUSE_MIN_MS, PP_BATCH_PAUSE_MAX_MS],
  defaultConfigData: defaultPpPagesConfigJson,
});
