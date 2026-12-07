export type KpsScalarColumnType = 'string' | 'boolean' | 'integer' | 'number';
export type KpsColumnType = KpsScalarColumnType | 'list';
export type KpsScalar = string | number | boolean | null;
export type KpsValue = KpsScalar | KpsScalar[];

export interface KpsStage {
  id: string;
  stageDir: string;
}

export interface KpsStageDiscovery {
  kpsRoot: string;
  stages: KpsStage[];
  tableNames: string[];
  skippedDirs: string[];
}

export interface KpsCell {
  editable: boolean;
  value?: KpsValue;
  nested?: unknown;
  warning?: string;
}

export interface KpsRow {
  cells: Record<string, KpsCell>;
  /** Non-scalar / unknown keys preserved for write-back. */
  extra: Record<string, unknown>;
  /** Original JSON key order; new keys are appended on write. */
  keyOrder: string[];
}

export type KpsStageTableStatus = 'present' | 'missing' | 'error';

export interface KpsStageTable {
  stageId: string;
  filePath: string;
  status: KpsStageTableStatus;
  parseError?: string;
  rows: KpsRow[];
  dirty: boolean;
}

export interface KpsSchemaFiles {
  storeGroupPath: string;
  typeGroupPath: string;
  /** Store Group `fields.key`, when set: the table's primary key property. */
  primaryKey?: string;
}

export interface KpsTableModel {
  tableName: string;
  columns: string[];
  /**
   * Column whose value identifies a row across stages: the table's primary key
   * from the Store Group (`fields.key`). Undefined when the Store Group defines
   * no key or the key is not a column; rows then cannot be matched across stages.
   */
  keyColumn?: string;
  schemaColumns: string[];
  columnTypes: Record<string, KpsColumnType>;
  listElementTypes: Record<string, KpsScalarColumnType>;
  storeGroupPath?: string;
  typeGroupPath?: string;
  stages: Record<string, KpsStageTable>;
}

export interface KpsSession {
  kpsRoot: string;
  stageIds: string[];
  tableNames: string[];
  tables: Record<string, KpsTableModel>;
  warnings: string[];
  editWarning?: string;
}
