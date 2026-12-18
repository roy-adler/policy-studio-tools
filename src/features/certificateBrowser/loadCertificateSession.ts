import type { PolicyStudioProject } from '../projectRegistry/types';
import { certificateStatus } from './decodeCertificate';
import { discoverCertificates } from './discoverCertificates';
import { findCertificateUsages } from './findCertificateUsages';
import type {
  CertificateCopy,
  CertificateGroup,
  CertificateInventoryScope,
  CertificateSession,
  CertificateStatus,
} from './types';

const STATUS_ORDER: CertificateStatus[] = ['expired', 'expiring', 'unreadable', 'notYetValid', 'valid'];

export function sessionProjectLabel(
  projects: PolicyStudioProject[],
  scope: CertificateInventoryScope,
): string {
  if (projects.length === 0) {
    return '';
  }
  const count = projects.length === 1 ? projects[0].displayName : `${projects.length} projects`;
  return scope === 'allProjects' ? `All projects (${count})` : count;
}

export function loadCertificateSession(
  projects: PolicyStudioProject[],
  options?: { inventoryScope?: CertificateInventoryScope; now?: Date },
): CertificateSession {
  const inventoryScope = options?.inventoryScope ?? 'allProjects';
  const now = options?.now ?? new Date();
  const copies: CertificateCopy[] = [];
  const warnings: string[] = [];
  const usages = [];

  for (const project of projects) {
    const discovered = discoverCertificates(project);
    copies.push(...discovered.copies);
    warnings.push(...discovered.warnings);
    usages.push(...findCertificateUsages(project, discovered.copies));
  }

  const groups = groupCertificates(copies, now);
  const projectIds = new Set(copies.map((copy) => copy.projectId));

  return {
    groups,
    usages,
    warnings,
    projects: projects
      .filter((project) => projectIds.has(project.id))
      .map((project) => ({ id: project.id, displayName: project.displayName }))
      .sort((left, right) => left.displayName.localeCompare(right.displayName)),
    projectLabel: sessionProjectLabel(projects, inventoryScope),
    inventoryScope,
    loadedProjectCount: projects.length,
    now: now.toISOString(),
  };
}

/** One group per distinct certificate (SHA-256); unreadable copies stay on their own. */
export function groupCertificates(copies: CertificateCopy[], now: Date): CertificateGroup[] {
  const byId = new Map<string, CertificateCopy[]>();
  for (const copy of copies) {
    const id = copy.info ? `sha256:${copy.info.fingerprint256}` : `copy:${copy.id}`;
    const list = byId.get(id) ?? [];
    list.push(copy);
    byId.set(id, list);
  }

  const groups: CertificateGroup[] = [...byId.entries()].map(([id, groupCopies]) => {
    groupCopies.sort(compareCopies);
    const info = groupCopies[0].info;
    const { status, daysLeft } = certificateStatus(info, now);
    return {
      id,
      names: unique(groupCopies.map((copy) => copy.name)),
      info,
      status,
      daysLeft,
      copies: groupCopies,
      sharedNames: [],
    };
  });

  const groupsByName = new Map<string, CertificateGroup[]>();
  for (const group of groups) {
    for (const name of group.names) {
      const key = name.toLowerCase();
      groupsByName.set(key, [...(groupsByName.get(key) ?? []), group]);
    }
  }
  for (const group of groups) {
    group.sharedNames = group.names.filter(
      (name) => (groupsByName.get(name.toLowerCase())?.length ?? 0) > 1,
    );
  }

  return groups.sort(
    (left, right) =>
      STATUS_ORDER.indexOf(left.status) - STATUS_ORDER.indexOf(right.status) ||
      (left.status === 'valid' || left.status === 'expiring'
        ? (left.daysLeft ?? 0) - (right.daysLeft ?? 0)
        : 0) ||
      left.names[0].localeCompare(right.names[0]),
  );
}

function compareCopies(left: CertificateCopy, right: CertificateCopy): number {
  return (
    left.projectDisplayName.localeCompare(right.projectDisplayName) ||
    (left.location.kind === right.location.kind ? 0 : left.location.kind === 'project' ? -1 : 1) ||
    (left.location.stage ?? '').localeCompare(right.location.stage ?? '') ||
    left.name.localeCompare(right.name)
  );
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

export function locationLabel(copy: CertificateCopy): string {
  return copy.location.kind === 'env' ? `ENV ${copy.location.stage}` : 'Project store';
}

export function searchCertificateGroups(groups: CertificateGroup[], query: string): CertificateGroup[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return groups;
  }
  return groups.filter((group) => {
    const haystacks = [
      ...group.names,
      group.status,
      group.info?.subject ?? '',
      group.info?.issuer ?? '',
      group.info?.serialNumber ?? '',
      group.info?.fingerprint256 ?? '',
      group.info?.fingerprint256.replace(/:/g, '') ?? '',
      group.info?.subjectAltName ?? '',
      ...group.copies.map((copy) => copy.projectDisplayName),
      ...group.copies.map((copy) => locationLabel(copy)),
    ];
    return haystacks.some((part) => part.toLowerCase().includes(needle));
  });
}
