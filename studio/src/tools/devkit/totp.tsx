import { defineTool } from '~/core/types';

export default defineTool({
  id: 'totp', name: 'TOTP Authenticator Codes', category: 'security', icon: 'Timer',
  description: 'Create a two-factor secret, see the current code and its countdown, and get the QR code for authenticator apps.',
  help: {
    summary: 'TOTP is the six-digit code, changing every 30 seconds, that authenticator apps such as Google Authenticator show for two-factor sign-in. This screen creates a TOTP secret, shows its current code with a countdown, and makes the QR code an authenticator app scans. Use it to build or test two-factor sign-in in your own software.',
    steps: [
      'A new random secret is ready when the screen opens. Press "New secret" for another, or paste an existing Base32 secret.',
      'Set the issuer (the service name) and the account. These are the labels the authenticator app will show.',
      'Scan the QR code with an authenticator app, or copy the otpauth address or the secret into it.',
      'To check that app and server agree, type the code from the app under "Check a code".',
      'To load an existing setup, paste its otpauth:// address and press Load.',
    ],
    notes: [
      'The secret is as sensitive as a password: anyone who has it can produce valid codes. It is kept in memory only and is gone when this tab closes, so copy it if you need it.',
      'Do not paste the secret of a real account into any tool unless you have to. For real accounts, use a proper authenticator app.',
      'Codes depend on this device\'s clock. If codes are rejected, make sure date and time are set automatically.',
      '"Check a code" accepts the current code and the one just before or after it, the tolerance most servers allow.',
      'Leave Digits at 6, Period at 30 seconds and Algorithm at SHA-1 unless the service says otherwise. Many authenticator apps ignore other settings.',
      'Only time-based codes (TOTP) are supported, not counter-based ones (HOTP).',
    ],
  },
  keywords: ['2fa', 'two factor', 'authenticator', 'otp', 'one time password', 'mfa', 'google authenticator'],
  view: () => import('./_TotpView'),
  savesState: true,
  aliases: [{ id: 'totp-generator', name: 'TOTP generator', keywords: ['2fa code', 'otpauth', 'authenticator secret', 'one-time password'] }],
});
