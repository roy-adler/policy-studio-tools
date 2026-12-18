import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  filterCertificateGroups,
  renderCertificateBrowserHtml,
} from '../../src/features/certificateBrowser/certificatePanelHtml';
import {
  certificateStatus,
  decodeCertificate,
  toCertificatePem,
} from '../../src/features/certificateBrowser/decodeCertificate';
import {
  discoverCertificates,
  listCertificateStores,
} from '../../src/features/certificateBrowser/discoverCertificates';
import { readYamlFieldName } from '../../src/features/certificateBrowser/findCertificateUsages';
import { loadCertificateSession } from '../../src/features/certificateBrowser/loadCertificateSession';
import { CERTIFICATE_BROWSER_TOOL } from '../../src/features/certificateBrowser/toolDescriptor';
import type { CertificateInfo } from '../../src/features/certificateBrowser/types';
import type { PolicyStudioProject } from '../../src/features/projectRegistry/types';

const fixtures = path.join(__dirname, '..', 'fixtures', 'certificate-browser');

function project(id: string, relative: string, type: 'yaml' | 'xml' = 'yaml'): PolicyStudioProject {
  const rootPath = path.join(fixtures, relative);
  return {
    id,
    rootPath,
    workspaceFolder: fixtures,
    relativePath: relative,
    displayName: id,
    projectType: type,
  };
}

const ORDERS = project('ORDERS', 'ORDERS/ORDERS_yaml');
const BILLING = project('BILLING', 'BILLING/BILLING_yaml');
const LEGACY = project('LEGACY', 'legacy-xml', 'xml');
// Far enough ahead that the 1-day "Old Root CA" fixture is expired; the others run 100 years.
const NOW = new Date('2030-01-01T00:00:00Z');

describe('certificate decoding', () => {
  const pemPath = path.join(
    fixtures,
    'ORDERS/ORDERS_yaml/Environment Configuration/Certificate Store/Shared Partner-cert.pem',
  );

  it('reads subject, SAN, fingerprint and key size from a PEM', () => {
    const { info, error } = decodeCertificate(fs.readFileSync(pemPath, 'utf8'));
    expect(error).toBeUndefined();
    expect(info?.commonName).toBe('partner.example.com');
    expect(info?.subjectAltName).toContain('api.partner.example.com');
    expect(info?.publicKey).toBe('RSA 2048 bit');
    expect(info?.fingerprint256).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    expect(info?.selfSigned).toBe(true);
  });

  it('accepts bare base64 without BEGIN/END lines (converted certificates)', () => {
    const body = fs.readFileSync(pemPath, 'utf8').replace(/-----[A-Z ]+-----/g, '');
    expect(toCertificatePem(body)).toContain('BEGIN CERTIFICATE');
    expect(decodeCertificate(body).info?.commonName).toBe('partner.example.com');
  });

  it('reports garbage as unreadable', () => {
    expect(decodeCertificate('not a cert!').error).toBeTruthy();
  });

  it('computes expired / expiring / valid / not yet valid', () => {
    const info = { validFrom: '2026-01-01T00:00:00Z', validTo: '2026-12-31T00:00:00Z' } as CertificateInfo;
    expect(certificateStatus(info, new Date('2027-01-05T00:00:00Z')).status).toBe('expired');
    expect(certificateStatus(info, new Date('2026-12-20T00:00:00Z'))).toEqual({ status: 'expiring', daysLeft: 11 });
    expect(certificateStatus(info, new Date('2026-06-01T00:00:00Z')).status).toBe('valid');
    expect(certificateStatus(info, new Date('2025-06-01T00:00:00Z')).status).toBe('notYetValid');
    expect(certificateStatus(undefined, NOW).status).toBe('unreadable');
  });
});

describe('certificate discovery', () => {
  it('finds the project store and every ENV stage store', () => {
    const stores = listCertificateStores(ORDERS).map((store) => store.location);
    expect(stores).toEqual([
      { kind: 'project' },
      { kind: 'env', stage: 'DEVL' },
      { kind: 'env', stage: 'TEST' },
    ]);
  });

  it('reads YAML certificate entities, skipping _parent.yaml', () => {
    const { copies, warnings } = discoverCertificates(ORDERS);
    expect(warnings).toEqual([]);
    expect(copies.map((copy) => `${copy.location.stage ?? 'store'}:${copy.name}`).sort()).toEqual([
      'DEVL:Backend TLS',
      'TEST:Backend TLS',
      'store:Converted Legacy',
      'store:Old Root CA',
      'store:Orders Signing',
      'store:Shared Partner',
    ]);
    const converted = copies.find((copy) => copy.name === 'Converted Legacy');
    expect(converted?.info?.commonName).toBe('Converted Legacy');
    const signing = copies.find((copy) => copy.name === 'Orders Signing');
    expect(signing?.privateKey).toBe('matches');
    expect(signing?.keyFilePath).toMatch(/Orders Signing-key\.pem$/);
  });

  it('flags a key that does not belong to the certificate and a missing PEM file', () => {
    const { copies } = discoverCertificates(BILLING);
    expect(copies.find((copy) => copy.name === 'Billing Signing')?.privateKey).toBe('mismatch');
    const missing = copies.find((copy) => copy.name === 'Missing Pem');
    expect(missing?.info).toBeUndefined();
    expect(missing?.error).toContain('Missing Pem-cert.pem');
  });

  it('reads legacy XML Certificate entities', () => {
    const { copies } = discoverCertificates(LEGACY);
    expect(copies).toHaveLength(1);
    expect(copies[0].name).toBe('Shared Partner');
    expect(copies[0].info?.commonName).toBe('partner.example.com');
  });
});

describe('certificate session across projects', () => {
  const session = loadCertificateSession([ORDERS, BILLING, LEGACY], { now: NOW });

  it('groups the same certificate from several projects into one entry', () => {
    const partner = session.groups.find((group) => group.names.includes('Shared Partner'));
    expect(partner?.copies.map((copy) => copy.projectId)).toEqual(['BILLING', 'LEGACY', 'ORDERS']);
    expect(partner?.status).toBe('valid');
  });

  it('keeps different certificates with the same name apart and flags the name', () => {
    const backend = session.groups.filter((group) => group.names.includes('Backend TLS'));
    expect(backend).toHaveLength(2);
    expect(backend.every((group) => group.sharedNames.includes('Backend TLS'))).toBe(true);
  });

  it('sorts expired and unreadable certificates first', () => {
    expect(session.groups[0].names).toEqual(['Old Root CA']);
    expect(session.groups[0].status).toBe('expired');
    expect(session.groups[1].status).toBe('unreadable');
  });

  it('finds policy, ENV and XML references', () => {
    const partnerCopies = session.groups.find((group) => group.names.includes('Shared Partner'))!.copies;
    const labels = session.usages
      .filter((usage) => partnerCopies.some((copy) => copy.id === usage.copyId))
      .map((usage) => `${usage.projectId}:${usage.label}:${usage.fieldName}`)
      .sort();
    expect(labels).toEqual([
      'BILLING:Pay:sslTrustedCerts',
      'LEGACY:PrimaryStore:sslTrustedCerts',
      'ORDERS:Sign Order:sslTrustedCerts',
    ]);

    const devl = session.groups
      .flatMap((group) => group.copies)
      .find((copy) => copy.location.stage === 'DEVL')!;
    const devlUsages = session.usages.filter((usage) => usage.copyId === devl.id);
    expect(devlUsages.map((usage) => `${usage.label}:${usage.fieldName}`)).toEqual([
      'ENV/DEVL/values.yaml:tlsCert',
    ]);
  });

  it('filters by state and search text', () => {
    expect(filterCertificateGroups(session.groups, '', 'expired').map((group) => group.names[0])).toEqual([
      'Old Root CA',
    ]);
    expect(filterCertificateGroups(session.groups, 'billing', 'all').length).toBeGreaterThan(0);
    const attention = filterCertificateGroups(session.groups, '', 'problems').map((group) => group.names[0]);
    expect(attention).toContain('Billing Signing');
    expect(attention).toContain('Backend TLS');
    expect(attention).not.toContain('Shared Partner');
  });

  it('renders list and matrix views', () => {
    const base = { nonce: 'n', cspSource: 'csp', query: '', statusFilter: 'all' as const };
    const list = renderCertificateBrowserHtml(session, { ...base, view: 'list' });
    expect(list).toContain('Old Root CA');
    expect(list).toContain('Found in');
    const matrix = renderCertificateBrowserHtml(session, { ...base, view: 'matrix' });
    expect(matrix).toContain('class="matrix"');
    expect(matrix).toContain('BILLING');
    expect(matrix).toContain('DEVL');
  });
});

describe('certificate helpers', () => {
  it('reads the YAML field for inline values and list items', () => {
    const yaml = 'a:\n  signingCert: /x\n  trusted:\n  - /y\n  - /z\n';
    expect(readYamlFieldName(yaml, 2)).toBe('signingCert');
    expect(readYamlFieldName(yaml, 5)).toBe('trusted');
  });

  it('registers the Certificates tool', () => {
    expect(CERTIFICATE_BROWSER_TOOL.command).toBe('policyStudioTools.openCertificateBrowser');
    expect(CERTIFICATE_BROWSER_TOOL.group).toBe('analyze');
  });
});

describe('certificate file buttons', () => {
  it('offers Open PEM file, key file and Reveal for the selected certificate', () => {
    const session = loadCertificateSession([ORDERS], { now: NOW });
    const signing = session.groups.find((group) => group.names.includes('Orders Signing'))!;
    const html = renderCertificateBrowserHtml(session, {
      nonce: 'n', cspSource: 'csp', query: '', statusFilter: 'all', view: 'list', selectedId: signing.id,
    });
    expect(html).toContain('data-which="cert">Open PEM file</button>');
    expect(html).toContain('data-which="key">Open key file</button>');
    expect(html).toContain('data-which="reveal">Reveal in Explorer</button>');
  });
});
