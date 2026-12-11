import { defineTool } from '~/core/types';

export default defineTool({
  id: 'file-encryption', name: 'File Encryption', category: 'files', icon: 'FileLock2',
  description: 'Encrypt a file of any size with a passphrase and decrypt it again. Chunked AES-256-GCM with a key made by Argon2id (OWASP parameters; PBKDF2 optional). The format is documented on the screen. The passphrase is never stored.',
  keywords: ['aes', 'password protect', 'lock file', 'secure', 'argon2', 'argon2id', 'pbkdf2'],
  view: () => import('./_CryptoView'),
  savesState: true,
  help: {
    summary: 'Locks a file with a passphrase so that only someone who knows the passphrase can open it, and unlocks it again. Use "Encrypt a file" before putting a private file on a USB stick, in cloud storage or in an email. Use "Decrypt a file" to turn an encrypted .enc file back into the original.',
    steps: [
      'To encrypt: choose Encrypt, drop the file, type a passphrase twice and run it. Download the result, which has .enc added to its name.',
      'To decrypt: choose Decrypt, drop the .enc file, enter the passphrase and run it. The original file comes back with its original name. Dropping an .enc file switches to Decrypt for you.',
      'Give the passphrase to the recipient by a different route from the file, for example by phone.',
    ],
    notes: [
      'There is no way to recover a forgotten passphrase, and no back door. Keep it in a password manager.',
      'The protection is only as strong as the passphrase. A phrase of several unrelated words works well; the screen estimates how long guessing would take.',
      'Your original file is not changed or deleted. Remove it yourself if only the encrypted copy should remain.',
      'The file name and type are hidden inside the encrypted file. Its size is not hidden: the .enc file is slightly larger than the original.',
      'Decrypting also checks the file. A wrong passphrase, a single changed byte or a cut-off file is detected and reported, and no damaged output is produced.',
      'The .enc format is specific to Devvy. The recipient needs Devvy, or a program written to the format documented on the screen. Other tools such as 7-Zip cannot open it. To share with someone who has no Devvy, use a password-protected ZIP from ZIP Archives.',
      'The method is AES-256-GCM, a standard cipher, in 1 MiB chunks, so files larger than memory work.',
      'Key derivation is how the passphrase becomes the 256-bit key. New files use Argon2id, the winner of the Password Hashing Competition, which forces every guess to use a set amount of memory and so takes away most of the advantage of graphics cards. The default is the OWASP recommendation: 19 MiB of memory, 2 passes, 1 lane. Two stronger settings (64 MiB and 256 MiB, 3 passes) are offered; they take longer to unlock and the 256 MiB one can fail on a phone.',
      'PBKDF2-HMAC-SHA-256 at 600,000 rounds is still offered for a file that must open in an older version of Devvy or in software without Argon2. Files encrypted before this change (PBKDF2) decrypt as before.',
      'The file format, "DVYENC03": 8-byte magic; 1 byte naming the key derivation function (2 = Argon2id v1.3); 1 byte lanes; 2 reserved bytes; 4 bytes passes; 4 bytes memory in KiB; 16-byte salt; 4-byte chunk size; 7-byte nonce prefix; 1 reserved byte; then the chunks, each AES-256-GCM ciphertext plus a 16-byte tag. Integers are big-endian. The 48-byte header is authenticated with every chunk, so the recorded parameters cannot be altered. The screen shows the same table, and the PBKDF2 layout ("DVYENC02"), under "File format".',
      'Decrypting reads the key derivation and its parameters from the header; there is nothing to choose. A file that asks for more than 2 GiB of memory is refused.',
      'The passphrase is not stored and the file never leaves this device.',
    ] },
  aliases: [
    { id: 'encrypt-file', name: 'Encrypt a file', keywords: ['password protect file', 'aes encrypt', 'lock file'] },
    { id: 'decrypt-file', name: 'Decrypt a file', keywords: ['unlock file', 'aes decrypt', 'open encrypted file'] },
  ],
});
