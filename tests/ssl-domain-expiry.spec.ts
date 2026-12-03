import { test, expect, Response } from '@playwright/test';
import { getSslExpiry } from '../src/checkers/ssl-checker';
import { extractRegistrableDomain, getDomainExpiry } from '../src/checkers/domain-checker';
import { loadTargetUrls } from '../src/utils/url-loader';
import { PageCheckResult } from '../src/types';

const targetUrls = loadTargetUrls();

test.describe('GPL Property Pages - SSL & Domain Expiry Audit', () => {
  test.use({ ignoreHTTPSErrors: true });

  targetUrls.forEach((targetUrl, index) => {
    const srNo = index + 1;

    test(`[${srNo}] Capture SSL & Domain Expiry for ${targetUrl}`, async ({ page }, testInfo) => {
      let response: Response | null = null;
      let resolvedUrl = targetUrl;
      let httpStatus: number | null = null;

      try {
        response = await page.goto(targetUrl, {
          waitUntil: 'domcontentloaded',
          timeout: 45_000,
        });
        resolvedUrl = page.url() || targetUrl;
        httpStatus = response ? response.status() : null;
      } catch (navErr) {
        console.warn(`Navigation warning for ${targetUrl}:`, navErr);
      }

      const parsedUrl = new URL(resolvedUrl);
      const hostname = parsedUrl.hostname;
      const rootDomain = extractRegistrableDomain(hostname);

      // Case 1: Capture SSL Certificate Expiry (date & timestamp)
      const sslDetails = await test.step('Case 1 - Capture SSL Certificate Expiry', async () => {
        const ssl = await getSslExpiry(hostname, response);
        console.log(`  [SSL] ${targetUrl} -> ${ssl.formattedDateTime} (${ssl.source})`);
        return ssl;
      });

      // Case 2: Capture Domain Expiry (date & timestamp)
      const domainDetails = await test.step('Case 2 - Capture Domain Expiry', async () => {
        const domain = await getDomainExpiry(hostname);
        console.log(`  [Domain] ${rootDomain} -> ${domain.formattedDateTime} (${domain.source})`);
        return domain;
      });

      const pageResult: PageCheckResult = {
        srNo,
        pageLink: targetUrl,
        resolvedUrl,
        hostname,
        rootDomain,
        httpStatus,
        ssl: sslDetails,
        domain: domainDetails,
        checkedAt: new Date().toISOString(),
      };

      await testInfo.attach('expiry-result', {
        body: Buffer.from(JSON.stringify(pageResult), 'utf-8'),
        contentType: 'application/json',
      });

      // Soft assertions so every URL in the list is audited and included in final reports
      expect.soft(sslDetails.isoDate, `SSL expiry missing for ${targetUrl}`).toBeTruthy();
      expect.soft(domainDetails.isoDate, `Domain expiry missing for ${rootDomain}`).toBeTruthy();
    });
  });
});
