import { defineTool, type RunContext } from '~/core/types';

type Fn = 'runKeyInspect' | 'runKeyConvert';
const run = (name: Fn) => async (ctx: RunContext) => (await import('./_run'))[name](ctx);

const PUB_SAMPLE = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl deploy@laptop';
const PASSPHRASE = { id: 'passphrase', label: 'Passphrase (if the key has one)', kind: 'text' as const, default: '', secret: true,
  help: 'Used only on this device to decrypt the key. It is never saved or sent.' };
const FORMATS = [
  { value: 'openssh-public', label: 'OpenSSH public key (.pub)' }, { value: 'rfc4716', label: 'RFC 4716 / SSH2 public key' },
  { value: 'pem-public', label: 'PEM public key (SPKI)' }, { value: 'pem-rsa-public', label: 'PEM RSA public key (PKCS#1)' },
  { value: 'openssh-private', label: 'OpenSSH private key' }, { value: 'pem-private', label: 'PEM private key (PKCS#1 / SEC1)' },
  { value: 'pkcs8', label: 'PEM private key (PKCS#8)' }, { value: 'ppk3', label: 'PuTTY .ppk version 3' }, { value: 'ppk2', label: 'PuTTY .ppk version 2' },
];
const PRIVATE_NOTE = 'Keys are read and converted on this device only: they are never uploaded. Encrypted keys need their passphrase, which stays in memory with the tab.';

export default defineTool({
  id: 'ssh-keys', name: 'SSH Key Inspector', category: 'devops', icon: 'KeyRound',
  description: 'Inspect any SSH key (OpenSSH, PEM, PKCS#8, PuTTY .ppk, RFC 4716, certificates): type, size, fingerprints, randomart, encryption. Convert between OpenSSH, PEM and PuTTY.',
  keywords: ['ssh key', 'fingerprint', 'sha256 fingerprint', 'md5 fingerprint', 'randomart', 'ppk', 'putty', 'puttygen', 'pem', 'pkcs8', 'rfc4716', 'ssh certificate', 'ed25519', 'rsa', 'ecdsa'],
  help: { summary: 'Read and convert SSH keys in the browser, the way ssh-keygen and PuTTYgen do.', notes: [PRIVATE_NOTE] },
  modes: [
    { id: 'ssh-key-inspect', name: 'Inspect a key', description: 'Type, bits or curve, comment, SHA256 and MD5 fingerprints, randomart, whether it is encrypted, and certificate details.',
      keywords: ['ssh key fingerprint', 'ssh-keygen -lf', 'key type', 'is my key encrypted', 'ssh certificate details'],
      inputs: [{ id: 'key', kind: 'code', label: 'Public or private key', sample: PUB_SAMPLE }],
      options: [PASSPHRASE],
      help: {
        summary: 'Paste a public key line, a private key, a PuTTY .ppk file, an RFC 4716 key or a certificate (-cert.pub). Shows what ssh-keygen -lv would, plus the MD5 fingerprint, whether a private key is protected by a passphrase and how strong the key is.',
        notes: [PRIVATE_NOTE, 'Fingerprints of an encrypted OpenSSH key are shown without the passphrase (the file carries the public key); PEM and .ppk files need it.', 'RSA below 3072 bits is flagged as weak for new keys and DSA as broken.'] },
      run: run('runKeyInspect') },
    { id: 'ssh-key-convert', name: 'Convert a key', description: 'Convert between OpenSSH, PEM (PKCS#1, SEC1, PKCS#8, SPKI), RFC 4716 and PuTTY .ppk v2/v3.',
      keywords: ['ppk to openssh', 'openssh to ppk', 'pem to openssh', 'openssh to pem', 'puttygen online', 'convert ssh key'],
      inputs: [{ id: 'key', kind: 'code', label: 'Key to convert', sample: PUB_SAMPLE }],
      options: [{ id: 'to', label: 'Convert to', kind: 'select', default: 'rfc4716', choices: FORMATS }, PASSPHRASE],
      help: {
        summary: 'Reads the key in any supported format and writes it in another, like ssh-keygen -e/-i/-p -m and PuTTYgen\'s import and export.',
        notes: [PRIVATE_NOTE, 'Converted private keys are written without a passphrase: add one before storing them (ssh-keygen -p, or Key passphrase in PuTTYgen).', 'Ed25519 keys have no PKCS#1 form: PEM output for them is PKCS#8.'] },
      run: run('runKeyConvert') },
  ],
  aliases: [
    { id: 'ssh-key-fingerprint', name: 'SSH key fingerprint', mode: 'ssh-key-inspect', nameOnly: true, keywords: ['get ssh key fingerprint', 'ssh-keygen -lf online'] },
    { id: 'ppk-to-openssh', name: 'PPK to OpenSSH', mode: 'ssh-key-convert', opt: { to: 'openssh-private' }, nameOnly: true, keywords: ['convert ppk', 'putty key to openssh', 'ppk to pem'] },
    { id: 'openssh-to-ppk', name: 'OpenSSH to PPK', mode: 'ssh-key-convert', opt: { to: 'ppk3' }, nameOnly: true, keywords: ['convert to putty', 'id_rsa to ppk', 'pem to ppk'] },
    { id: 'pem-to-openssh', name: 'PEM to OpenSSH key', mode: 'ssh-key-convert', opt: { to: 'openssh-public' }, nameOnly: true, keywords: ['pem to ssh public key', 'pkcs8 to openssh'] },
  ],
});
