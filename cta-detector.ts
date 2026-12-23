import type { Locator, Page } from 'playwright-core';
import type { CtaType, EntryPoint } from './types';

const stickyTriggerSelector = [
  "[class*='sticky' i]",
  "[id*='sticky' i]",
  "[class*='float' i]",
  "[id*='float' i]",
  "[class*='enquir' i]",
  "[id*='enquir' i]",
  "[class*='inquir' i]",
  "[id*='inquir' i]",
  "[class*='quote' i]",
  "[id*='quote' i]",
  "[class*='callback' i]",
  "[id*='callback' i]",
  "[class*='visit' i]",
  "[id*='visit' i]",
  "[class*='schedule' i]",
  "[id*='schedule' i]",
  "[class*='price' i]",
  "[id*='price' i]",
  '[data-bs-toggle]',
  '[data-toggle]',
  'button',
  'a',
  "[role='button']",
].join(',');

const popupFormSelector = [
  '#leadPopup form',
  '#leadPopup',
  "[id*='lead' i]",
  "[id*='popup' i] form",
  "[id*='popup' i]",
  "[class*='popup' i] form",
  "[class*='popup' i]",
  "[class*='modal' i] form",
  "[class*='modal' i]",
  "[role='dialog'] form",
  "[role='dialog']",
].join(',');

const onPageFormSelector = [
  "form:not([id*='search' i])",
  "[class*='form' i] form",
  "[class*='form' i]",
  "[id*='form' i]",
  "[class*='enquir' i]",
  "[id*='enquir' i]",
  "[class*='contact' i]",
  "[id*='contact' i]",
  "[class*='callback' i]",
  "[id*='callback' i]",
  "[class*='visit' i]",
  "[id*='visit' i]",
  "[class*='schedule' i]",
  "[id*='schedule' i]",
].join(',');

const stickyOpenedFormSelector = [
  '#enquire-form',
  '.enquire-form-slide',
  '#frmContactus',
  '.frmContactus',
  "[id*='enquir' i] form",
  "[class*='enquir' i] form",
  "[id*='enquir' i]",
  "[class*='enquir' i]",
  "[id*='contact' i] form",
  "[class*='contact' i] form",
  "[id*='contact' i]",
  "[class*='contact' i]",
  "[id*='schedule' i] form",
  "[class*='schedule' i] form",
  "[id*='schedule' i]",
  "[class*='schedule' i]",
  "[id*='visit' i] form",
  "[class*='visit' i] form",
  "[id*='visit' i]",
  "[class*='visit' i]",
  popupFormSelector,
].join(',');

const downloadBrochurePattern = /download\s*(e-)?brochure|brochure\s*download|download brochure/i;

async function visible(locator: Locator, timeout = 500): Promise<boolean> {
  return locator.first().isVisible({ timeout }).catch(() => false);
}

function entryPoint(
  type: CtaType,
  root: Locator,
  description: string,
  trigger?: Locator
): EntryPoint {
  return { type, root, trigger, description };
}

export class CtaDetector {
  constructor(private readonly page: Page) {}

  async closeHomepageDisclaimerIfVisible(): Promise<void> {
    const disclaimer = this.page.locator('.disclaimer-modal.open, .disclaimer-modal').filter({
      has: this.page.locator("button, a, [role='button']"),
    });
    if (!(await visible(disclaimer, 500))) return;

    const agreeButton = disclaimer
      .locator("button, a, [role='button']")
      .filter({ hasText: /agree|accept|ok|continue|proceed|close/i })
      .first();
    if (await visible(agreeButton, 500)) {
      await agreeButton.click({ force: true }).catch(() => undefined);
      await this.page.waitForTimeout(500);
      return;
    }

    await this.page.keyboard.press('Escape').catch(() => undefined);
    await this.page.waitForTimeout(300);
  }

  async openHomepageNavCallForm(label: 'Get In Touch' | 'Request Callback'): Promise<EntryPoint> {
    await this.closeHomepageDisclaimerIfVisible();

    const popover = this.page.locator('.popover-contact').first();
    if (!(await visible(popover, 1_500))) {
      throw new Error('Homepage call icon menu was not found.');
    }

    await popover.hover().catch(() => undefined);
    await popover.evaluate((root, wantedLabel) => {
      const normalizedWanted = String(wantedLabel).trim().toLowerCase();
      const link = Array.from(root.querySelectorAll('a')).find((item) =>
        (item.textContent || '').trim().toLowerCase().includes(normalizedWanted)
      );
      link?.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, view: window })
      );
    }, label);

    const formSelector =
      label === 'Request Callback'
        ? '#home-call-back, #home-call-back form'
        : '#home-get-in-touch, #home-get-in-touch form';
    const deadline = Date.now() + 8_000;
    while (Date.now() < deadline) {
      const openedForm = await this.findBestUsableContainer(
        this.page
          .locator(formSelector)
          .filter({ has: this.page.locator("input:not([type='hidden']), select, textarea") })
          .filter({ has: this.page.locator("button, input[type='submit'], a, [role='button']") })
      );
      if (openedForm) {
        return entryPoint('navmenu', openedForm, `Homepage call menu opened ${label} form`, popover);
      }
      await this.page.waitForTimeout(500);
    }

    throw new Error(`Homepage call menu opened, but the ${label} form was not visible.`);
  }

  async detectPassive(timeoutMs = 8_000): Promise<EntryPoint | undefined> {
    const passiveDeadline = Date.now() + timeoutMs;
    let onPageCandidate: EntryPoint | undefined;

    while (Date.now() < passiveDeadline) {
      const popup = await this.findBestUsableContainer(
        this.page
          .locator(popupFormSelector)
          .filter({ has: this.page.locator("input:not([type='hidden']), select, textarea") })
          .filter({ has: this.page.locator("button, input[type='submit'], a, [role='button']") })
      );
      if (popup) {
        return entryPoint('popup', popup, 'Popup lead form appeared first');
      }

      if (!onPageCandidate) {
        const onPageForm = await this.findBestUsableContainer(
          this.page
            .locator(onPageFormSelector)
            .filter({ has: this.page.locator("input:not([type='hidden']), select, textarea") })
            .filter({ has: this.page.locator("button, input[type='submit'], a, [role='button']") })
        );
        if (onPageForm) {
          onPageCandidate = entryPoint('onpage', onPageForm, 'On-page lead form was visible');
        }
      }

      await this.page.waitForTimeout(500);
    }

    return onPageCandidate;
  }

  async detect(timeoutMs = 18_000): Promise<EntryPoint> {
    const deadline = Date.now() + timeoutMs;
    const passiveCandidate = await this.detectPassive(Math.min(7_000, timeoutMs));
    if (passiveCandidate) return passiveCandidate;

    while (Date.now() < deadline) {
      const popup = await this.findBestUsableContainer(
        this.page
          .locator(popupFormSelector)
          .filter({ has: this.page.locator("input:not([type='hidden']), select, textarea") })
          .filter({ has: this.page.locator("button, input[type='submit'], a, [role='button']") })
      );
      if (popup) {
        return entryPoint('popup', popup, 'Popup lead form appeared first');
      }

      const onPageForm = await this.findBestUsableContainer(
        this.page
          .locator(onPageFormSelector)
          .filter({ has: this.page.locator("input:not([type='hidden']), select, textarea") })
          .filter({ has: this.page.locator("button, input[type='submit'], a, [role='button']") })
      );
      if (onPageForm) {
        return entryPoint('onpage', onPageForm, 'On-page lead form was visible');
      }

      const stickyTriggers = await this.findStickyTriggers();
      for (const stickyTrigger of stickyTriggers.slice(0, 3)) {
        await stickyTrigger.click({ force: true }).catch(() => undefined);
        await this.page.waitForTimeout(700);
        const openedForm =
          (await this.findBestUsableContainer(
            this.page
              .locator(stickyOpenedFormSelector)
              .filter({ has: this.page.locator("input:not([type='hidden']), select, textarea") })
              .filter({ has: this.page.locator("button, input[type='submit'], a, [role='button']") })
          )) ||
          (await this.findBestUsableContainer(
            this.page
              .locator(popupFormSelector)
              .filter({ has: this.page.locator("input:not([type='hidden']), select, textarea") })
              .filter({ has: this.page.locator("button, input[type='submit'], a, [role='button']") })
          ));
        if (openedForm) {
          return entryPoint('sticky', openedForm, 'Sticky CTA opened a lead form', stickyTrigger);
        }
      }

      await this.page.waitForTimeout(500);
    }

    throw new Error('No lead form entry point found within timeout');
  }

  async detectSticky(timeoutMs = 8_000): Promise<EntryPoint | undefined> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const stickyTriggers = await this.findStickyTriggers();
      for (const stickyTrigger of stickyTriggers.slice(0, 3)) {
        await stickyTrigger.click({ force: true }).catch(() => undefined);
        await this.page.waitForTimeout(700);
        const openedForm = await this.findBestUsableContainer(
          this.page
            .locator(stickyOpenedFormSelector)
            .filter({ has: this.page.locator("input:not([type='hidden']), select, textarea") })
            .filter({ has: this.page.locator("button, input[type='submit'], a, [role='button']") })
        );
        if (openedForm) {
          return entryPoint('sticky', openedForm, 'Sticky CTA opened a lead form', stickyTrigger);
        }
      }

      await this.page.waitForTimeout(500);
    }

    return undefined;
  }

  private async findBestUsableContainer(candidates: Locator): Promise<Locator | undefined> {
    const count = await candidates.count();
    let best: { locator: Locator; fieldCount: number; score: number } | undefined;

    for (let index = 0; index < count; index += 1) {
      const candidate = candidates.nth(index);
      if (!(await this.isUsableFormContainer(candidate))) continue;
      if (await this.isDownloadBrochureContainer(candidate)) continue;
      const fieldCount = await this.visibleFieldCount(candidate);
      const score = await this.containerPriority(candidate);
      if (!best || score > best.score || (score === best.score && fieldCount < best.fieldCount)) {
        best = { locator: candidate, fieldCount, score };
      }
    }

    return best?.locator;
  }

  private async containerPriority(candidate: Locator): Promise<number> {
    return candidate
      .evaluate((node) => {
        const element = node as HTMLElement;
        const rect = element.getBoundingClientRect();
        const text = [
          element.id,
          typeof element.className === 'string' ? element.className : '',
          element.getAttribute('role'),
          element.closest(
            ".modal, .modal-dialog, .modal-content, [role='dialog'], [class*='popup' i], [id*='popup' i]"
          )?.className || '',
          element.closest(".desktop-summary, footer, [class*='footer' i]")?.className || '',
        ]
          .join(' ')
          .toLowerCase();

        let score = 0;
        if (/modal|dialog|popup/.test(text)) score += 1000;
        if (/desktop-summary|footer/.test(text)) score -= 500;
        if (rect.top >= 0 && rect.top < window.innerHeight * 0.7) score += 120;
        if (rect.left > window.innerWidth * 0.2 && rect.right < window.innerWidth * 0.85) score += 80;
        if (window.getComputedStyle(element).position === 'fixed') score += 60;
        return score;
      })
      .catch(() => 0);
  }

  private async visibleFieldCount(candidate: Locator): Promise<number> {
    return candidate
      .evaluate((node) => {
        const root = node as HTMLElement;
        return Array.from(root.querySelectorAll("input:not([type='hidden']), select, textarea")).filter(
          (field) => {
            const element = field as HTMLElement;
            const rect = element.getBoundingClientRect();
            const style = window.getComputedStyle(element);
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              style.visibility !== 'hidden' &&
              style.display !== 'none'
            );
          }
        ).length;
      })
      .catch(() => Number.MAX_SAFE_INTEGER);
  }

  private async isUsableFormContainer(candidate: Locator): Promise<boolean> {
    if (!(await visible(candidate, 250))) return false;
    return candidate
      .evaluate((node) => {
        const root = node as HTMLElement;
        if (root.matches('html, body')) return false;
        const viewportFrame = root.closest(
          ".sidebar-contact, .enquire-form-slide, #enquire-form, .modal, .modal-dialog, .modal-content, [role='dialog'], [class*='popup' i], [id*='popup' i], [class*='fixed' i], [id*='fixed' i], [class*='sticky' i], [id*='sticky' i]"
        ) as HTMLElement | null;
        const checkedRoot = viewportFrame || root;
        const rootRect = checkedRoot.getBoundingClientRect();
        const rootStyle = window.getComputedStyle(checkedRoot);
        const rootText = [
          checkedRoot.id,
          typeof checkedRoot.className === 'string' ? checkedRoot.className : '',
        ]
          .join(' ')
          .toLowerCase();
        const rootMustBeInViewport =
          rootStyle.position === 'fixed' ||
          rootStyle.position === 'sticky' ||
          /slide|sidebar|fixed|modal|popup/.test(rootText);
        const rootInViewport =
          rootRect.right > 0 &&
          rootRect.bottom > 0 &&
          rootRect.left < window.innerWidth &&
          rootRect.top < window.innerHeight;
        if (rootMustBeInViewport && !rootInViewport) return false;

        const visibleFields = Array.from(
          root.querySelectorAll("input:not([type='hidden']), select, textarea")
        ).filter((field) => {
          const element = field as HTMLElement;
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          const fieldInViewport =
            rect.right > 0 &&
            rect.bottom > 0 &&
            rect.left < window.innerWidth &&
            rect.top < window.innerHeight;
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== 'hidden' &&
            style.display !== 'none' &&
            (!rootMustBeInViewport || fieldInViewport)
          );
        });

        const visibleSubmit = Array.from(
          root.querySelectorAll("button, input[type='submit'], a, [role='button']")
        ).some((button) => {
          const element = button as HTMLElement;
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          const buttonInViewport =
            rect.right > 0 &&
            rect.bottom > 0 &&
            rect.left < window.innerWidth &&
            rect.top < window.innerHeight;
          const text = [
            element.textContent,
            element.getAttribute('value'),
            element.getAttribute('aria-label'),
            element.getAttribute('title'),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== 'hidden' &&
            style.display !== 'none' &&
            style.pointerEvents !== 'none' &&
            (!rootMustBeInViewport || buttonInViewport) &&
            /submit|send|get\s*in\s*touch|contact|enquire|inquire|download|book|request|price|visit|schedule|callback|call back/i.test(
              text
            )
          );
        });
        return visibleFields.length >= 2 && visibleSubmit;
      })
      .catch(() => false);
  }

  private async isDownloadBrochureContainer(candidate: Locator): Promise<boolean> {
    return candidate
      .evaluate((node, patternSource) => {
        const root = node as HTMLElement;
        const pattern = new RegExp(patternSource, 'i');
        const headingText = Array.from(
          root.querySelectorAll("h1, h2, h3, h4, legend, .title, [class*='title' i]")
        )
          .map((item) => item.textContent || '')
          .join(' ');
        const buttonText = Array.from(
          root.querySelectorAll("button, input[type='submit'], a, [role='button']")
        )
          .map((button) =>
            [
              button.textContent,
              button.getAttribute('value'),
              button.getAttribute('aria-label'),
              button.getAttribute('title'),
            ]
              .filter(Boolean)
              .join(' ')
          )
          .join(' ');
        return pattern.test(`${headingText} ${buttonText}`);
      }, downloadBrochurePattern.source)
      .catch(() => false);
  }

  private async findStickyTriggers(): Promise<Locator[]> {
    const candidates = this.page.locator(stickyTriggerSelector);
    const count = await candidates.count();
    const ranked: Array<{ locator: Locator; score: number }> = [];

    for (let index = 0; index < count; index += 1) {
      const candidate = candidates.nth(index);
      if (!(await visible(candidate, 100))) continue;
      const score = await candidate
        .evaluate((node) => {
          const element = node as HTMLElement;
          if (element.querySelector("input:not([type='hidden']), select, textarea")) return -1000;
          if (element.matches("button[type='submit'], input[type='submit']")) return -1000;

          const rect = node.getBoundingClientRect();
          const style = window.getComputedStyle(node);
          if (style.pointerEvents === 'none') return -1000;
          const text = [
            node.textContent,
            node.getAttribute('aria-label'),
            node.getAttribute('title'),
            node.id,
            typeof node.className === 'string' ? node.className : '',
            node.getAttribute('onclick'),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();

          let value = 0;
          if (/download\s*(e-)?brochure|brochure\s*download|download brochure/.test(text))
            return -1000;
          const hasLeadIntent =
            /enquir|inquir|invite|lead|quote|eoi|book|contact|schedule|visit/.test(text);
          if (/menu[-_\s]?toggle|nav(bar)?[-_\s]?toggl|hamburger/.test(text) && !hasLeadIntent) {
            return -1000;
          }
          if (hasLeadIntent) value += 80;
          if (/fixed|sticky|sidebar/.test(text)) value += 40;
          if (
            /toggle/.test(text) &&
            (hasLeadIntent ||
              node.hasAttribute('data-bs-toggle') ||
              node.hasAttribute('data-toggle'))
          ) {
            value += 40;
          }
          if (style.position === 'fixed' || style.position === 'sticky') value += 40;
          if (rect.left <= 140 || rect.right >= window.innerWidth - 140) value += 30;
          if (node.tagName.toLowerCase() === 'a' && node.getAttribute('href')?.match(/^https?:/))
            value -= 60;
          return value;
        })
        .catch(() => 0);

      if (score >= 50) {
        ranked.push({ locator: candidate, score });
      }
    }
    ranked.sort((a, b) => b.score - a.score);
    return ranked.map((item) => item.locator);
  }
}
