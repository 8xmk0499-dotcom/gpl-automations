import type { CtaType } from '../deployment-sanity-check/lib/types';
import type { LeadFormTarget } from './types';

const defaultLeadIdParams = ['leadId', 'enquiryId', 'id', 'sub_id'];

function slugFromUrl(url: string, index: number): string {
  try {
    const parsed = new URL(url);
    const slug = parsed.pathname
      .split('/')
      .filter(Boolean)
      .slice(-2)
      .join('-')
      .replace(/[^a-z0-9-]+/gi, '-')
      .toLowerCase();
    return slug || `page-${index + 1}`;
  } catch {
    return `page-${index + 1}`;
  }
}

function isGodrejHomepage(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname.replace(/^www\./, '') === 'godrejproperties.com' &&
      (parsed.pathname === '/' || parsed.pathname === '')
    );
  } catch {
    return false;
  }
}

export function expandLeadFormTargets(
  urls: string[],
  options: { urlOverride?: string; urlFilter?: string; urlLimit?: number } = {}
): LeadFormTarget[] {
  const override = options.urlOverride?.trim();
  let selected = override && /^https?:\/\//i.test(override) ? [override] : [...urls];

  const filter = options.urlFilter?.trim().toLowerCase();
  if (filter && !override) {
    selected = selected.filter((u) => u.toLowerCase().includes(filter));
  }

  const limit =
    options.urlLimit && Number.isFinite(options.urlLimit) && options.urlLimit > 0
      ? Math.floor(options.urlLimit)
      : 0;
  if (limit > 0 && !override) {
    selected = selected.slice(0, limit);
  }

  const expanded: Omit<LeadFormTarget, 'srNo'>[] = [];
  selected.forEach((rawUrl, index) => {
    const baseId = slugFromUrl(rawUrl, index);
    const basePageName = `Marketing Page ${index + 1}`;
    if (isGodrejHomepage(rawUrl)) {
      expanded.push(
        {
          id: `${baseId}-get-in-touch`,
          url: rawUrl,
          pageName: `${basePageName} - Get In Touch`,
          expectedCtaTypes: ['navmenu'],
          forcedHomepageNavForm: 'Get In Touch',
          leadIdParamNames: defaultLeadIdParams,
        },
        {
          id: `${baseId}-request-callback`,
          url: rawUrl,
          pageName: `${basePageName} - Request Callback`,
          expectedCtaTypes: ['navmenu'],
          forcedHomepageNavForm: 'Request Callback',
          leadIdParamNames: defaultLeadIdParams,
        }
      );
    } else {
      expanded.push({
        id: baseId,
        url: rawUrl,
        pageName: basePageName,
        expectedCtaTypes: ['sticky', 'popup', 'onpage'] as CtaType[],
        leadIdParamNames: defaultLeadIdParams,
      });
    }
  });

  return expanded.map((item, idx) => ({ ...item, srNo: idx + 1 }));
}
