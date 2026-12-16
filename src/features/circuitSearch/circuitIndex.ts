import type { PolicyStudioProject } from '../projectRegistry/types';
import { discoverPolicyFiles, readAndParsePolicyFile } from './policyFileDiscovery';
import { offsetToRange } from './textUtils';
import type { CircuitDefinition, CircuitIndex, IndexedPolicyFile } from './types';

const indexCache = new Map<string, CircuitIndex>();

export function invalidateCircuitIndex(projectId?: string): void {
  if (projectId) {
    indexCache.delete(projectId);
    return;
  }
  indexCache.clear();
}

export async function buildCircuitIndex(
  project: PolicyStudioProject,
  options?: { force?: boolean },
): Promise<CircuitIndex> {
  if (!options?.force) {
    const cached = indexCache.get(project.id);
    if (cached) {
      return cached;
    }
  }

  const policyPaths = await discoverPolicyFiles(project);
  const files: IndexedPolicyFile[] = [];
  const invalidFiles: string[] = [];
  const circuitByName = new Map<string, CircuitDefinition[]>();

  for (const absolutePath of policyPaths) {
    const indexed = await readAndParsePolicyFile(project, absolutePath);
    files.push(indexed);

    if (indexed.parseError) {
      invalidFiles.push(indexed.relativePath);
    }

    for (const circuit of indexed.circuits) {
      const definition: CircuitDefinition = {
        circuitName: circuit.name,
        filePath: indexed.relativePath,
        absolutePath: indexed.absolutePath,
        range: offsetToRange(indexed.content, circuit.startOffset, circuit.endOffset),
      };
      const existing = circuitByName.get(circuit.name) ?? [];
      existing.push(definition);
      circuitByName.set(circuit.name, existing);
    }
  }

  const index: CircuitIndex = {
    projectId: project.id,
    project,
    files,
    circuitByName,
    invalidFiles,
    filesScanned: files.length,
    builtAt: new Date(),
  };

  indexCache.set(project.id, index);
  return index;
}

/**
 * Re-parses one file in the cached index of a project (after it changed on
 * disk), so features built on the index see the edit without a full rebuild.
 * Does nothing when the project has no cached index yet.
 */
export async function refreshIndexedFile(
  project: PolicyStudioProject,
  absolutePath: string,
): Promise<void> {
  const index = indexCache.get(project.id);
  if (!index) {
    return;
  }
  let indexed: IndexedPolicyFile | undefined;
  try {
    indexed = await readAndParsePolicyFile(project, absolutePath);
  } catch {
    indexed = undefined;
  }

  const files = index.files.filter((file) => file.absolutePath !== absolutePath);
  if (indexed) {
    files.push(indexed);
  }
  const circuitByName = new Map<string, CircuitDefinition[]>();
  for (const file of files) {
    for (const circuit of file.circuits) {
      const existing = circuitByName.get(circuit.name) ?? [];
      existing.push({
        circuitName: circuit.name,
        filePath: file.relativePath,
        absolutePath: file.absolutePath,
        range: offsetToRange(file.content, circuit.startOffset, circuit.endOffset),
      });
      circuitByName.set(circuit.name, existing);
    }
  }
  indexCache.set(project.id, {
    ...index,
    files,
    circuitByName,
    invalidFiles: files.filter((file) => file.parseError).map((file) => file.relativePath),
    filesScanned: files.length,
    builtAt: new Date(),
  });
}

export async function getCircuitIndex(project: PolicyStudioProject): Promise<CircuitIndex> {
  return buildCircuitIndex(project);
}

export function resolveCircuitDefinitions(
  index: CircuitIndex,
  circuitName: string,
): CircuitDefinition[] {
  const normalized = circuitName.trim().toLowerCase();
  const matches: CircuitDefinition[] = [];

  for (const [name, definitions] of index.circuitByName.entries()) {
    if (name.toLowerCase() === normalized) {
      matches.push(...definitions);
    }
  }

  return matches;
}
