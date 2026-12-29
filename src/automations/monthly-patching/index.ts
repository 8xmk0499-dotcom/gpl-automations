import defaultConfigJson from '../../../data/deployment-sanity-config.json';
import { createDeploymentSanityAutomation, DeploymentSanityTarget } from '../deployment-sanity-check';

const corporateTargets: DeploymentSanityTarget[] = [
  {
    id: 'mp-homepage-gtm',
    suite: 'GTM',
    name: 'Homepage GTM tags',
    url: 'https://www.godrejproperties.com/',
    includeTrackingChecks: true,
    includePayloadAndApiChecks: true,
  },
  {
    id: 'mp-homepage-get-in-touch',
    suite: 'Forms',
    name: 'Homepage - Get In Touch',
    url: 'https://www.godrejproperties.com/',
    homepageNavForm: 'Get In Touch',
    includeTrackingChecks: true,
    includePayloadAndApiChecks: true,
  },
  {
    id: 'mp-homepage-request-callback',
    suite: 'Forms',
    name: 'Homepage - Request Callback',
    url: 'https://www.godrejproperties.com/',
    homepageNavForm: 'Request Callback',
    includeTrackingChecks: true,
    includePayloadAndApiChecks: true,
  },
  {
    id: 'mp-godrej-verano-gurugram',
    suite: 'Forms',
    name: 'Godrej Verano (Gurugram)',
    url: 'https://www.godrejproperties.com/gurugram/residential/godrej-verano',
    includeTrackingChecks: true,
    includePayloadAndApiChecks: true,
  },
  {
    id: 'mp-godrej-varanya-kharghar',
    suite: 'Forms',
    name: 'Godrej Varanya Kharghar',
    url: 'https://www.godrejproperties.com/landing-page/mumbai/residential/godrej-varanya-kharghar/',
    includeTrackingChecks: true,
    includePayloadAndApiChecks: true,
  },
  {
    id: 'mp-crown-residences-golf-links',
    suite: 'Forms',
    name: 'Crown Residences at Godrej Golf Links',
    url: 'https://www.godrejproperties.com/landing-page/noida/residential/crown-residences-at-godrej-golf-links/',
    includeTrackingChecks: true,
    includePayloadAndApiChecks: true,
  },
  {
    id: 'mp-godrej-woods-bangalore',
    suite: 'Forms',
    name: 'Godrej Woods (Bangalore)',
    url: 'https://www.godrejproperties.com/landing-page/bangalore/residential/godrej-woods/',
    includeTrackingChecks: true,
    includePayloadAndApiChecks: true,
  },
];

const ppPageTargets: DeploymentSanityTarget[] = [
  {
    id: 'mp-pp-godrej-brooklyn-avenue',
    suite: 'Forms',
    name: 'Godrej Brooklyn Avenue',
    url: 'https://www.godrej-brooklynavenue.com/',
    includeTrackingChecks: false,
    includePayloadAndApiChecks: false,
  },
  {
    id: 'mp-pp-godrej-lakeside-orchard',
    suite: 'Forms',
    name: 'Godrej Lakeside Orchard',
    url: 'https://www.godrej-lakesideorchard.com/',
    includeTrackingChecks: false,
    includePayloadAndApiChecks: false,
  },
  {
    id: 'mp-pp-godrej-chennai',
    suite: 'Forms',
    name: 'Godrej Chennai',
    url: 'https://www.godrejchennai.co.in/',
    includeTrackingChecks: false,
    includePayloadAndApiChecks: false,
  },
];

const defaultMonthlyPatchingConfigData = {
  targets: [...corporateTargets, ...ppPageTargets],
  testUser: defaultConfigJson.testUser,
  fieldMap: defaultConfigJson.fieldMap,
};

export const monthlyPatchingAutomation = createDeploymentSanityAutomation({
  id: 'monthly-patching',
  name: 'Monthly Patching',
  shortName: 'Monthly Patching',
  description:
    'Combined monthly patching sanity suite covering the selected Godrej Properties corporate/landing pages (GTM, Clarity, Beacon, and lead form API checks) and PP microsites (form submission, sub_id capture, and Akamai cooldown protection).',
  includeTrackingChecks: false,
  includePayloadAndApiChecks: false,
  exportIncludePayloadAndApi: true,
  cooldownOnAkamaiBlock: true,
  defaultConfigData: defaultMonthlyPatchingConfigData,
});
