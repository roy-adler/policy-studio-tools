import * as fs from 'fs';
import * as path from 'path';
import { parse as parseYaml } from 'yaml';
import { listFiles } from '../cacheBrowser/discoverCaches';
import { findAllEntityBlocks, readScalarFvals } from '../cacheBrowser/parseCacheXml';
import { resolveSiblingEnvRoot } from '../envValuesEditor/discoverEnvStages';
import type { PolicyStudioProject } from '../projectRegistry/types';
import { checkPrivateKey, decodeCertificate } from './decodeCertificate';
import type { CertificateCopy, CertificateLocation, PrivateKeyState } from './types';

export const CERTIFICATE_STORE_DIR = 'Certificate Store';
const ENVIRONMENT_CONFIGURATION_DIR = 'Environment Configuration';

/** `{{file "name.pem"}}` or `{{file "name.pem" "pem"}}` (Axway YAML entity store). */
const FILE_TEMPLATE = /^\{\{\s*file\s+"([^"]+)"(?:\s+"[^"]*")*\s*\}\}$/;

export interface CertificateStoreDir {
  dir: string;
  location: CertificateLocation;
}

/** The project's own store plus the Certificate Store of each sibling ENV stage. */
export function listCertificateStores(project: PolicyStudioProject): CertificateStoreDir[] {
  const stores: CertificateStoreDir[] = [];
  const projectStore = path.join(project.rootPath, ENVIRONMENT_CONFIGURATION_DIR, CERTIFICATE_STORE_DIR);
  if (isDirectory(projectStore)) {
    stores.push({ dir: projectStore, location: { kind: 'project' } });
  }

  const envRoot = resolveSiblingEnvRoot(project.rootPath);
  if (isDirectory(envRoot)) {
    const stages = fs
      .readdirSync(envRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((left, right) => left.localeCompare(right));
    for (const stage of stages) {
      const stageStore = path.join(envRoot, stage, CERTIFICATE_STORE_DIR);
      if (isDirectory(stageStore)) {
        stores.push({ dir: stageStore, location: { kind: 'env', stage } });
      }
    }
  }
  return stores;
}

export function discoverCertificates(project: PolicyStudioProject): {
  copies: CertificateCopy[];
  warnings: string[];
} {
  const copies: CertificateCopy[] = [];
  const warnings: string[] = [];

  for (const store of listCertificateStores(project)) {
    for (const filePath of listFiles(store.dir, ['.yaml', '.yml'])) {
      if (path.basename(filePath).toLowerCase() === '_parent.yaml') {
        continue;
      }
      const result = readYamlCertificate(filePath, store, project);
      if (result.warning) {
        warnings.push(result.warning);
      }
      if (result.copy) {
        copies.push(result.copy);
      }
    }
  }

  if (project.projectType === 'xml') {
    for (const filePath of listFiles(project.rootPath, ['.xml'])) {
      let content: string;
      try {
        content = fs.readFileSync(filePath, 'utf8');
      } catch {
        continue;
      }
      copies.push(...parseXmlCertificates(content, filePath, project));
    }
  }

  return { copies, warnings };
}

function readYamlCertificate(
  filePath: string,
  store: CertificateStoreDir,
  project: PolicyStudioProject,
): { copy?: CertificateCopy; warning?: string } {
  let content: string;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { warning: `Unreadable certificate file ${filePath}: ${message}` };
  }

  let document: unknown;
  try {
    document = parseYaml(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { warning: `Invalid YAML in ${filePath}: ${message}` };
  }
  if (!isRecord(document)) {
    return {};
  }
  const meta = isRecord(document.meta) ? document.meta : undefined;
  const type = stringValue(document.type) ?? stringValue(meta?.type);
  if (type !== 'Certificate') {
    return {};
  }
  const fields = isRecord(document.fields) ? document.fields : {};
  const storePath = path
    .relative(store.dir, filePath)
    .replace(/\\/g, '/')
    .replace(/\.ya?ml$/i, '');
  const name = stringValue(fields.dname)?.trim() || path.basename(storePath);
  const typeIndex = content.search(/^type:\s*/m);
  const dir = path.dirname(filePath);

  const copy: CertificateCopy = {
    id: filePath,
    name,
    storePath,
    projectId: project.id,
    projectDisplayName: project.displayName,
    location: store.location,
    filePath,
    startOffset: typeIndex >= 0 ? typeIndex : 0,
    privateKey: 'none',
  };

  const certificate = resolveValue(fields.content, dir);
  copy.certFilePath = certificate.filePath;
  if (certificate.error) {
    copy.error = certificate.error;
  } else if (certificate.text === undefined) {
    copy.error = 'No certificate content (fields.content is missing)';
  } else {
    const decoded = decodeCertificate(certificate.text);
    copy.info = decoded.info;
    copy.error = decoded.error;
  }

  if (fields.key !== undefined && fields.key !== null && fields.key !== '') {
    const key = resolveValue(fields.key, dir);
    copy.keyFilePath = key.filePath;
    copy.privateKey = key.text === undefined ? 'unreadable' : readKeyState(copy, key.text);
  }

  return { copy };
}

function readKeyState(copy: CertificateCopy, keyText: string): PrivateKeyState {
  const keyPem = /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(keyText)
    ? keyText
    : wrapBase64(keyText, 'PRIVATE KEY');
  return keyPem ? checkPrivateKey(copy.info?.pem, keyPem) : 'unreadable';
}

function wrapBase64(value: string, label: string): string | undefined {
  const base64 = value.replace(/\s+/g, '');
  if (!base64 || !/^[A-Za-z0-9+/=]+$/.test(base64)) {
    return undefined;
  }
  return `-----BEGIN ${label}-----\n${(base64.match(/.{1,64}/g) ?? []).join('\n')}\n-----END ${label}-----`;
}

/** Resolve an entity field that is either inline data or a `{{file ...}}` reference. */
function resolveValue(
  value: unknown,
  dir: string,
): { text?: string; filePath?: string; error?: string } {
  const raw = stringValue(value)?.trim();
  if (!raw) {
    return {};
  }
  const fileMatch = FILE_TEMPLATE.exec(raw);
  if (!fileMatch) {
    return { text: raw };
  }
  const filePath = path.resolve(dir, fileMatch[1]);
  try {
    return { text: fs.readFileSync(filePath, 'utf8'), filePath };
  } catch {
    return { filePath, error: `File not found: ${fileMatch[1]}` };
  }
}

/** Legacy XML entity store: `<entity type="Certificate">` with base64 `content`. */
export function parseXmlCertificates(
  content: string,
  filePath: string,
  project: PolicyStudioProject,
): CertificateCopy[] {
  const copies: CertificateCopy[] = [];

  function visit(body: string, baseOffset: number): void {
    for (const entity of findAllEntityBlocks(body)) {
      const startOffset = baseOffset + entity.start;
      if (entity.type?.trim() === 'Certificate') {
        const fields = readScalarFvals(entity.body);
        const idMatch = /<id\b[^>]*\bfield\s*=\s*["']dname["'][^>]*\bvalue\s*=\s*"([^"]*)"/i.exec(
          entity.body,
        );
        const name = (idMatch?.[1] ?? fields.dname ?? '').trim() || 'Unnamed certificate';
        const copy: CertificateCopy = {
          id: `${filePath}#${startOffset}`,
          name,
          storePath: name,
          projectId: project.id,
          projectDisplayName: project.displayName,
          location: { kind: 'project' },
          filePath,
          startOffset,
          privateKey: 'none',
        };
        if (fields.content) {
          const decoded = decodeCertificate(fields.content);
          copy.info = decoded.info;
          copy.error = decoded.error;
        } else {
          copy.error = 'No certificate content';
        }
        if (fields.key) {
          copy.privateKey = readKeyState(copy, fields.key);
        }
        copies.push(copy);
      }
      visit(entity.body, startOffset + entity.openTag.length);
    }
  }

  visit(content, 0);
  return copies;
}

function isDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
