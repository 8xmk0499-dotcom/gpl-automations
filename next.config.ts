import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['exceljs', 'playwright-core', '@sparticuz/chromium'],
  outputFileTracingIncludes: {
    '/api/automations/monotype-page-analysis/**/*': [
      './node_modules/@sparticuz/chromium/bin/**/*',
    ],
    '/api/automations/landing-page-analysis/**/*': [
      './node_modules/@sparticuz/chromium/bin/**/*',
    ],
    '/api/automations/deployment-sanity-check/**/*': [
      './node_modules/@sparticuz/chromium/bin/**/*',
    ],
    '/api/automations/lead-form-submission/**/*': [
      './node_modules/@sparticuz/chromium/bin/**/*',
    ],
    '/api/automations/[automationId]/run': [
      './node_modules/@sparticuz/chromium/bin/**/*',
    ],
  },
};

export default nextConfig;
