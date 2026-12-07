import type { Locator, Page } from 'playwright-core';
import { CtaDetector } from './cta-detector';
import {
  fillLeadForm,
  isSubmitStillClickable,
  submitLeadForm,
  submitLeadFormFallback,
} from './form-filler';
import type { EntryPoint, FillResult, FormFieldMap, TestUserPayload } from './types';

export class LandingPage {
  constructor(private readonly page: Page) {}

  async goto(url: string): Promise<number | undefined> {
    const response = await this.page
      .goto(url, { waitUntil: 'commit', timeout: 35_000 })
      .catch(() => undefined);
    await this.page.waitForLoadState('domcontentloaded', { timeout: 35_000 }).catch(() => undefined);
    await this.page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => undefined);
    const pageReportedStatus = await this.page
      .evaluate(() => {
        const navigation = performance.getEntriesByType('navigation')[0] as
          | (PerformanceNavigationTiming & { responseStatus?: number })
          | undefined;
        return typeof navigation?.responseStatus === 'number' && navigation.responseStatus > 0
          ? navigation.responseStatus
          : undefined;
      })
      .catch(() => undefined);
    return pageReportedStatus ?? response?.status();
  }

  private async keepEntryPointInViewport(entryPoint: EntryPoint): Promise<void> {
    await entryPoint.root.scrollIntoViewIfNeeded({ timeout: 5_000 }).catch(() => undefined);
    await this.page.waitForTimeout(250);
    await entryPoint.root
      .evaluate((node) => {
        const element = node as HTMLElement;
        const rect = element.getBoundingClientRect();
        if (rect.top < 80 || rect.bottom > window.innerHeight - 40) {
          element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        }
      })
      .catch(() => undefined);
    await this.page.waitForTimeout(250);
  }

  async detectLeadEntryPoint(): Promise<EntryPoint> {
    return new CtaDetector(this.page).detect();
  }

  async detectPassiveLeadEntryPoint(timeoutMs = 1_500): Promise<EntryPoint | undefined> {
    return new CtaDetector(this.page).detectPassive(timeoutMs);
  }

  async detectStickyLeadEntryPoint(timeoutMs = 8_000): Promise<EntryPoint | undefined> {
    return new CtaDetector(this.page).detectSticky(timeoutMs);
  }

  async openHomepageNavCallForm(label: 'Get In Touch' | 'Request Callback'): Promise<EntryPoint> {
    return new CtaDetector(this.page).openHomepageNavCallForm(label);
  }

  async fillLeadForm(
    entryPoint: EntryPoint,
    fieldMap: FormFieldMap,
    payload: TestUserPayload
  ): Promise<FillResult> {
    await this.keepEntryPointInViewport(entryPoint);
    return fillLeadForm(entryPoint.root, fieldMap, payload);
  }

  async submitLeadForm(entryPoint: EntryPoint): Promise<Locator | undefined> {
    await this.keepEntryPointInViewport(entryPoint);
    return submitLeadForm(entryPoint.root);
  }

  async submitLeadFormFallback(entryPoint: EntryPoint): Promise<Locator | undefined> {
    await this.keepEntryPointInViewport(entryPoint);
    return submitLeadFormFallback(entryPoint.root);
  }

  async isSubmitStillClickable(submit: Locator | undefined): Promise<boolean> {
    return isSubmitStillClickable(submit);
  }
}
