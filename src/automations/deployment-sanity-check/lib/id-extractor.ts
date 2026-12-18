const SUB_ID_PARAMS = ['sub_id', 'subid', 'subId', 'sub-id'];

function findParamCaseInsensitive(params: URLSearchParams, paramNames: string[]): string {
  for (const target of paramNames) {
    const exact = params.get(target);
    if (exact?.trim()) return exact.trim();
  }

  const lowerTargets = paramNames.map((n) => n.toLowerCase());
  for (const target of lowerTargets) {
    for (const [key, value] of params.entries()) {
      if (key.toLowerCase() === target && value?.trim()) {
        return value.trim();
      }
    }
  }
  return '';
}

function getCandidateParamLists(parsed: URL): URLSearchParams[] {
  const lists: URLSearchParams[] = [parsed.searchParams];
  const hashQueryIdx = parsed.hash.indexOf('?');
  if (hashQueryIdx !== -1) {
    lists.push(new URLSearchParams(parsed.hash.slice(hashQueryIdx + 1)));
  }
  return lists;
}

export function extractSubId(url: string): string {
  try {
    const parsed = new URL(url);
    for (const params of getCandidateParamLists(parsed)) {
      const value = findParamCaseInsensitive(params, SUB_ID_PARAMS);
      if (value) return value;
    }
    return '';
  } catch {
    const match = url.match(/[?&#]sub[-_]?id=([^&#]+)/i);
    return match?.[1] ? decodeURIComponent(match[1]).trim() : '';
  }
}

export function extractLeadId(
  url: string,
  paramNames: string[] = ['sub_id', 'leadId', 'enquiryId', 'id']
): string {
  try {
    const parsed = new URL(url);
    for (const params of getCandidateParamLists(parsed)) {
      const value = findParamCaseInsensitive(params, paramNames);
      if (value) return value;
    }

    const pathMatch = parsed.pathname.match(/(?:lead|enquiry|crm)[-/](\w[\w-]+)/i);
    return pathMatch?.[1] || '';
  } catch {
    return '';
  }
}
