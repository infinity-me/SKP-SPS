export type TerminalLabel =
  | 'CREATE'
  | 'LINK'
  | 'UPDATE'
  | 'UNCHANGED'
  | 'DUPLICATE'
  | 'CONFLICT'
  | 'REJECT'
  | 'EXCLUDED';

export interface ParsedCsvRecord {
  rowNumber: number;
  data: Record<string, string>;
}

export type ParseCsvResult =
  | {
      ok: false;
      code: string;
      message: string;
      duplicateHeaders?: string[];
    }
  | {
      ok: true;
      headers: string[];
      excludedHeaders: string[];
      totalRows: number;
      rowShapeErrors: Array<{ rowNumber: number; expectedColumns: number; actualColumns: number }>;
      records: ParsedCsvRecord[];
    };

export const TERMINAL_LABELS: readonly TerminalLabel[];
export const DEFAULT_EXCLUDED_COLUMNS: ReadonlySet<string>;
export const VIDYAONE_COL_ALIASES: Readonly<Record<string, readonly string[]>>;
export const CLASS_ALIAS_MAP: Readonly<Record<string, string>>;
export const STUDENT_STATUS_TRANSITIONS: Readonly<Record<string, readonly string[]>>;

export function normalizeHeaderKey(raw: string): string;
export function isSensitiveExcludedColumn(header: string): boolean;
export function preserveStringIdentifier(raw: unknown): string;
export function admissionComparisonKey(raw: unknown): string;
export function mapClassStrict(raw: unknown): string | null;
export function mapSectionStrict(raw: unknown): string | null;
export function parseDateOnlyStrict(raw: unknown): { ok: true; value: string | null } | { ok: false; value: null; reason: string };
export function normalizeGender(raw: unknown): 'male' | 'female' | 'other' | 'prefer_not_to_say' | null;
export function normalizePhoneCandidate(raw: unknown): { value: string | null; valid: boolean };
export function maskPhone(raw: unknown): string | null;
export function maskEmail(raw: unknown): string | null;
export function escapeSpreadsheetCell(value: unknown): string;
export function serializeCsvRow(cells: unknown[]): string;
export function parseCsvStrict(inputText: string, options?: { maxBytes?: number; maxRows?: number }): ParseCsvResult;
export function resolveAliasedHeader(headers: string[], aliases: readonly string[]): string | null;
export function computeTerminalLabelCounts(outcomes: Array<{ terminalLabel: TerminalLabel }>): {
  total: number;
  counts: Record<TerminalLabel, number>;
  balanced: boolean;
};
export function canTransitionStudentStatus(from: string, to: string): boolean;
export function dateRangesOverlapInclusive(aFrom: string, aTo: string | null | undefined, bFrom: string, bTo: string | null | undefined): boolean;
