export function appendCacheBuster(url: string): string {
  try {
    const parsedUrl = new URL(url);
    parsedUrl.searchParams.set('busted', String(Date.now()));
    return parsedUrl.toString();
  } catch {
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}busted=${Date.now()}`;
  }
}
