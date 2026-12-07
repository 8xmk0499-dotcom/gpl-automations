import type { Locator, Page } from 'playwright-core';
import { CtaDetector } from './cta-detector';
import { fillLeadForm, submitLeadForm } from './form-filler';
import type { EntryPoint, FillResult, FormFieldMap, TestUserPayload } from './types';

export class LandingPage {
  constructor(private readonly page: Page) {}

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
}
