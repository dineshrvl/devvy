import { defineTool } from '~/core/types';
import { ARGON2_DEFAULTS } from './_password';

export const ALGOS = ['MD5', 'SHA-1', 'SHA-224', 'SHA-256', 'SHA-384', 'SHA-512', 'SHA3-256', 'SHA3-512', 'BLAKE2b-512', 'BLAKE3', 'RIPEMD-160', 'xxHash64', 'CRC32', 'CRC32C'] as const;

export const formatOpt = { id: 'format', label: 'Output', kind: 'select' as const, default: 'hex', help: 'How the hash is written: lower-case hex (the usual form), upper-case hex, or Base64.', choices: [{ value: 'hex', label: 'hex' }, { value: 'HEX', label: 'HEX' }, { value: 'base64', label: 'Base64' }] };

export default defineTool({
  id: 'hashing', name: 'Hash Generator', category: 'security', icon: 'Hash',
  description: 'MD5, SHA-1, SHA-2, SHA-3, BLAKE2b, BLAKE3, RIPEMD-160, xxHash64, CRC32 and CRC32C digests of text or files of any size, with optional HMAC, plus bcrypt and Argon2 password hashes. Everything is computed on this device.',
  keywords: ['checksum', 'digest', 'md5', 'sha256', 'hmac', 'blake3', 'blake2', 'sha3', 'xxhash', 'crc32c', 'ripemd', 'sha224', 'bcrypt', 'argon2'],
  modes: [
    { id: 'hash-generator', name: 'Text hash',
      help: {
        summary: 'A hash is a short fixed-length fingerprint of some data: the same text always gives the same hash, and any change gives a completely different one. This shows the hash of your text under 14 algorithms at once, including MD5, SHA-1, SHA-256 and CRC32 (a short checksum used to detect accidental errors).',
        steps: [
          'Type or paste the text. Every hash updates as you type.',
          'Copy the row for the algorithm you need. SHA-256 is the usual choice today.',
          'For a keyed hash, turn on HMAC and enter the secret key.',
        ],
        example: { input: 'The quick brown fox jumps over the lazy dog', output: 'MD5      9e107d9d372bb6826bd81d3542a419d6\nSHA-256  d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592' },
        notes: [
          'Every character counts, including spaces and a line break at the end. If your result differs from another tool\'s, turn on "Ignore a trailing newline" or check for extra whitespace.',
          'Text is hashed as UTF-8.',
          'A hash cannot be turned back into the text. It is not encryption.',
          'MD5 and SHA-1 are broken for security use: keep them for checksums and old systems only. CRC32 and xxHash64 only detect accidental changes.',
          'Do not store passwords with any of these. Passwords need a slow, salted algorithm such as bcrypt or Argon2: both are modes of this screen.',
          'HMAC (a hash mixed with a secret key, used to sign webhooks and API requests) is not available for CRC32, CRC32C, xxHash64 or BLAKE3, so those rows are left out.',
        ],
      },
      keywords: ['md5', 'sha1', 'sha256', 'sha512', 'crc32', 'hmac', 'checksum'],
      inputs: [{ id: 'src', kind: 'code', label: 'Text', sample: 'The quick brown fox jumps over the lazy dog' }],
      options: [
        formatOpt,
        { id: 'hmac', label: 'HMAC', help: 'Sign the text with a secret key.', kind: 'toggle' },
        { id: 'key', label: 'HMAC key', kind: 'text', default: 'secret', showIf: (o) => !!o.hmac },
        { id: 'keyFormat', label: 'Key is', kind: 'select', default: 'text', showIf: (o) => !!o.hmac, choices: [{ value: 'text', label: 'Text (UTF-8)' }, { value: 'hex', label: 'Hex' }, { value: 'base64', label: 'Base64' }] },
        { id: 'trim', label: 'Ignore a trailing newline', kind: 'toggle', help: 'Leaves one line break at the very end of the text out of the hash.' },
      ],
      run: async (ctx) => (await import('./_hashRun')).runHashGenerator(ctx) },
    { id: 'file-hash', name: 'File checksum',
      help: {
        summary: 'Calculates the checksum of a file: a fingerprint that changes if even one byte of the file changes. Use it to confirm that a download is complete and has not been altered, by comparing with the checksum the publisher lists.',
        steps: [
          'Add the file.',
          'Paste the publisher\'s checksum into "Expected checksum".',
          'Read the Comparison row at the top: Match names the algorithm that agreed. No match means the file is different, or that the checksum was made with an algorithm that was not calculated; the row says which.',
        ],
        notes: [
          'The file is read on this device in 4 MB pieces, so files of many gigabytes work without filling memory. They take a while; choosing fewer algorithms is faster.',
          'The expected checksum can be hex in any case or Base64, whatever Output is set to. Spaces around it, a prefix such as "sha256:" or "sha256-", and a file name after it are ignored.',
          'When nothing matches, the Comparison row says which algorithm the expected value belongs to, judged by its length. Several algorithms share a length (SHA-256, SHA3-256 and BLAKE3 are all 256 bits), so it may name more than one.',
          'A match proves the file equals the one the checksum was made from. It only proves the file is genuine if you got the checksum from a source you trust.',
          'There is no HMAC option for files.',
        ],
      },
      description: 'The file is read on this device and never uploaded.', keywords: ['checksum', 'verify download', 'sha256sum', 'md5sum'],
      inputs: [{ id: 'file', kind: 'file', hint: 'Any file, any size' }],
      options: [
        formatOpt,
        { id: 'set', label: 'Algorithms', kind: 'select', default: 'common', choices: [{ value: 'common', label: 'Common (MD5, SHA-1, SHA-2, SHA3-256, CRC32)' }, { value: 'all', label: `All ${ALGOS.length}` }], help: 'The file is read once in 4 MB pieces, so files of many gigabytes work without filling memory.' },
        { id: 'expected', label: 'Expected checksum', kind: 'text', placeholder: 'Paste a checksum to compare', help: 'Hex (any case) or Base64, whatever Output is set to. Compared with every digest. A whole sha256sum line (checksum then file name) also works.' },
      ],
      run: async (ctx) => (await import('./_hashRun')).runFileHash(ctx) },
    { id: 'bcrypt-hash', name: 'bcrypt hash and verify', live: false,
      description: 'Make a bcrypt password hash, or check a password against one.',
      keywords: ['bcrypt', 'bcrypt generator', 'bcrypt verify', 'bcrypt checker', 'password hash', '$2b$', '$2y$', 'seed users table'],
      help: {
        summary: 'bcrypt is a slow, salted password hash used by most web frameworks to store passwords. Make a hash to seed a users table, or paste an existing hash and check whether a password matches it, for example to find out why a login fails.',
        steps: [
          'Type the password.',
          'To make a hash, choose the cost and press Run. Every run gives a different hash because the salt is random; all of them verify.',
          'To check a password, switch Action to Verify, paste the hash and press Run.',
        ],
        example: { input: 'correct horse battery staple (cost 10)', output: '$2b$10$… (60 characters)' },
        notes: [
          'The cost is a power of two: each step doubles the time. 10 to 12 is usual for logins today.',
          'bcrypt reads only the first 72 bytes of a password; anything after that is ignored. Long passphrases in other scripts reach 72 bytes sooner, because UTF-8 uses several bytes per letter.',
          'Hashes starting $2a$, $2b$ and $2y$ (PHP) are the same algorithm and all verify here. New hashes are written with $2b$.',
          'The password is hashed on this device with WebAssembly.',
        ] },
      inputs: [{ id: 'src', kind: 'code', label: 'Password', sample: 'correct horse battery staple' }],
      options: [
        { id: 'action', label: 'Action', kind: 'select', default: 'hash', choices: [{ value: 'hash', label: 'Make a hash' }, { value: 'verify', label: 'Verify a password' }] },
        { id: 'cost', label: 'Cost (rounds as a power of 2)', kind: 'number', default: 10, min: 4, max: 16, step: 1, showIf: (o) => o.action !== 'verify', help: 'Each step doubles the time. 12 takes a few hundred milliseconds.' },
        { id: 'hash', label: 'bcrypt hash', kind: 'text', placeholder: '$2b$10$...', showIf: (o) => o.action === 'verify' },
      ],
      run: async (ctx) => (await import('./_hashRun')).runBcryptHash(ctx) },
    { id: 'argon2-hash', name: 'Argon2 hash and verify', live: false,
      description: 'Make an Argon2id, Argon2i or Argon2d password hash, or check a password against one.',
      keywords: ['argon2', 'argon2id', 'argon2i', 'argon2d', 'argon2 verify', 'password hash', 'phc', 'kdf'],
      help: {
        summary: 'Argon2 is the password hash recommended by OWASP for new systems. It uses a set amount of memory for every guess, which slows down attacks with graphics cards. Make an encoded hash, or paste one and check a password against it.',
        example: { input: 'correct horse battery staple', output: '$argon2id$v=19$m=19456,t=2,p=1$<random salt>$<hash>', note: 'The defaults follow the OWASP minimum (19 MiB, 2 passes). The salt is new each time, so the hash differs on every run.' },
        steps: ['Type the password.', 'To make a hash, keep the defaults (Argon2id, 19 MiB, 2 passes, 1 lane) or adjust them, and press Run.', 'To check a password, switch Action to Verify and paste the hash that starts with $argon2.'],
        notes: [
          'The output is the standard encoded form ($argon2id$v=19$m=…,t=…,p=…$salt$hash) that libraries such as argon2-cffi, libsodium and the PHP password functions read.',
          'Verifying reads the settings from the hash itself, so the memory, passes and lanes options do not apply.',
          'A random 16-byte salt is made for every hash. The password is hashed on this device with WebAssembly.',
        ] },
      inputs: [{ id: 'src', kind: 'code', label: 'Password', sample: 'correct horse battery staple' }],
      options: [
        { id: 'action', label: 'Action', kind: 'select', default: 'hash', choices: [{ value: 'hash', label: 'Make a hash' }, { value: 'verify', label: 'Verify a password' }] },
        { id: 'variant', label: 'Variant', kind: 'select', default: 'argon2id', showIf: (o) => o.action !== 'verify', choices: [{ value: 'argon2id', label: 'Argon2id (recommended)' }, { value: 'argon2i', label: 'Argon2i' }, { value: 'argon2d', label: 'Argon2d' }] },
        { id: 'memory', label: 'Memory', kind: 'number', default: ARGON2_DEFAULTS.memoryKiB, min: 8, step: 1024, unit: 'KiB', showIf: (o) => o.action !== 'verify', help: '19456 KiB (19 MiB) is the OWASP minimum for Argon2id with 2 passes.' },
        { id: 'iterations', label: 'Passes (t)', kind: 'number', default: ARGON2_DEFAULTS.iterations, min: 1, max: 100, step: 1, showIf: (o) => o.action !== 'verify' },
        { id: 'parallelism', label: 'Lanes (p)', kind: 'number', default: ARGON2_DEFAULTS.parallelism, min: 1, max: 16, step: 1, showIf: (o) => o.action !== 'verify' },
        { id: 'length', label: 'Hash length', kind: 'number', default: ARGON2_DEFAULTS.hashLength, min: 4, max: 128, step: 1, unit: 'bytes', showIf: (o) => o.action !== 'verify' },
        { id: 'hash', label: 'Argon2 hash', kind: 'text', placeholder: '$argon2id$v=19$m=19456,t=2,p=1$...', showIf: (o) => o.action === 'verify' },
      ],
      run: async (ctx) => (await import('./_hashRun')).runArgon2Hash(ctx) },
  ],
});
