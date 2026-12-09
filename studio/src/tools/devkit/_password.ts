/**
 * Password hashes: bcrypt and Argon2 (i, d, id), made and checked on the device with hash-wasm (MIT, WebAssembly).
 * Salts come from the platform's secure random source.
 */

const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export interface BcryptInfo { version: string; cost: number; salt: string; hash: string }
/** The parts of a bcrypt hash ($2b$10$<22 salt chars><31 hash chars>), or null when it is not one. */
export function parseBcrypt(h: string): BcryptInfo | null {
  const m = /^\$(2[abxy]?)\$(\d{2})\$([./A-Za-z0-9]{22})([./A-Za-z0-9]{31})$/.exec(h.trim());
  return m ? { version: m[1], cost: Number(m[2]), salt: m[3], hash: m[4] } : null;
}

/** A new bcrypt hash. bcrypt reads at most 72 bytes of the password. */
export async function bcryptHash(password: string, cost = 10, salt?: Uint8Array): Promise<string> {
  if (!Number.isInteger(cost) || cost < 4 || cost > 31) throw new Error('The bcrypt cost must be a whole number from 4 to 31.');
  const { bcrypt } = await import('hash-wasm');
  const h = await bcrypt({ password, salt: salt ?? randomBytes(16), costFactor: cost, outputType: 'encoded' });
  // hash-wasm writes the $2a$ prefix; $2b$ is the same algorithm and what current libraries write.
  return h.replace(/^\$2a\$/, '$2b$');
}

export async function bcryptCheck(password: string, hash: string): Promise<boolean> {
  const info = parseBcrypt(hash);
  if (!info) throw new Error('That is not a bcrypt hash. It should look like $2b$10$ followed by 53 characters.');
  const { bcryptVerify } = await import('hash-wasm');
  // $2b$, $2y$ and $2a$ hashes of passwords under 255 bytes are computed the same way.
  return bcryptVerify({ password, hash: hash.trim().replace(/^\$2[abxy]?\$/, '$2a$') });
}

export type Argon2Variant = 'argon2id' | 'argon2i' | 'argon2d';
export interface Argon2Params { variant?: Argon2Variant; memoryKiB?: number; iterations?: number; parallelism?: number; hashLength?: number; salt?: Uint8Array }
/** OWASP's first recommended setting: Argon2id, 19 MiB, 2 passes, 1 lane. */
export const ARGON2_DEFAULTS = { variant: 'argon2id' as Argon2Variant, memoryKiB: 19456, iterations: 2, parallelism: 1, hashLength: 32 };

export async function argon2Hash(password: string, p: Argon2Params = {}): Promise<string> {
  const o = { ...ARGON2_DEFAULTS, ...p };
  if (o.parallelism < 1 || o.parallelism > 255) throw new Error('Parallelism must be from 1 to 255.');
  if (o.memoryKiB < 8 * o.parallelism) throw new Error(`Memory must be at least ${8 * o.parallelism} KiB (8 KiB per lane).`);
  if (o.memoryKiB > 4 * 1024 * 1024) throw new Error('Memory above 4 GiB is not supported here.');
  if (o.iterations < 1) throw new Error('Iterations must be at least 1.');
  if (o.hashLength < 4 || o.hashLength > 1024) throw new Error('Hash length must be from 4 to 1024 bytes.');
  const h = await import('hash-wasm');
  const fn = o.variant === 'argon2i' ? h.argon2i : o.variant === 'argon2d' ? h.argon2d : h.argon2id;
  return fn({ password, salt: p.salt ?? randomBytes(16), iterations: o.iterations, parallelism: o.parallelism, memorySize: o.memoryKiB, hashLength: o.hashLength, outputType: 'encoded' });
}

export interface Argon2Info { variant: Argon2Variant; version: number; memoryKiB: number; iterations: number; parallelism: number }
/** The settings in an encoded Argon2 hash ($argon2id$v=19$m=19456,t=2,p=1$salt$hash), or null. */
export function parseArgon2(h: string): Argon2Info | null {
  const m = /^\$(argon2(?:id|i|d))\$(?:v=(\d+)\$)?m=(\d+),t=(\d+),p=(\d+)\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/.exec(h.trim());
  return m ? { variant: m[1] as Argon2Variant, version: Number(m[2] ?? 16), memoryKiB: Number(m[3]), iterations: Number(m[4]), parallelism: Number(m[5]) } : null;
}

export async function argon2Check(password: string, hash: string): Promise<boolean> {
  if (!parseArgon2(hash)) throw new Error('That is not an encoded Argon2 hash. It should start with $argon2id$, $argon2i$ or $argon2d$.');
  const { argon2Verify } = await import('hash-wasm');
  return argon2Verify({ password, hash: hash.trim() });
}

/** What kind of password hash a string is, for the verify modes. */
export function passwordHashKind(h: string): 'bcrypt' | 'argon2' | null {
  return parseBcrypt(h) ? 'bcrypt' : parseArgon2(h) ? 'argon2' : null;
}
