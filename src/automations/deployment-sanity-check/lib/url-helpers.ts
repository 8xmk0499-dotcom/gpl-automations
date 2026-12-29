export function normalizeCanonicalSanityUrl(url: string): string {
  try {
    const parsedUrl = new URL(url.trim());
    if (parsedUrl.hostname.toLowerCase() === 'godrejproperties.com') {
      parsedUrl.protocol = 'https:';
      parsedUrl.hostname = 'www.godrejproperties.com';
    }
    if (
      parsedUrl.hostname.toLowerCase() === 'www.godrejproperties.com' &&
      /^\/landing-page\/.+[^/]$/i.test(parsedUrl.pathname) &&
      !/\.[a-z0-9]+$/i.test(parsedUrl.pathname)
    ) {
      parsedUrl.pathname = `${parsedUrl.pathname}/`;
    }
    return parsedUrl.toString();
  } catch {
    return url;
  }
}

export function appendCacheBuster(url: string): string {
  const canonicalUrl = normalizeCanonicalSanityUrl(url);
  try {
    const parsedUrl = new URL(canonicalUrl);
    parsedUrl.searchParams.set('busted', String(Date.now()));
    return parsedUrl.toString();
  } catch {
    const separator = canonicalUrl.includes('?') ? '&' : '?';
    return `${canonicalUrl}${separator}busted=${Date.now()}`;
  }
}
