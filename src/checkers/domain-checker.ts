import net from 'net';
import { getDomain } from 'tldts';
import { DomainExpiryDetails } from '../types';
import {
  classifyExpiryStatus,
  computeDaysRemaining,
  formatDateTimeUtc,
} from '../utils/date-format';

interface RdapEvent {
  eventAction?: string;
  eventDate?: string;
}

interface RdapEntity {
  roles?: string[];
  vcardArray?: [string, Array<[string, Record<string, unknown>, string, string | string[]]>];
}

interface RdapResponse {
  events?: RdapEvent[];
  entities?: RdapEntity[];
}

const TLD_WHOIS_SERVERS: Record<string, string> = {
  com: 'whois.verisign-grs.com',
  net: 'whois.verisign-grs.com',
  org: 'whois.pir.org',
  in: 'whois.nixiregistry.in',
  'co.in': 'whois.nixiregistry.in',
  'org.in': 'whois.nixiregistry.in',
  'net.in': 'whois.nixiregistry.in',
  'firm.in': 'whois.nixiregistry.in',
  'gen.in': 'whois.nixiregistry.in',
  'ind.in': 'whois.nixiregistry.in',
  io: 'whois.nic.io',
  co: 'whois.registry.co',
  info: 'whois.afilias.net',
  biz: 'whois.biz',
};

const domainCache = new Map<string, DomainExpiryDetails>();
const inFlightDomainLookups = new Map<string, Promise<DomainExpiryDetails>>();

/**
 * Clears the in-memory domain cache (call at the start of a fresh automation run).
 */
export function clearDomainCache(): void {
  domainCache.clear();
}

/**
 * Extracts the registrable domain (e.g., "www.godrejproperties.com" -> "godrejproperties.com").
 */
export function extractRegistrableDomain(hostname: string): string {
  const parsed = getDomain(hostname);
  return parsed || hostname.replace(/^www\./i, '');
}

function extractRegistrarFromRdap(entities?: RdapEntity[]): string | undefined {
  if (!Array.isArray(entities)) return undefined;
  for (const entity of entities) {
    if (entity.roles?.includes('registrar') && Array.isArray(entity.vcardArray)) {
      const props = entity.vcardArray[1];
      if (!Array.isArray(props)) continue;
      for (const prop of props) {
        if (prop[0] === 'fn' && typeof prop[3] === 'string') {
          return prop[3];
        }
      }
    }
  }
  return undefined;
}

async function queryRdap(domain: string): Promise<{ expiryDate: Date; registrar?: string; source: string }> {
  const tld = domain.split('.').pop()?.toLowerCase() || '';
  const endpoints = [`https://rdap.org/domain/${encodeURIComponent(domain)}`];

  if (tld === 'com') {
    endpoints.push(`https://rdap.verisign.com/com/v1/domain/${encodeURIComponent(domain)}`);
  } else if (tld === 'net') {
    endpoints.push(`https://rdap.verisign.com/net/v1/domain/${encodeURIComponent(domain)}`);
  }

  let lastError = 'Unknown RDAP error';
  for (const url of endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      const res = await fetch(url, {
        headers: { Accept: 'application/rdap+json, application/json' },
        redirect: 'follow',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        lastError = `RDAP HTTP ${res.status} from ${url}`;
        continue;
      }

      const data = (await res.json()) as RdapResponse;
      const expEvent = data.events?.find(
        (e) =>
          e.eventAction?.toLowerCase() === 'expiration' ||
          e.eventAction?.toLowerCase() === 'soft expiration'
      );

      if (!expEvent?.eventDate) {
        lastError = `RDAP response missing expiration event from ${url}`;
        continue;
      }

      const parsedDate = new Date(expEvent.eventDate);
      if (Number.isNaN(parsedDate.getTime())) {
        lastError = `Unparseable RDAP expiration date "${expEvent.eventDate}"`;
        continue;
      }

      return {
        expiryDate: parsedDate,
        registrar: extractRegistrarFromRdap(data.entities),
        source: 'RDAP',
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(lastError);
}

function rawWhoisQuery(server: string, query: string, timeoutMs: number = 8_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const socket = net.createConnection({ host: server, port: 43 }, () => {
      socket.write(`${query}\r\n`);
    });

    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new Error(`WHOIS query timed out for ${server}`));
    });

    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    socket.on('error', (err) => {
      socket.destroy();
      reject(err);
    });
  });
}

function parseWhoisExpiry(rawText: string): { expiryDate: Date | null; registrar?: string } {
  const expiryPatterns = [
    /Registry Expiry Date:\s*(.+)/i,
    /Registrar Registration Expiration Date:\s*(.+)/i,
    /Expiration Date:\s*(.+)/i,
    /Expiry Date:\s*(.+)/i,
    /Expires On:\s*(.+)/i,
    /Paid-till:\s*(.+)/i,
    /Renewal date:\s*(.+)/i,
  ];

  let expiryDate: Date | null = null;
  for (const regex of expiryPatterns) {
    const match = rawText.match(regex);
    if (match?.[1]) {
      const candidate = new Date(match[1].trim());
      if (!Number.isNaN(candidate.getTime())) {
        expiryDate = candidate;
        break;
      }
    }
  }

  const registrarMatch = rawText.match(/^\s*Registrar:\s*(.+)$/im);
  const registrar = registrarMatch?.[1]?.trim();

  return { expiryDate, registrar };
}

async function discoverWhoisServerFromIana(domainOrTld: string): Promise<string> {
  const ianaText = await rawWhoisQuery('whois.iana.org', domainOrTld);
  const match = ianaText.match(/^(?:refer|whois):\s*(\S+)/im);
  if (!match?.[1]) {
    throw new Error(`No WHOIS server found via IANA for ${domainOrTld}`);
  }
  return match[1].trim();
}

async function queryWhois(domain: string): Promise<{ expiryDate: Date; registrar?: string; source: string }> {
  const parts = domain.toLowerCase().split('.');
  const tldTwo = parts.length >= 2 ? parts.slice(-2).join('.') : '';
  const tldOne = parts[parts.length - 1] || '';

  const candidateServer = TLD_WHOIS_SERVERS[tldTwo] || TLD_WHOIS_SERVERS[tldOne];
  let server = candidateServer;
  let primaryText: string;

  if (server) {
    try {
      primaryText = await rawWhoisQuery(server, domain);
    } catch {
      // Fallback to IANA referral if a cached TLD WHOIS hostname fails/changes
      server = await discoverWhoisServerFromIana(tldOne || domain);
      primaryText = await rawWhoisQuery(server, domain);
    }
  } else {
    server = await discoverWhoisServerFromIana(tldOne || domain);
    primaryText = await rawWhoisQuery(server, domain);
  }

  let parsed = parseWhoisExpiry(primaryText);

  // Follow Registrar WHOIS referral if primary registry response lacks expiry or for richer detail
  const referralMatch = primaryText.match(/Registrar WHOIS Server:\s*(\S+)/i);
  if (!parsed.expiryDate && referralMatch?.[1] && referralMatch[1].toLowerCase() !== server.toLowerCase()) {
    const referralText = await rawWhoisQuery(referralMatch[1].trim(), domain);
    const referralParsed = parseWhoisExpiry(referralText);
    if (referralParsed.expiryDate) {
      parsed = {
        expiryDate: referralParsed.expiryDate,
        registrar: referralParsed.registrar || parsed.registrar,
      };
    }
  }

  if (!parsed.expiryDate) {
    throw new Error(`Could not parse expiry date from WHOIS response (${server})`);
  }

  return {
    expiryDate: parsed.expiryDate,
    registrar: parsed.registrar,
    source: `WHOIS (${server})`,
  };
}

/**
 * Looks up domain registration expiry date and timestamp via RDAP with raw TCP WHOIS fallback.
 * Results and in-flight requests are deduplicated per registrable domain to avoid registry rate limits.
 */
export async function getDomainExpiry(hostname: string): Promise<DomainExpiryDetails> {
  const registrableDomain = extractRegistrableDomain(hostname);

  const cached = domainCache.get(registrableDomain);
  if (cached) {
    return cached;
  }

  const inFlight = inFlightDomainLookups.get(registrableDomain);
  if (inFlight) {
    return inFlight;
  }

  const lookupPromise = (async (): Promise<DomainExpiryDetails> => {
    try {
      let lookup: { expiryDate: Date; registrar?: string; source: string };
      try {
        lookup = await queryRdap(registrableDomain);
      } catch {
        lookup = await queryWhois(registrableDomain);
      }

      const daysRemaining = computeDaysRemaining(lookup.expiryDate);
      const result: DomainExpiryDetails = {
        isoDate: lookup.expiryDate.toISOString(),
        formattedDateTime: formatDateTimeUtc(lookup.expiryDate),
        daysRemaining,
        status: classifyExpiryStatus(daysRemaining),
        source: lookup.source,
        registrar: lookup.registrar,
        registrableDomain,
      };

      domainCache.set(registrableDomain, result);
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const failed: DomainExpiryDetails = {
        isoDate: null,
        formattedDateTime: `Error: ${message}`,
        daysRemaining: null,
        status: 'error',
        source: 'Domain Lookup Failed',
        registrableDomain,
        error: message,
      };
      domainCache.set(registrableDomain, failed);
      return failed;
    } finally {
      inFlightDomainLookups.delete(registrableDomain);
    }
  })();

  inFlightDomainLookups.set(registrableDomain, lookupPromise);
  return lookupPromise;
}
