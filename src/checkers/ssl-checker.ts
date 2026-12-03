import tls from 'tls';
import { SslExpiryDetails } from '../types';
import {
  classifyExpiryStatus,
  computeDaysRemaining,
  formatDateTimeUtc,
} from '../utils/date-format';

export interface SecurityDetailsLike {
  validTo?: number;
  validFrom?: number;
  subjectName?: string | null;
  issuer?: string | null;
  protocol?: string | null;
}

export interface PlaywrightResponseLike {
  securityDetails(): Promise<SecurityDetailsLike | null>;
}

interface TlsInspectResult {
  validTo: Date;
  validFrom: Date | null;
  subjectCN?: string;
  issuer?: string;
  protocol?: string;
}

/**
 * Performs a direct TLS handshake to inspect the peer certificate's expiry date and timestamp.
 * Uses `rejectUnauthorized: false` so expired/invalid certs can still be inspected and reported.
 */
export function inspectTlsCertificate(
  hostname: string,
  port: number = 443,
  timeoutMs: number = 15000
): Promise<TlsInspectResult> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(
      {
        host: hostname,
        port,
        servername: hostname,
        rejectUnauthorized: false,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          const protocol = socket.getProtocol() || undefined;
          socket.end();

          if (!cert || !cert.valid_to) {
            reject(new Error(`No peer SSL certificate returned by ${hostname}:${port}`));
            return;
          }

          const validTo = new Date(cert.valid_to);
          if (Number.isNaN(validTo.getTime())) {
            reject(new Error(`Unparseable SSL valid_to value: "${cert.valid_to}"`));
            return;
          }

          const validFrom = cert.valid_from ? new Date(cert.valid_from) : null;
          const subjectCN =
            typeof cert.subject?.CN === 'string'
              ? cert.subject.CN
              : Array.isArray(cert.subject?.CN)
              ? cert.subject.CN[0]
              : undefined;
          const issuerRaw = cert.issuer?.O || cert.issuer?.CN;
          const issuer = Array.isArray(issuerRaw) ? issuerRaw[0] : issuerRaw;

          resolve({
            validTo,
            validFrom: validFrom && !Number.isNaN(validFrom.getTime()) ? validFrom : null,
            subjectCN,
            issuer,
            protocol,
          });
        } catch (err) {
          socket.destroy();
          reject(err);
        }
      }
    );

    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      reject(new Error(`TLS handshake timed out after ${timeoutMs}ms for ${hostname}:${port}`));
    });

    socket.on('error', (err) => {
      socket.destroy();
      reject(err);
    });
  });
}

/**
 * Captures SSL certificate expiry using Playwright's Response.securityDetails() first,
 * with a direct Node TLS handshake fallback if Playwright does not expose security details.
 */
export async function getSslExpiry(
  hostname: string,
  playwrightResponse?: PlaywrightResponseLike | null,
  timeoutMs: number = 10_000
): Promise<SslExpiryDetails> {
  try {
    if (playwrightResponse) {
      const sec = await playwrightResponse.securityDetails();
      if (sec && typeof sec.validTo === 'number' && sec.validTo > 0) {
        const validTo = new Date(sec.validTo * 1000);
        const validFrom =
          typeof sec.validFrom === 'number' && sec.validFrom > 0
            ? new Date(sec.validFrom * 1000)
            : null;
        const daysRemaining = computeDaysRemaining(validTo);

        return {
          isoDate: validTo.toISOString(),
          formattedDateTime: formatDateTimeUtc(validTo),
          daysRemaining,
          status: classifyExpiryStatus(daysRemaining),
          source: 'Playwright securityDetails',
          subjectCN: sec.subjectName || undefined,
          issuer: sec.issuer || undefined,
          validFromIso: validFrom ? validFrom.toISOString() : null,
          protocol: sec.protocol || undefined,
        };
      }
    }

    const tlsInfo = await inspectTlsCertificate(hostname, 443, timeoutMs);
    const daysRemaining = computeDaysRemaining(tlsInfo.validTo);

    return {
      isoDate: tlsInfo.validTo.toISOString(),
      formattedDateTime: formatDateTimeUtc(tlsInfo.validTo),
      daysRemaining,
      status: classifyExpiryStatus(daysRemaining),
      source: 'TLS Handshake',
      subjectCN: tlsInfo.subjectCN,
      issuer: tlsInfo.issuer,
      validFromIso: tlsInfo.validFrom ? tlsInfo.validFrom.toISOString() : null,
      protocol: tlsInfo.protocol,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      isoDate: null,
      formattedDateTime: `Error: ${message}`,
      daysRemaining: null,
      status: 'error',
      source: 'SSL Check Failed',
      error: message,
    };
  }
}
