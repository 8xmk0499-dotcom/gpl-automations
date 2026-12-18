import defaultPpGoLiveUrlsJson from '../../../data/pp-go-live-urls.json';
import { createLandingPageAnalysisAutomation } from '../landing-page-analysis';

export const ppGoLiveCheckAutomation = createLandingPageAnalysisAutomation({
  id: 'pp-go-live-check',
  name: 'PP Go Live Check',
  shortName: 'PP Go Live Check',
  description:
    'Complete 16-column GPL PP page audit via headless Chromium: cache-busting (?busted=), HTTP 200, password gates, GTM-M7T2KZD & other GTM tags, Monotype GI Sans, live form submission + thank-you Sub ID & payload, SEO metadata, and Page Speed.',
  includeBeaconClarityGclidIp: false,
  defaultUrlsData: defaultPpGoLiveUrlsJson,
});
