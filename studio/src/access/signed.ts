/**
 * Company tool policies (Enterprise): a tool policy signed with the company pack key, the same key
 * that signs company tool packs (toolpacks/verify.ts, docs/tool-packs.md).
 *
 * The token is `base64url(body).base64url(signature)`, Ed25519 over CONTEXT + body, with a context
 * of its own so a policy can never pass as a tool pack or a licence. Sign with
 * backend/scripts/sign_toolpolicy.py. The body is a policy file (access/policy.ts) plus:
 *   typ: "toolpolicy", kid, id (a slug naming this policy), version (a whole number, higher for each
 *   new edition), issued (YYYY-MM-DD) and optionally org.
 *
 * A signed policy is applied locked: its roles cannot be edited on the device, and only a newer
 * version of the same policy id signed with the same key replaces it.
 */
import { unb64u, verifySigned, type KeySet } from '~/toolpacks/verify';
import { readPolicyBody, type AdminLock, type Role, type SignedPolicy } from './policy';

export const POLICY_CONTEXT = 'devvy-studio-toolpolicy-v1.';

export class SignedPolicyError extends Error {}

export interface VerifiedPolicy {
  roles: Role[]; activeRole: string; lock?: AdminLock;
  meta: SignedPolicy;
}

/**
 * Verify a policy token against the company keys this device trusts (`keys`: kid → public key).
 * Throws SignedPolicyError with a readable reason.
 */
export async function verifyPolicyToken(token: string, keys: KeySet): Promise<VerifiedPolicy> {
  const parts = token.trim().split('.');
  if (parts.length !== 2) throw new SignedPolicyError('This is not a signed tool policy.');
  let body: Uint8Array, sig: Uint8Array, raw: any;
  try {
    body = unb64u(parts[0]); sig = unb64u(parts[1]);
    raw = JSON.parse(new TextDecoder().decode(body));
  } catch { throw new SignedPolicyError('This is not a signed tool policy.'); }
  if (!raw || typeof raw !== 'object' || raw.typ !== 'toolpolicy') throw new SignedPolicyError('This is not a signed tool policy.');
  const kid = String(raw.kid ?? '');
  const pub = Object.prototype.hasOwnProperty.call(keys, kid) ? keys[kid] : undefined;
  if (!pub) throw new SignedPolicyError(`This policy is signed with the company key "${kid}", which is not added on this device. Add it in Settings > Tool packs > Add company pack key first.`);
  if (!(await verifySigned(pub, POLICY_CONTEXT, body, sig))) throw new SignedPolicyError('This tool policy has been altered or is not genuine.');
  const issues: string[] = [];
  if (typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(raw.id)) issues.push('id: must be a lowercase slug');
  if (!Number.isInteger(raw.version) || raw.version < 1) issues.push('version: must be a whole number from 1');
  if (typeof raw.issued !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(raw.issued)) issues.push('issued: must be a date');
  const p = readPolicyBody(raw, issues);
  if (issues.length) throw new SignedPolicyError(`This signed tool policy is not valid: ${issues.join('; ')}.`);
  return {
    roles: p.roles, activeRole: p.activeRole, lock: p.lock,
    meta: { token: token.trim(), kid, key: pub, id: raw.id, version: raw.version, issued: raw.issued.slice(0, 10), org: typeof raw.org === 'string' ? raw.org.slice(0, 80) : undefined, name: p.name },
  };
}

/**
 * Whether `next` may replace the signed policy in force. Only a newer version of the same policy,
 * signed with the same key, may. Throws SignedPolicyError saying why not.
 */
export function assertReplaces(current: SignedPolicy | undefined, next: SignedPolicy) {
  if (!current) return;
  if (next.kid !== current.kid || next.key !== current.key) throw new SignedPolicyError(`A company policy signed with the key "${current.kid}" is in force. Only a newer edition signed with the same key can replace it.`);
  if (next.id !== current.id) throw new SignedPolicyError(`The company policy "${current.id}" is in force; this file is a different policy ("${next.id}").`);
  if (next.version <= current.version) throw new SignedPolicyError(`Version ${current.version} of this policy is in force; this file is not newer (version ${next.version}).`);
}
