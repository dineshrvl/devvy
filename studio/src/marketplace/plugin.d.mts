/** Types for plugin.mjs (devvy-plugin.json, the plugin package, the registry entry and the marketplace index). */
export const PLUGIN_FILE: string;
export const MANIFEST_VERSION: number;
export const PLUGIN_SCHEMA_URL: string;
export const PACKAGE_FORMAT: string;
export const PACKAGE_EXT: string;
export const INDEX_FORMAT: string;
export const INDEX_CONTEXT: string;
export const FIRST_PARTY: string;
export const LIMITS: { packageBytes: number; tools: number; skills: number; code: number; summary: number; description: number; hosts: number; keywords: number; skillFile: number };
export const CATEGORIES: string[];
export const LICENSES: string[];
export const RESERVED_PUBLISHERS: string[];

export type ToolKind = 'script' | 'http' | 'webapp';
export interface Permissions { network: string[]; device: boolean; secrets: boolean; webApp: boolean }
export interface DetectedPermissions extends Permissions { scriptNetwork: boolean; http: boolean }
export interface Publisher { name: string; github: string; url?: string }
export interface PluginLinks { homepage?: string; repository?: string; issues?: string }
export interface PluginManifest {
  $schema?: string; manifestVersion: 1; id: string; name: string; summary: string; description?: string; version: string;
  publisher: Publisher; license: string; categories: string[]; keywords?: string[]; icon?: string; minAppVersion?: string;
  pricing: { model: string }; links?: PluginLinks; permissions?: Partial<Permissions>;
  tools: { id: string; file?: string; code?: string; category?: string }[];
  skills?: { id: string; path?: string; tools: string[] }[];
}
/** A tool in the devvy-tool format, version 1, as a package holds it. */
export interface PackedTool {
  kind: ToolKind; name: string; description?: string; inputLanguage?: string; outputLanguage?: string;
  options?: { id: string; label?: string; kind?: 'text' | 'number' | 'toggle'; default?: string | number | boolean }[];
  script?: { code: string }; http?: Record<string, unknown>; webapp?: { url: string; bridge?: boolean };
}
export interface SkillListing { id: string; name: string; description: string; tools: string[] }
export interface ToolListing { id: string; name: string; kind: ToolKind; description: string }
export interface PluginPackage { manifest: PluginManifest; tools: Record<string, PackedTool>; skills: SkillListing[]; permissions: Permissions; detected: DetectedPermissions; issues: string[] }
export interface Listing {
  id: string; name: string; summary: string; description: string; version: string; publisher: Publisher; license: string;
  categories: string[]; keywords: string[]; icon: string; minAppVersion?: string; pricing: { model: string }; links: PluginLinks;
  permissions: Permissions; tools: ToolListing[]; skills: SkillListing[];
}
export interface IndexPlugin extends Listing {
  released: string; package: { url: string; sha256: string; size: number }; versions: string[]; firstParty: boolean;
  stats?: { stars?: number; downloads?: number };
}
export interface Revoked { plugins: { id: string; reason: string }[]; versions: { id: string; version: string; reason: string }[] }
export interface MarketIndex { typ: 'marketplace-index'; kid: string; serial: number; issued: string; name: string; plugins: IndexPlugin[]; revoked: Revoked }
export interface RegistryVersion { version: string; released: string; url?: string; sha256: string; size: number; yanked?: string }
export interface RegistryEntry { id: string; repo?: string; path?: string; versions: RegistryVersion[] }
export interface PermissionLine { level: 'ok' | 'note' | 'warn'; icon: string; text: string; detail: string }
export interface AddedPermissions { network: string[]; device: boolean; secrets: boolean; webApp: boolean }

export function compareVersions(a: string, b: string): number;
export function stableStringify(value: unknown, indent?: number): string;
export function parseId(id: unknown): { publisher: string; name: string } | null;
export function pluginToolId(pluginId: string, toolId: string): string;
export function packagePath(pluginId: string, version: string): string;
export function skeleton(text: string): string;
export function confusableWith(id: string, others: string[]): string | null;
export function checkTool(tool: unknown, at: string, issues: string[]): void;
export function httpOrigin(url: string): { host: string; local: boolean } | null;
export function hostAllowed(url: string, hosts: string[]): boolean;
export function normalizePermissions(p: unknown): Permissions;
export function detectPermissions(tools: Record<string, unknown>): DetectedPermissions;
export function permissionIssues(declared: unknown, detected: DetectedPermissions): string[];
export function needsConsent(p: unknown): boolean;
export function addedPermissions(prev: unknown, next: unknown): AddedPermissions;
export function anyAdded(d: AddedPermissions): boolean;
export function permissionLines(p: unknown, kinds?: string[]): PermissionLine[];
export function parseSkillMd(text: string): { name?: string; description?: string; body?: string; issues: string[] };
export function checkManifest(m: unknown, where?: 'source' | 'package'): string[];
export function packPlugin(manifest: PluginManifest, tools: Record<string, unknown>, skills?: Record<string, string>): string;
export function readPackage(text: string, opts?: { builtInIds?: Set<string> }): PluginPackage | { issues: string[]; manifest?: undefined };
export function listingOf(pkg: PluginPackage): Listing;
export function checkRegistryEntry(entry: unknown, relPath: string): string[];
export function releaseAssetOf(url: string, repo: string): boolean;
export function latestVersion(entry: RegistryEntry): RegistryVersion | undefined;
export function readIndexBody(body: unknown): MarketIndex;
export function revocationOf(index: Pick<MarketIndex, 'revoked'>, id: string, version: string): { kind: 'plugin' | 'version'; reason: string } | null;
export function sha256Hex(data: string | Uint8Array): Promise<string>;
