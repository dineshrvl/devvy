/**
 * Tool access by role, on the extension's side. The policy lives in the app's saved state (shared by
 * every Devvy view, studio/src/access/); the app sends the active role's rule to the extension with
 * the request 'setToolAccess' whenever it starts or the policy changes (studio/src/access/runtime.ts,
 * hostRule). The extension keeps the last rule in its global state, so it applies from activation,
 * before any Devvy view is open, and filters what it lists itself: the tool browser, Devvy: Open Tool
 * and Run Tool on Selection. A turned-off tool opened anyway shows the app's notice in its tab.
 *
 * `roleAllows` mirrors studio/src/access/policy.ts; keep the two in step. Kept free of the `vscode`
 * module so it can be tested on its own.
 */
export const ACCESS_KEY = 'devvy.toolAccess';

export interface HostRole { id: string; name: string; mode: 'all' | 'allow' | 'block'; categories: string[]; tools: string[] }
export interface ToolAccessRule { role: HostRole }

const ITEM = /^[\w.@-]{1,120}$/;

/** The rule from an app request, checked; undefined when it is not one. */
export function readRule(params: unknown): ToolAccessRule | undefined {
  const r = (params as { role?: Partial<HostRole> } | undefined)?.role;
  if (!r || typeof r !== 'object') return undefined;
  if (typeof r.id !== 'string' || typeof r.name !== 'string' || !['all', 'allow', 'block'].includes(r.mode as string)) return undefined;
  const list = (v: unknown) => (Array.isArray(v) && v.length <= 2000 && v.every((x) => typeof x === 'string' && ITEM.test(x)) ? (v as string[]) : undefined);
  const categories = list(r.categories ?? []), tools = list(r.tools ?? []);
  if (!categories || !tools) return undefined;
  return { role: { id: r.id.slice(0, 40), name: r.name.slice(0, 60), mode: r.mode as HostRole['mode'], categories, tools } };
}

/** Whether the role may use a tool (by its screen id and category). No rule: every tool. */
export function roleAllows(rule: ToolAccessRule | undefined, tool: { tool: string; category: string }): boolean {
  const role = rule?.role;
  if (!role || role.mode === 'all') return true;
  const listed = role.tools.includes(tool.tool) || role.categories.includes(tool.category);
  return role.mode === 'allow' ? listed : !listed;
}

/** The entries (or text modes) the role may use. */
export function allowedOnly<T extends { tool: string; category: string }>(rule: ToolAccessRule | undefined, list: readonly T[]): T[] {
  return list.filter((e) => roleAllows(rule, e));
}

/** The app's sentence for a turned-off tool (studio/src/access/policy.ts blockedText). */
export const blockedText = (rule: ToolAccessRule) => `Turned off for your role (${rule.role.name}) by your organisation's tool policy.`;
