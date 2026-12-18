import * as crypto from 'crypto';
import type { CertificateInfo, CertificateStatus, PrivateKeyState } from './types';

export const EXPIRING_SOON_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Turn certificate content into PEM. Accepts a PEM with BEGIN/END lines, or the
 * bare base64 DER that Axway writes for converted XML certificates (no header).
 */
export function toCertificatePem(content: string): string | undefined {
  const pemMatch = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/.exec(content);
  if (pemMatch) {
    return pemMatch[0];
  }
  const base64 = content.replace(/\s+/g, '');
  if (!base64 || !/^[A-Za-z0-9+/=]+$/.test(base64)) {
    return undefined;
  }
  const lines = base64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----`;
}

function formatFingerprint(value: string): string {
  return value.toUpperCase();
}

function describePublicKey(certificate: crypto.X509Certificate): string {
  const key = certificate.publicKey;
  const type = (key.asymmetricKeyType ?? 'unknown').toUpperCase();
  const details = key.asymmetricKeyDetails;
  if (details?.modulusLength) {
    return `${type} ${details.modulusLength} bit`;
  }
  if (details?.namedCurve) {
    return `${type} ${details.namedCurve}`;
  }
  return type;
}

function readCommonName(distinguishedName: string): string | undefined {
  const match = /(?:^|\n)CN=([^\n]*)/.exec(distinguishedName);
  return match?.[1]?.trim() || undefined;
}

export function decodeCertificate(content: string): { info?: CertificateInfo; error?: string } {
  const pem = toCertificatePem(content);
  if (!pem) {
    return { error: 'No certificate data found' };
  }
  let certificate: crypto.X509Certificate;
  try {
    certificate = new crypto.X509Certificate(pem);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { error: `Not a readable X.509 certificate (${message})` };
  }

  const selfSigned =
    certificate.subject === certificate.issuer && safeVerify(certificate, certificate.publicKey);

  return {
    info: {
      subject: certificate.subject,
      issuer: certificate.issuer,
      commonName: readCommonName(certificate.subject),
      serialNumber: certificate.serialNumber,
      validFrom: new Date(certificate.validFrom).toISOString(),
      validTo: new Date(certificate.validTo).toISOString(),
      fingerprint256: formatFingerprint(certificate.fingerprint256),
      fingerprint1: formatFingerprint(certificate.fingerprint),
      publicKey: describePublicKey(certificate),
      subjectAltName: certificate.subjectAltName || undefined,
      keyUsage: certificate.keyUsage ?? [],
      isCA: certificate.ca,
      selfSigned,
      pem,
    },
  };
}

function safeVerify(certificate: crypto.X509Certificate, key: crypto.KeyObject): boolean {
  try {
    return certificate.verify(key);
  } catch {
    return false;
  }
}

/** Check whether a private key PEM belongs to the certificate. */
export function checkPrivateKey(certificatePem: string | undefined, keyContent: string): PrivateKeyState {
  if (!certificatePem) {
    return 'unreadable';
  }
  try {
    const key = crypto.createPrivateKey(keyContent);
    const certificate = new crypto.X509Certificate(certificatePem);
    return certificate.checkPrivateKey(key) ? 'matches' : 'mismatch';
  } catch {
    return 'unreadable';
  }
}

export function certificateStatus(
  info: CertificateInfo | undefined,
  now: Date,
): { status: CertificateStatus; daysLeft?: number } {
  if (!info) {
    return { status: 'unreadable' };
  }
  const validFrom = Date.parse(info.validFrom);
  const validTo = Date.parse(info.validTo);
  const daysLeft = Math.floor((validTo - now.getTime()) / DAY_MS);
  if (now.getTime() > validTo) {
    return { status: 'expired', daysLeft };
  }
  if (now.getTime() < validFrom) {
    return { status: 'notYetValid', daysLeft };
  }
  if (daysLeft <= EXPIRING_SOON_DAYS) {
    return { status: 'expiring', daysLeft };
  }
  return { status: 'valid', daysLeft };
}

export const STATUS_LABELS: Record<CertificateStatus, string> = {
  expired: 'Expired',
  expiring: 'Expiring soon',
  notYetValid: 'Not yet valid',
  valid: 'Valid',
  unreadable: 'Unreadable',
};
