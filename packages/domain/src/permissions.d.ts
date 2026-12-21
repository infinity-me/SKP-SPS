export interface RoleDefinition {
  readonly code: string;
  readonly name: string;
  readonly description: string;
}

export interface PermissionDefinition {
  readonly code: string;
  readonly description: string;
}

export interface SeparationRule {
  readonly maker: string;
  readonly checker: string;
  readonly rule: string;
}

export const ROLE_CATALOG: readonly RoleDefinition[];
export const PERMISSION_CATALOG: readonly PermissionDefinition[];
export const ROLE_PERMISSIONS: Readonly<Record<string, readonly string[]>>;
export const MFA_REQUIRED_PERMISSIONS: ReadonlySet<string>;
export const SEPARATION_OF_DUTIES_PAIRS: readonly SeparationRule[];
