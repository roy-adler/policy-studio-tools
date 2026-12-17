import * as path from 'path';
import type { CircuitIndex } from '../circuitSearch/types';
import {
  diagnoseProjects,
  isPolicyFlowIgnored,
  policyKey,
  summarizeProblems,
  type PolicyProblem,
  type PolicyProblemSummary,
} from './policyProblems';

/** One policy (circuit) leaf in the policy tree. */
export interface PolicyTreeLeaf {
  kind: 'policy';
  label: string;
  projectId: string;
  circuitName: string;
  absolutePath: string;
  /** Project-relative file path, shown as a tooltip. */
  filePath: string;
  /** Set when the policy has problems (faulty paths, loops, circular calls…). */
  problems?: PolicyProblemSummary;
}

/** A folder (Policy Studio container), or a project when several are in scope. */
export interface PolicyTreeFolder {
  kind: 'folder' | 'project';
  label: string;
  /** Stable id so the webview can remember which folders are expanded. */
  id: string;
  children: PolicyTreeNode[];
  /** Policies below this folder that have errors / only warnings. */
  faulty?: { errors: number; warnings: number };
}

export type PolicyTreeNode = PolicyTreeFolder | PolicyTreeLeaf;

/**
 * Builds the folder → policy tree Policy Studio shows in its Policies view,
 * from the circuits the project actually contains.
 *
 * Folders come from the directories a circuit file lives in, relative to the
 * project root (YAML entity store: one directory per container, e.g.
 * `Policies/Auth/Check Token.yaml` → Policies › Auth › Check Token). XML
 * projects keep all circuits in one store file, so their circuits are listed
 * under that file. Folders are sorted before policies, both alphabetically.
 */
export function buildPolicyTree(
  indexes: CircuitIndex[],
  problems: Map<string, PolicyProblem[]> = diagnoseProjects(indexes),
): PolicyTreeNode[] {
  const perProject = indexes.map((index) => {
    const root: PolicyTreeFolder = {
      kind: 'project',
      label: index.project.displayName,
      id: index.projectId,
      children: [],
    };

    for (const file of index.files) {
      const relative = file.relativePath.split(path.sep).join('/');
      if (isPolicyFlowIgnored(relative)) {
        continue;
      }
      const isXmlStore = /\.xml$/i.test(relative);
      const segments = isXmlStore ? [relative] : relative.split('/').slice(0, -1);

      if (file.circuits.length === 0) {
        // A YAML file that could not be read at all is listed under its file
        // name, so the broken policy can still be found and opened.
        if (file.parseError && !isXmlStore && /FilterCircuit/.test(file.content)) {
          const label = path.posix.basename(relative).replace(/\.ya?ml$/i, '');
          ensureFolder(root, segments, index.projectId).children.push({
            kind: 'policy',
            label,
            projectId: index.projectId,
            circuitName: label,
            absolutePath: file.absolutePath,
            filePath: relative,
            problems: {
              errors: 1,
              warnings: 0,
              messages: [`The file cannot be parsed: ${file.parseError}`],
            },
          });
        }
        continue;
      }
      const folder = ensureFolder(root, segments, index.projectId);

      for (const circuit of file.circuits) {
        folder.children.push({
          kind: 'policy',
          label: circuit.name,
          projectId: index.projectId,
          circuitName: circuit.name,
          absolutePath: file.absolutePath,
          filePath: relative,
          problems: summarizeProblems(problems.get(policyKey(file.absolutePath, circuit.name)) ?? []),
        });
      }
    }

    sortTree(root);
    countFaulty(root);
    return root;
  });

  if (perProject.length === 1) {
    return perProject[0].children;
  }
  return perProject.filter((project) => project.children.length > 0);
}

function ensureFolder(root: PolicyTreeFolder, segments: string[], projectId: string): PolicyTreeFolder {
  let current = root;
  const idParts = [projectId];
  for (const segment of segments) {
    idParts.push(segment);
    let next = current.children.find(
      (child): child is PolicyTreeFolder => child.kind === 'folder' && child.label === segment,
    );
    if (!next) {
      next = { kind: 'folder', label: segment, id: idParts.join('/'), children: [] };
      current.children.push(next);
    }
    current = next;
  }
  return current;
}

function sortTree(folder: PolicyTreeFolder): void {
  folder.children.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'policy' ? 1 : -1;
    }
    return a.label.localeCompare(b.label, undefined, { sensitivity: 'base' });
  });
  for (const child of folder.children) {
    if (child.kind !== 'policy') {
      sortTree(child);
    }
  }
}

function countFaulty(folder: PolicyTreeFolder): { errors: number; warnings: number } {
  const total = { errors: 0, warnings: 0 };
  for (const child of folder.children) {
    if (child.kind === 'policy') {
      if (child.problems?.errors) {
        total.errors += 1;
      } else if (child.problems?.warnings) {
        total.warnings += 1;
      }
    } else {
      const inner = countFaulty(child);
      total.errors += inner.errors;
      total.warnings += inner.warnings;
    }
  }
  if (total.errors > 0 || total.warnings > 0) {
    folder.faulty = total;
  }
  return total;
}
