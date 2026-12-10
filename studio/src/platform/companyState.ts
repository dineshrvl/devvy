/**
 * The company server's state (platform/companyServer.ts does the work): what this device remembers
 * and who is signed in. No other imports, so any module (platform/hosted.ts) can read it.
 */
import { create } from 'zustand';

export type ToolsRunOn = 'local' | 'company';
export type CompanyStatus = 'off' | 'checking' | 'signed-out' | 'signing-in' | 'signed-in' | 'offline';
export interface CompanyUser { id: string; email: string; name: string }
export interface CompanyAccess { roles: string[]; tools: string[]; areas: string[]; admin: boolean }

/** What this device remembers (localStorage, never synced: persist.ts SKIP). */
export interface CompanySettings {
  /** The server's address typed in Settings ('' = the edition's or the web app's own). */
  url: string;
  /** Where tools run on this device. */
  where: ToolsRunOn;
  /** Per tool (onboarded tool id), overriding `where`. */
  perTool: Record<string, ToolsRunOn>;
  /** Keep this person's data on the server, by server|user (asked on first sign-in). */
  sync: Record<string, boolean>;
}

const KEY = 'devvy-company';
const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
const yes = (v: string | undefined) => v === '1' || v === 'true';
/** The web app served by a company server (deploy/org-hosted builds it with VITE_HOSTED=1 VITE_COMPANY_SERVER=1). */
export const COMPANY_WEB = yes(env.VITE_HOSTED) && yes(env.VITE_COMPANY_SERVER);

export function readSettings(): CompanySettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
    return {
      url: typeof v.url === 'string' ? v.url : '',
      where: v.where === 'company' ? 'company' : 'local',
      perTool: v.perTool && typeof v.perTool === 'object' ? Object.fromEntries(Object.entries(v.perTool).filter(([, w]) => w === 'local' || w === 'company')) as Record<string, ToolsRunOn> : {},
      sync: v.sync && typeof v.sync === 'object' ? v.sync : {},
    };
  } catch { return { url: '', where: 'local', perTool: {}, sync: {} }; }
}

interface CompanyState extends CompanySettings {
  status: CompanyStatus;
  user: CompanyUser | null;
  access: CompanyAccess | null;
  /** Desktop and VS Code sign-in: the code to compare with the browser's. */
  code: string | null;
  error: string | null;
  /** The settings page (shell/CompanyServer.tsx) is open. */
  dialog: boolean;
  /** First sign-in on this device: ask whether to keep this device's data on the server. */
  askUpload: boolean;
  set(p: Partial<CompanyState>): void;
}

export const useCompany = create<CompanyState>((set) => ({
  ...readSettings(), status: 'off', user: null, access: null, code: null, error: null, dialog: false, askUpload: false,
  set: (p) => set(p),
}));

