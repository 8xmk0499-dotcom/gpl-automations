export function extractLeadId(
  url: string,
  paramNames: string[] = ['leadId', 'enquiryId', 'id', 'sub_id']
): string {
  try {
    const parsed = new URL(url);
    for (const paramName of paramNames) {
      const value = parsed.searchParams.get(paramName);
      if (value?.trim()) return value.trim();
    }

    const pathMatch = parsed.pathname.match(/(?:lead|enquiry|crm)[-/](\w[\w-]+)/i);
    return pathMatch?.[1] || '';
  } catch {
    return '';
  }
}
