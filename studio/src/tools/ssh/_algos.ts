/**
 * SSH algorithm names and how they stand today: key exchange, ciphers, MACs and host key / signature
 * algorithms, as `ssh -Q`, ssh-audit and sshd_config name them. Verdicts follow OpenSSH's own
 * deprecations and the usual hardening guides (ssh-audit, Mozilla, NIST SP 800-131A).
 */
export type AlgoKind = 'kex' | 'cipher' | 'mac' | 'key';
export type Verdict = 'good' | 'ok' | 'weak' | 'broken';
export interface Algo { name: string; kind: AlgoKind; verdict: Verdict; note: string }

const A = (kind: AlgoKind, verdict: Verdict, note: string, ...names: string[]): Algo[] => names.map((name) => ({ name, kind, verdict, note }));

export const ALGOS: Algo[] = [
  ...A('kex', 'good', 'Hybrid post-quantum key exchange (ML-KEM with X25519). The default from OpenSSH 10.0.', 'mlkem768x25519-sha256'),
  ...A('kex', 'good', 'Hybrid post-quantum key exchange (Streamlined NTRU Prime with X25519). The default in OpenSSH 9.0 to 9.9.', 'sntrup761x25519-sha512', 'sntrup761x25519-sha512@openssh.com'),
  ...A('kex', 'good', 'Elliptic-curve Diffie-Hellman on Curve25519. Fast and widely recommended.', 'curve25519-sha256', 'curve25519-sha256@libssh.org'),
  ...A('kex', 'ok', 'ECDH on a NIST curve. Secure as far as is known, but some distrust how the NIST curves were chosen.', 'ecdh-sha2-nistp256', 'ecdh-sha2-nistp384', 'ecdh-sha2-nistp521'),
  ...A('kex', 'good', 'Classic Diffie-Hellman with a large fixed group and SHA-2.', 'diffie-hellman-group16-sha512', 'diffie-hellman-group18-sha512'),
  ...A('kex', 'ok', 'Diffie-Hellman with server-chosen groups and SHA-256. Fine when the server\'s moduli file has no small groups.', 'diffie-hellman-group-exchange-sha256'),
  ...A('kex', 'ok', '2048-bit Diffie-Hellman with SHA-256: acceptable, below the 3072 bits now recommended.', 'diffie-hellman-group14-sha256'),
  ...A('kex', 'weak', 'Uses SHA-1. Off by default since OpenSSH 8.2.', 'diffie-hellman-group14-sha1', 'diffie-hellman-group-exchange-sha1'),
  ...A('kex', 'broken', '1024-bit group with SHA-1 (Logjam-era). Removed from OpenSSH\'s defaults in 6.9.', 'diffie-hellman-group1-sha1'),
  ...A('kex', 'ok', 'Kerberos (GSSAPI) key exchange: depends on the Kerberos set-up.', 'gss-curve25519-sha256-', 'gss-group16-sha512-', 'gss-nistp256-sha256-', 'gss-group14-sha256-'),
  ...A('kex', 'weak', 'Kerberos (GSSAPI) key exchange with SHA-1.', 'gss-gex-sha1-', 'gss-group1-sha1-', 'gss-group14-sha1-'),
  ...A('kex', 'ok', 'Not a real algorithm: tells the peer that the client supports strict key exchange (the Terrapin fix, CVE-2023-48795).', 'kex-strict-c-v00@openssh.com', 'kex-strict-s-v00@openssh.com', 'ext-info-c', 'ext-info-s'),

  ...A('cipher', 'good', 'ChaCha20 with Poly1305: authenticated encryption, fast without AES hardware. Before strict key exchange it was open to Terrapin (CVE-2023-48795); update both ends.', 'chacha20-poly1305@openssh.com'),
  ...A('cipher', 'good', 'AES in GCM mode: authenticated encryption, fast with AES hardware.', 'aes128-gcm@openssh.com', 'aes256-gcm@openssh.com'),
  ...A('cipher', 'ok', 'AES in counter mode: secure with an encrypt-then-MAC (-etm) MAC.', 'aes128-ctr', 'aes192-ctr', 'aes256-ctr'),
  ...A('cipher', 'weak', 'AES in CBC mode: open to plaintext-recovery attacks in SSH. Off by default since OpenSSH 6.7.', 'aes128-cbc', 'aes192-cbc', 'aes256-cbc', 'rijndael-cbc@lysator.liu.se'),
  ...A('cipher', 'broken', 'An old cipher with a 64-bit block (Sweet32) or a broken stream. Removed from OpenSSH.', '3des-cbc', 'blowfish-cbc', 'cast128-cbc', 'arcfour', 'arcfour128', 'arcfour256', 'des-cbc', 'none'),

  ...A('mac', 'good', 'Encrypt-then-MAC with SHA-2 or UMAC-128: the recommended MACs.', 'hmac-sha2-256-etm@openssh.com', 'hmac-sha2-512-etm@openssh.com', 'umac-128-etm@openssh.com'),
  ...A('mac', 'ok', 'SHA-2 or UMAC-128, MAC-then-encrypt: fine, the -etm variants are better. Ignored with AEAD ciphers (GCM, ChaCha20).', 'hmac-sha2-256', 'hmac-sha2-512', 'umac-128@openssh.com'),
  ...A('mac', 'weak', 'A 64-bit tag (UMAC-64) or SHA-1: avoid.', 'umac-64@openssh.com', 'umac-64-etm@openssh.com', 'hmac-sha1', 'hmac-sha1-etm@openssh.com'),
  ...A('mac', 'broken', 'MD5, truncated SHA-1 or RIPEMD-160: removed from OpenSSH.', 'hmac-md5', 'hmac-md5-96', 'hmac-md5-etm@openssh.com', 'hmac-md5-96-etm@openssh.com', 'hmac-sha1-96', 'hmac-sha1-96-etm@openssh.com', 'hmac-ripemd160', 'hmac-ripemd160@openssh.com', 'hmac-ripemd160-etm@openssh.com'),

  ...A('key', 'good', 'Ed25519 signatures: the recommended key type.', 'ssh-ed25519', 'ssh-ed25519-cert-v01@openssh.com', 'sk-ssh-ed25519@openssh.com', 'sk-ssh-ed25519-cert-v01@openssh.com'),
  ...A('key', 'good', 'RSA signatures with SHA-2. Use keys of 3072 bits or more.', 'rsa-sha2-256', 'rsa-sha2-512', 'rsa-sha2-256-cert-v01@openssh.com', 'rsa-sha2-512-cert-v01@openssh.com'),
  ...A('key', 'ok', 'ECDSA on a NIST curve: secure, Ed25519 is preferred.', 'ecdsa-sha2-nistp256', 'ecdsa-sha2-nistp384', 'ecdsa-sha2-nistp521', 'ecdsa-sha2-nistp256-cert-v01@openssh.com', 'ecdsa-sha2-nistp384-cert-v01@openssh.com', 'ecdsa-sha2-nistp521-cert-v01@openssh.com', 'sk-ecdsa-sha2-nistp256@openssh.com', 'sk-ecdsa-sha2-nistp256-cert-v01@openssh.com'),
  ...A('key', 'weak', 'As a signature algorithm, ssh-rsa means RSA with SHA-1, off by default since OpenSSH 8.8. (The key type itself is fine with rsa-sha2-256/512.)', 'ssh-rsa', 'ssh-rsa-cert-v01@openssh.com'),
  ...A('key', 'broken', 'DSA: 1024-bit keys only. Off since OpenSSH 7.0, removed in 9.8.', 'ssh-dss', 'ssh-dss-cert-v01@openssh.com'),
];

const BY_NAME = new Map(ALGOS.map((a) => [a.name.toLowerCase(), a]));
export function algo(name: string): Algo | undefined {
  const n = name.trim().toLowerCase().replace(/^[+\-^]/, '');
  return BY_NAME.get(n) ?? ALGOS.find((a) => a.name.endsWith('-') && n.startsWith(a.name));
}

/** Weak or broken algorithms named in a comma list (sshd_config/ssh_config Ciphers, MACs, KexAlgorithms...). */
export function weakIn(list: string): Algo[] {
  return list.split(',').map((x) => algo(x)).filter((a): a is Algo => !!a && (a.verdict === 'weak' || a.verdict === 'broken'));
}

export const RECOMMENDED = {
  KexAlgorithms: 'mlkem768x25519-sha256,sntrup761x25519-sha512,sntrup761x25519-sha512@openssh.com,curve25519-sha256,curve25519-sha256@libssh.org,diffie-hellman-group16-sha512,diffie-hellman-group18-sha512',
  Ciphers: 'chacha20-poly1305@openssh.com,aes256-gcm@openssh.com,aes128-gcm@openssh.com,aes256-ctr,aes192-ctr,aes128-ctr',
  MACs: 'hmac-sha2-512-etm@openssh.com,hmac-sha2-256-etm@openssh.com,umac-128-etm@openssh.com',
  HostKeyAlgorithms: 'ssh-ed25519,ssh-ed25519-cert-v01@openssh.com,sk-ssh-ed25519@openssh.com,rsa-sha2-512,rsa-sha2-256,rsa-sha2-512-cert-v01@openssh.com,rsa-sha2-256-cert-v01@openssh.com',
};

export const KIND_NAME: Record<AlgoKind, string> = { kex: 'Key exchange', cipher: 'Cipher', mac: 'MAC', key: 'Host key / signature' };

/**
 * Algorithm names in pasted text: `ssh -Q cipher` output, a comma list, ssh-audit's "(kex) name -- [fail] ..."
 * lines, or ssh -vv's "kex: algorithm: ..." lines. Returns each known name once, plus words that look like
 * algorithm names but are unknown.
 */
export function findAlgorithms(text: string): { found: Algo[]; unknown: string[] } {
  const found = new Map<string, Algo>();
  const unknown = new Set<string>();
  for (const word of text.split(/[\s,;()[\]'"`]+/)) {
    const w = word.trim().replace(/[:.]$/, '');
    if (!w || w.length < 4) continue;
    const a = algo(w);
    if (a) { found.set(a.name.endsWith('-') ? w.toLowerCase() : a.name, a.name.endsWith('-') ? { ...a, name: w } : a); continue; }
    if (/^(?:[a-z0-9]+-)+[a-z0-9]+(?:@[a-z0-9.-]+)?$/i.test(w) && /(sha|aes|hmac|cbc|ctr|gcm|curve|nistp|ssh-|diffie|umac|chacha|arcfour|des|blowfish|mlkem|sntrup)/i.test(w)) unknown.add(w);
  }
  return { found: [...found.values()], unknown: [...unknown] };
}
