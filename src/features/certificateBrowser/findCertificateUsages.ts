import * as fs from 'fs';
import * as path from 'path';
import { listFiles } from '../cacheBrowser/discoverCaches';
import { resolveSiblingEnvRoot } from '../envValuesEditor/discoverEnvStages';
import type { PolicyStudioProject } from '../projectRegistry/types';
import { CERTIFICATE_STORE_DIR } from './discoverCertificates';
import type { CertificateCopy, CertificateUsage } from './types';

/** `.../Certificate Store/<name>` in a YAML value (quoted or not, in a list or not). */
const YAML_REF = /Certificate Store\/([^'"\n\]},#]+)/g;
/** XML key reference: `<key type='Certificate'><id field='dname' value='NAME'/>` (escaped or not). */
const XML_REF =
  /(?:&lt;|<)key\s+type=(?:'|"|&apos;|&quot;)Certificate(?:'|"|&apos;|&quot;)\s*(?:&gt;|>)\s*(?:&lt;|<)id\s+field=(?:'|"|&apos;|&quot;)dname(?:'|"|&apos;|&quot;)\s+value=(?:'|"|&apos;|&quot;)(.*?)(?:'|"|&apos;|&quot;)/g;

interface Source {
  filePath: string;
  label: string;
  /** ENV stage the file belongs to, if any. */
  stage?: string;
}

export function findCertificateUsages(
  project: PolicyStudioProject,
  copies: CertificateCopy[],
): CertificateUsage[] {
  const projectCopies = copies.filter((copy) => copy.projectId === project.id);
  if (projectCopies.length === 0) {
    return [];
  }
  const usages: CertificateUsage[] = [];

  for (const source of listSources(project)) {
    let content: string;
    try {
      content = fs.readFileSync(source.filePath, 'utf8');
    } catch {
      continue;
    }
    if (!content.includes('Certificate')) {
      continue;
    }
    const isXml = source.filePath.toLowerCase().endsWith('.xml');
    const pattern = new RegExp(isXml ? XML_REF.source : YAML_REF.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(content)) !== null) {
      const refName = decodeXml(match[1]).trim();
      const targets = resolveTargets(projectCopies, refName, source.stage);
      const line = content.slice(0, match.index).split('\n').length;
      const fieldName = isXml ? readXmlFieldName(content, match.index) : readYamlFieldName(content, line);
      for (const target of targets) {
        usages.push({
          copyId: target.id,
          projectId: project.id,
          projectDisplayName: project.displayName,
          filePath: source.filePath,
          label: source.label,
          fieldName,
          line,
          startOffset: match.index,
        });
      }
    }
  }
  return usages;
}

/**
 * A reference from a policy can resolve to the project's own certificate or to
 * a stage copy of the same name (ENV stores replace it per stage), so it counts
 * for all of them. A reference inside an ENV stage counts for that stage's copy,
 * else for the project's copy.
 */
function resolveTargets(
  copies: CertificateCopy[],
  refName: string,
  stage: string | undefined,
): CertificateCopy[] {
  const matching = copies.filter((copy) => sameName(copy, refName));
  if (stage === undefined) {
    return matching;
  }
  const stageCopies = matching.filter((copy) => copy.location.stage === stage);
  return stageCopies.length > 0
    ? stageCopies
    : matching.filter((copy) => copy.location.kind === 'project');
}

function sameName(copy: CertificateCopy, refName: string): boolean {
  const ref = refName.toLowerCase();
  return copy.storePath.toLowerCase() === ref || copy.name.toLowerCase() === ref;
}

function listSources(project: PolicyStudioProject): Source[] {
  const root = path.resolve(project.rootPath);
  const extensions = project.projectType === 'xml' ? ['.xml', '.yaml', '.yml'] : ['.yaml', '.yml'];
  const sources: Source[] = listFiles(root, extensions)
    .filter((filePath) => !isInCertificateStore(filePath))
    .map((filePath) => ({ filePath, label: policyLabel(root, filePath) }));

  const envRoot = resolveSiblingEnvRoot(root);
  for (const filePath of listFiles(envRoot, ['.yaml', '.yml'])) {
    if (isInCertificateStore(filePath)) {
      continue;
    }
    const relative = path.relative(envRoot, filePath).replace(/\\/g, '/');
    sources.push({ filePath, label: `ENV/${relative}`, stage: relative.split('/')[0] });
  }
  return sources;
}

function isInCertificateStore(filePath: string): boolean {
  return filePath.split(/[\\/]/).includes(CERTIFICATE_STORE_DIR);
}

function policyLabel(root: string, filePath: string): string {
  const relative = path.relative(root, filePath).replace(/\\/g, '/');
  return relative.replace(/^Policies\//, '').replace(/\.(ya?ml|xml)$/i, '');
}

/** The YAML key that holds the value on `line` (1-based); walks up for list items. */
export function readYamlFieldName(content: string, line: number): string | undefined {
  const lines = content.split('\n');
  const own = lines[line - 1] ?? '';
  const ownKey = /^\s*(?:-\s+)?([^\s:'"][^:]*?):\s/.exec(own);
  if (ownKey && !/^\s*-\s/.test(own)) {
    return ownKey[1].trim();
  }
  const ownIndent = own.length - own.trimStart().length;
  for (let index = line - 2; index >= 0; index -= 1) {
    const candidate = lines[index];
    const indent = candidate.length - candidate.trimStart().length;
    const key = /^\s*(?:-\s+)?([^\s:'"#][^:]*?):\s*$/.exec(candidate);
    if (key && indent <= ownIndent) {
      return key[1].trim();
    }
    if (candidate.trim() && indent < ownIndent && !/^\s*-\s/.test(candidate)) {
      return undefined;
    }
  }
  return undefined;
}

function readXmlFieldName(content: string, offset: number): string | undefined {
  const before = content.slice(Math.max(0, offset - 4000), offset);
  const matches = [...before.matchAll(/<fval\b[^>]*\bname\s*=\s*["']([^"']+)["']/g)];
  return matches[matches.length - 1]?.[1];
}

function decodeXml(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
