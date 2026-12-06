/** Shapes shared with the backend's /api/connect routes (backend/connectors). */
export type ProviderId = 'google' | 'microsoft' | 'dropbox';

export interface CloudAccount {
  id: string;
  provider: ProviderId;
  name: string;
  email: string;
  scopes: string[];
  scope_mode: 'minimal' | 'full';
  /** Where the sign-in is kept. 'memory' means it is lost when the backend restarts. */
  storage: 'keychain' | 'encrypted-file' | 'memory';
  needs_reconnect: boolean;
  connected_at: number;
  sharepoint?: boolean;
}

export interface ProviderInfo {
  provider: ProviderId;
  name: string;
  configured: boolean;
  /** Environment variables that are not set, when not configured. */
  missing: string[];
  source: 'local' | 'env' | null;
  client_id: string | null;
  has_secret: boolean;
  secret: 'required' | 'optional' | 'none';
  scope_mode: 'minimal' | 'full';
  scopes: string[];
  sharepoint: boolean;
  tenant: string;
  /** Google only: whether the file picker has its API key and app ID. */
  picker: boolean | null;
  redirect_uri: string;
  setup: string[];
  revoke_note: string;
  env: { client_id: string; client_secret: string | null };
  accounts: CloudAccount[];
}

export interface ProviderConfigInput {
  client_id: string;
  client_secret?: string;
  api_key?: string;
  app_id?: string;
  tenant?: string;
  scopes?: 'minimal' | 'full';
  sharepoint?: boolean;
}

export interface CloudFile {
  id: string;
  name: string;
  kind: 'file' | 'folder';
  mime: string | null;
  size: number | null;
  modified: string | null;
  /** Changes whenever the content changes. */
  revision: string | null;
  web_url: string | null;
  parent_id: string | null;
  path: string | null;
  native: 'gsheet' | 'gdoc' | 'gslides' | null;
  can_edit: boolean;
  export_formats: string[];
}
export interface FilePage { items: CloudFile[]; next: string | null }

/** Where a cloud document lives. Carried on a `FileRef` so Save writes back to it. */
export interface CloudLocation {
  provider: ProviderId;
  account: string;
  id: string;
  name: string;
  /** The revision the open content came from. Save sends it as a precondition. */
  revision: string | null;
  webUrl?: string | null;
  parentId?: string | null;
  native?: CloudFile['native'];
}

export type SyncState =
  | 'new' | 'in_sync' | 'local_changes' | 'remote_changes' | 'conflict'
  | 'reconnect' | 'remote_missing' | 'local_missing' | 'error';

export interface SyncLink {
  id: string;
  account_id: string;
  provider: ProviderId;
  local: { kind: 'file'; path: string; name: string } | { kind: 'app'; name: string; doc?: string | null };
  remote_id: string;
  remote_name: string;
  remote_url: string | null;
  /** 'gsheet' links read and write a Google Sheet cell by cell; 'file' links move whole files. */
  mode: 'file' | 'gsheet';
  format: 'xlsx' | 'csv' | 'tsv' | 'binary';
  sheet: string | null;
  state: SyncState;
  last_synced: string | null;
  last_checked: string | null;
  last_error: string | null;
  paused: boolean;
  auto: { interval: number; on_save: boolean };
  created: number;
  history: { at: string; action: string; detail: string }[];
}

export interface CellSide { v?: string | number | boolean; f?: string; z?: string; text: string }
export interface CellConflict {
  /** "Sheet!A1", "Sheet!A1#format" or "Sheet!" for a whole sheet. Key for `choices`. */
  id: string;
  kind: 'content' | 'format' | 'sheet';
  sheet: string;
  cell: string | null;
  base: CellSide | null;
  local: CellSide | null;
  remote: CellSide | null;
  choice: 'local' | 'remote' | null;
}
export interface ConflictInfo {
  remote_revision: string | null;
  remote_modified: string | null;
  remote_name: string;
  local_modified: string | null;
  /** True for spreadsheets: a cell-level merge is available. */
  can_merge: boolean;
  /** The cloud file changed again after the conflict was first shown. */
  stale: boolean;
  merge?: { auto_local: number; auto_remote: number; total: number; conflicts: CellConflict[]; warnings: string[] };
}

export type SyncOutcome =
  | SyncState | 'linked' | 'pushed' | 'pulled' | 'merged' | 'kept_local' | 'kept_remote' | 'saved_copy' | 'retry';

export interface SyncResult {
  state: SyncOutcome;
  message: string;
  link: SyncLink;
  conflict?: ConflictInfo;
  local_changed?: boolean | null;
  remote_changed?: boolean;
  remote?: CloudFile;
  /** For documents held by the app: the new content to load, and the token to confirm it with. */
  content_b64?: string;
  pending?: string;
  copy_b64?: string;
  copy_name?: string;
  copy_path?: string;
  backup?: string | null;
  warnings?: string[];
}

export type Resolution = 'keep_local' | 'keep_remote' | 'save_copy' | 'merge';

export interface LinkSpec {
  account: string;
  local: { kind: 'file'; path: string } | { kind: 'app'; name: string; doc?: string };
  /** pull: start from the cloud file. push: start from the local document. adopt: the app already holds the cloud content at `revision`. */
  initial: 'pull' | 'push' | 'adopt';
  remote_id?: string;
  parent?: string | null;
  name?: string;
  as_gsheet?: boolean;
  sheet?: string;
  revision?: string;
  overwrite_local?: boolean;
  format?: SyncLink['format'];
}

export const PROVIDER_LABEL: Record<ProviderId, string> = { google: 'Google Drive', microsoft: 'OneDrive', dropbox: 'Dropbox' };
export const PROVIDER_ICON: Record<ProviderId, string> = { google: 'HardDrive', microsoft: 'Cloud', dropbox: 'Box' };

export const STATE_LABEL: Record<SyncState, string> = {
  new: 'Not synced yet', in_sync: 'In sync', local_changes: 'Local changes', remote_changes: 'Cloud changes',
  conflict: 'Conflict', reconnect: 'Reconnect account', remote_missing: 'Cloud file missing', local_missing: 'Local file missing', error: 'Sync error',
};
