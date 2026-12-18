export type CertificateInventoryScope = 'inScope' | 'allProjects';

export type CertificateStatus = 'expired' | 'expiring' | 'notYetValid' | 'valid' | 'unreadable';

/** Private key state of one certificate entity. */
export type PrivateKeyState =
  | 'none'
  /** Key file present and it belongs to the certificate. */
  | 'matches'
  /** Key file present but it belongs to a different certificate. */
  | 'mismatch'
  /** Key present but could not be read (encrypted, missing file, unsupported). */
  | 'unreadable';

/** Where a certificate entity lives. */
export interface CertificateLocation {
  kind: 'project' | 'env';
  /** ENV stage id (e.g. DEVL) when kind is `env`. */
  stage?: string;
}

/** Decoded X.509 data. Dates are ISO strings so the model stays serializable. */
export interface CertificateInfo {
  subject: string;
  issuer: string;
  commonName?: string;
  serialNumber: string;
  validFrom: string;
  validTo: string;
  fingerprint256: string;
  fingerprint1: string;
  publicKey: string;
  subjectAltName?: string;
  keyUsage: string[];
  isCA: boolean;
  selfSigned: boolean;
  pem: string;
}

/** One certificate entity in one store (a project's or an ENV stage's). */
export interface CertificateCopy {
  /** Stable id: file path, plus offset for XML entities. */
  id: string;
  name: string;
  /** Entity path below the Certificate Store, e.g. `Partner` or `Sub/Partner`. */
  storePath: string;
  projectId: string;
  projectDisplayName: string;
  location: CertificateLocation;
  filePath: string;
  startOffset: number;
  certFilePath?: string;
  keyFilePath?: string;
  privateKey: PrivateKeyState;
  info?: CertificateInfo;
  error?: string;
}

export interface CertificateUsage {
  copyId: string;
  projectId: string;
  projectDisplayName: string;
  filePath: string;
  /** Policy path for files under Policies/, the stage for ENV files, else the file path. */
  label: string;
  fieldName?: string;
  line: number;
  startOffset: number;
}

/** All copies of one certificate (same SHA-256 fingerprint) across projects and stages. */
export interface CertificateGroup {
  id: string;
  names: string[];
  info?: CertificateInfo;
  status: CertificateStatus;
  daysLeft?: number;
  copies: CertificateCopy[];
  /** Names of this group that other groups also use for a different certificate. */
  sharedNames: string[];
}

export interface CertificateSession {
  groups: CertificateGroup[];
  usages: CertificateUsage[];
  warnings: string[];
  /** Projects with at least one certificate, in display order (matrix columns). */
  projects: Array<{ id: string; displayName: string }>;
  projectLabel: string;
  inventoryScope: CertificateInventoryScope;
  loadedProjectCount: number;
  now: string;
}
