# Security

10 screens, 40 tools. [Back to the index](README.md)

- [Email Tools](#email-tools)
- [Hash Generator](#hash-generator)
- [ID and Card Checker](#id-and-card-checker)
- [JWT](#jwt)
- [Key and Secret Generators](#key-and-secret-generators)
- [Password and Key Generators](#password-and-key-generators)
- [Photo Metadata](#photo-metadata)
- [SAML Decoder](#saml-decoder)
- [SSL Certificate Generator](#ssl-certificate-generator)
- [TOTP Authenticator Codes](#totp-authenticator-codes)

## Email Tools

Analyse email headers (hops, delays, SPF, DKIM and DMARC results, spoofing signs), open .eml and .msg files, build and check SPF, DKIM and DMARC records, and read DMARC reports. Everything runs on this device.

### Email header analyzer

Search name: `email-header-analyzer` · runs on the device · updates as you type

Reads the headers of an email and shows where it went (each server hop, in order, with the time it took), whether it passed SPF, DKIM and DMARC, and anything that suggests it is spoofed or phishing. Headers often hold internal server names and addresses, so they are read on this device only.

1. Copy the full headers. In Gmail: More, Show original. In Outlook: File, Properties, Internet headers. In Apple Mail: View, Message, All Headers.
2. Paste them in. The analysis updates as you paste.
3. Read the Summary first, then the Findings. The Hops table lists the servers in the order the message passed through them.

- SPF, DKIM and DMARC results come from the top Authentication-Results header, which your own mail server added. Older ones lower down were added by other servers and can be forged.
- Delays are worked out from the times each server wrote. A server with a wrong clock gives odd or negative delays.
- The DKIM signature is not re-checked here: that needs the sender's public key from DNS. The result your server recorded is shown instead.
- The domain comparison is approximate: it compares the last two labels (three for names such as example.co.uk).

Input:

- Email headers: text. Type, paste, drop a file or open one.

### .eml and .msg viewer

Search name: `eml-viewer` · runs on the device · updates as you type

Opens a saved email without an email program. Shows who sent it, the text and the HTML body, every header, and lists the attachments so you can download them. .eml files (saved from most mail programs) and Outlook .msg files both work.

1. Drop the .eml or .msg file in, or paste the raw message source.
2. Read the message, or download an attachment from the Attachments tab.

- The HTML body is shown with scripts removed and nothing loaded from the internet: remote images and tracking pixels stay blank. Pictures attached to the message are shown.
- .msg files are read with an open-source compound-file reader. Subject, sender, recipients, text and HTML bodies and attachments are extracted; messages attached inside a .msg are listed but not opened, and bodies stored only as RTF are not shown.
- Paste the headers into Email header analyzer to check where the message came from.

Input:

- Email file: one file (.eml, .msg, .mht, .txt, message/rfc822, application/vnd.ms-outlook). Drop, browse or paste.
- Or paste the message source: text. Type, paste, drop a file or open one.

### SPF record builder

Search name: `spf-record-builder` · runs on the device · updates as you type

SPF lists the servers allowed to send email for your domain. Pick your mail providers, add your own servers' addresses, and copy the TXT record to publish at your domain.

1. Tick the services that send mail for you, or type their include domains.
2. Add the IPv4 and IPv6 addresses of any of your own servers.
3. Publish the record as a TXT record on the domain itself (host @). A domain must have only one SPF record.

- SPF allows at most 10 DNS lookups. Each include, a, mx, ptr, exists and redirect costs one, and each include can cost more inside it. Those are not followed here, because nothing is looked up.
- End with ~all (soft fail) while you check DMARC reports, and move to -all when every sender is listed.

| Option | What it does | Default |
|---|---|---|
| Your domain | Text. Accepts {{variables}}. | example.com |
| Google Workspace | Adds include:_spf.google.com On or off | On |
| Microsoft 365 | Adds include:spf.protection.outlook.com On or off | Off |
| Amazon SES | Adds include:amazonses.com On or off | Off |
| Mailchimp (Mandrill) | Adds include:servers.mcsv.net On or off | Off |
| SendGrid | Adds include:sendgrid.net On or off | Off |
| Mailgun | Adds include:mailgun.org On or off | Off |
| Zoho Mail | Adds include:zoho.com On or off | Off |
| Other includes | Domains your other senders tell you to include, separated by spaces or commas. Text. Accepts {{variables}}. |  |
| IPv4 addresses | Text. Accepts {{variables}}. |  |
| IPv6 addresses | Text. Accepts {{variables}}. |  |
| Allow the domain's MX servers | On or off | Off |
| Allow the domain's A record | On or off | Off |
| Everything else | One of: ~all: soft fail (mark as suspicious), -all: fail (reject), ?all: neutral (no protection) | ~all: soft fail (mark as suspicious) |

### DKIM record builder

Search name: `dkim-record-builder` · runs on the device · press Run

DKIM signs each message with a private key; receivers check the signature with the public key you publish in DNS. Generate a new key pair here, or paste the public key your mail service gave you, and get the TXT record and the host name to publish it at.

1. Enter your domain and a selector (any short name, such as s2025, so you can rotate keys later).
2. Choose Generate a new key, or paste a public key.
3. Press Run, publish the TXT record at the host shown, and install the private key in your mail server.

- The key pair is made with the browser's WebCrypto on this device. Keep the private key secret; it is shown once and not stored.
- Most DNS providers need a long record split into quoted strings of 255 characters; the split form is shown when needed.
- Hosted services (Google Workspace, Microsoft 365) make their own keys: paste the public key they give you instead of generating one.

| Option | What it does | Default |
|---|---|---|
| Your domain | Text. Accepts {{variables}}. | example.com |
| Selector | Text. Accepts {{variables}}. | s1 |
| Key | One of: Generate a new key pair, Use my public key | Generate a new key pair |
| Key size | One of: RSA 2048 (recommended), RSA 1024 (for DNS panels with short records) | RSA 2048 (recommended) |
| Public key (PEM) | Text. Accepts {{variables}}. |  |
| Testing mode (t=y) | Asks receivers not to act on failures while you set it up. On or off | Off |

### DMARC record builder

Search name: `dmarc-record-builder` · runs on the device · updates as you type

DMARC tells receivers what to do with mail that fails SPF and DKIM for your domain, and where to send reports about it. Start with p=none and a report address, read the reports, then tighten to quarantine and reject.

1. Choose the policy and enter the address that should get aggregate reports.
2. Publish the record as a TXT record at _dmarc.<your domain>.
3. Open the reports that arrive with DMARC report reader.

- Gmail and Yahoo require a DMARC record (at least p=none) from anyone sending more than 5,000 messages a day.
- Reports sent to an address at another domain need that domain to accept them with a <your-domain>._report._dmarc record.

| Option | What it does | Default |
|---|---|---|
| Your domain | Text. Accepts {{variables}}. | example.com |
| Policy | One of: none: monitor only, quarantine: send to spam, reject: refuse the mail | none: monitor only |
| Subdomain policy | One of: Same as the domain, none, quarantine, reject | Same as the domain |
| Apply to | Number, from 0 to 100 (%) | 100 % |
| Aggregate reports to | Text. Accepts {{variables}}. | dmarc-reports@example.com |
| Failure reports to | Text. Accepts {{variables}}. |  |
| DKIM alignment | One of: Relaxed (subdomains match), Strict (exact domain) | Relaxed (subdomains match) |
| SPF alignment | One of: Relaxed (subdomains match), Strict (exact domain) | Relaxed (subdomains match) |
| Failure reports when | One of: Both SPF and DKIM fail, Either fails, DKIM fails, SPF fails | Both SPF and DKIM fail |

### SPF, DKIM and DMARC checker

Search name: `email-record-checker` · runs on the device · updates as you type

Checks the syntax of an SPF, DKIM or DMARC record and explains each part, so you can fix a record before publishing it. The type is recognised from how the record starts.

1. Paste the TXT value, with or without the quotes your DNS tool shows.
2. Fix anything listed as an Error; Warnings are worth reading.

- Nothing is looked up in DNS, so the record is checked as written: SPF includes are not followed and the DKIM key is not compared with your mail server's.

Input:

- TXT record: text. Type, paste, drop a file or open one.

### DMARC report reader

Search name: `dmarc-report-reader` · runs on the device · updates as you type

Mail providers send DMARC aggregate reports as zipped XML files that are hard to read. Drop them here to see the pass rate, the servers that sent mail as your domain, and which of them fail SPF or DKIM.

1. Drop one or more report files (.xml, .zip or .xml.gz) as they arrived, or paste the XML.
2. Check Failing sources: legitimate services there need adding to SPF or signing with DKIM; unknown ones may be spoofing you.

- A message passes DMARC when aligned DKIM or aligned SPF passed, as the reporter evaluated it.
- Reports are read on this device, so the addresses in them do not go to a report service.

Input:

- Report files: one or more files (.xml, .zip, .gz, application/xml, application/zip, application/gzip). Drop, browse or paste.
- Or paste the report XML: text (xml). Type, paste, drop a file or open one.

## Hash Generator

MD5, SHA-1, SHA-2, SHA-3, BLAKE2b, BLAKE3, RIPEMD-160, xxHash64, CRC32 and CRC32C digests of text or files of any size, with optional HMAC, plus bcrypt and Argon2 password hashes. Everything is computed on this device.

### Text hash

Search name: `hash-generator` · runs on the device · updates as you type

A hash is a short fixed-length fingerprint of some data: the same text always gives the same hash, and any change gives a completely different one. This shows the hash of your text under 14 algorithms at once, including MD5, SHA-1, SHA-256 and CRC32 (a short checksum used to detect accidental errors).

1. Type or paste the text. Every hash updates as you type.
2. Copy the row for the algorithm you need. SHA-256 is the usual choice today.
3. For a keyed hash, turn on HMAC and enter the secret key.

Example:

```
in:  The quick brown fox jumps over the lazy dog
out: MD5      9e107d9d372bb6826bd81d3542a419d6
SHA-256  d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592
```

- Every character counts, including spaces and a line break at the end. If your result differs from another tool's, turn on "Ignore a trailing newline" or check for extra whitespace.
- Text is hashed as UTF-8.
- A hash cannot be turned back into the text. It is not encryption.
- MD5 and SHA-1 are broken for security use: keep them for checksums and old systems only. CRC32 and xxHash64 only detect accidental changes.
- Do not store passwords with any of these. Passwords need a slow, salted algorithm such as bcrypt or Argon2: both are modes of this screen.
- HMAC (a hash mixed with a secret key, used to sign webhooks and API requests) is not available for CRC32, CRC32C, xxHash64 or BLAKE3, so those rows are left out.

Input:

- Text: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Output | How the hash is written: lower-case hex (the usual form), upper-case hex, or Base64. One of: hex, HEX, Base64 | hex |
| HMAC | Sign the text with a secret key. On or off | Off |
| HMAC key | Text. Accepts {{variables}}. | secret |
| Key is | One of: Text (UTF-8), Hex, Base64 | Text (UTF-8) |
| Ignore a trailing newline | Leaves one line break at the very end of the text out of the hash. On or off | Off |

### File checksum

Search name: `file-hash` · runs on the device · updates as you type

Calculates the checksum of a file: a fingerprint that changes if even one byte of the file changes. Use it to confirm that a download is complete and has not been altered, by comparing with the checksum the publisher lists.

1. Add the file.
2. Paste the publisher's checksum into "Expected checksum".
3. Read the Comparison row at the top: Match names the algorithm that agreed. No match means the file is different, or that the checksum was made with an algorithm that was not calculated; the row says which.

- The file is read on this device in 4 MB pieces, so files of many gigabytes work without filling memory. They take a while; choosing fewer algorithms is faster.
- The expected checksum can be hex in any case or Base64, whatever Output is set to. Spaces around it, a prefix such as "sha256:" or "sha256-", and a file name after it are ignored.
- When nothing matches, the Comparison row says which algorithm the expected value belongs to, judged by its length. Several algorithms share a length (SHA-256, SHA3-256 and BLAKE3 are all 256 bits), so it may name more than one.
- A match proves the file equals the one the checksum was made from. It only proves the file is genuine if you got the checksum from a source you trust.
- There is no HMAC option for files.

Input:

- File: one file. Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Output | How the hash is written: lower-case hex (the usual form), upper-case hex, or Base64. One of: hex, HEX, Base64 | hex |
| Algorithms | The file is read once in 4 MB pieces, so files of many gigabytes work without filling memory. One of: Common (MD5, SHA-1, SHA-2, SHA3-256, CRC32), All 14 | Common (MD5, SHA-1, SHA-2, SHA3-256, CRC32) |
| Expected checksum | Hex (any case) or Base64, whatever Output is set to. Compared with every digest. A whole sha256sum line (checksum then file name) also works. Text. Accepts {{variables}}. |  |

### bcrypt hash and verify

Search name: `bcrypt-hash` · runs on the device · press Run

bcrypt is a slow, salted password hash used by most web frameworks to store passwords. Make a hash to seed a users table, or paste an existing hash and check whether a password matches it, for example to find out why a login fails.

1. Type the password.
2. To make a hash, choose the cost and press Run. Every run gives a different hash because the salt is random; all of them verify.
3. To check a password, switch Action to Verify, paste the hash and press Run.

Example:

```
in:  correct horse battery staple (cost 10)
out: $2b$10$… (60 characters)
```

- The cost is a power of two: each step doubles the time. 10 to 12 is usual for logins today.
- bcrypt reads only the first 72 bytes of a password; anything after that is ignored. Long passphrases in other scripts reach 72 bytes sooner, because UTF-8 uses several bytes per letter.
- Hashes starting $2a$, $2b$ and $2y$ (PHP) are the same algorithm and all verify here. New hashes are written with $2b$.
- The password is hashed on this device with WebAssembly.

Input:

- Password: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Action | One of: Make a hash, Verify a password | Make a hash |
| Cost (rounds as a power of 2) | Each step doubles the time. 12 takes a few hundred milliseconds. Number, from 4 to 16 | 10 |
| bcrypt hash | Text. Accepts {{variables}}. |  |

### Argon2 hash and verify

Search name: `argon2-hash` · runs on the device · press Run

Argon2 is the password hash recommended by OWASP for new systems. It uses a set amount of memory for every guess, which slows down attacks with graphics cards. Make an encoded hash, or paste one and check a password against it.

1. Type the password.
2. To make a hash, keep the defaults (Argon2id, 19 MiB, 2 passes, 1 lane) or adjust them, and press Run.
3. To check a password, switch Action to Verify and paste the hash that starts with $argon2.

Example:

```
in:  correct horse battery staple
out: $argon2id$v=19$m=19456,t=2,p=1$<random salt>$<hash>
```

The defaults follow the OWASP minimum (19 MiB, 2 passes). The salt is new each time, so the hash differs on every run.

- The output is the standard encoded form ($argon2id$v=19$m=…,t=…,p=…$salt$hash) that libraries such as argon2-cffi, libsodium and the PHP password functions read.
- Verifying reads the settings from the hash itself, so the memory, passes and lanes options do not apply.
- A random 16-byte salt is made for every hash. The password is hashed on this device with WebAssembly.

Input:

- Password: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Action | One of: Make a hash, Verify a password | Make a hash |
| Variant | One of: Argon2id (recommended), Argon2i, Argon2d | Argon2id (recommended) |
| Memory | 19456 KiB (19 MiB) is the OWASP minimum for Argon2id with 2 passes. Number, from 8 (KiB) | 19456 KiB |
| Passes (t) | Number, from 1 to 100 | 2 |
| Lanes (p) | Number, from 1 to 16 | 1 |
| Hash length | Number, from 4 to 128 (bytes) | 32 bytes |
| Argon2 hash | Text. Accepts {{variables}}. |  |

## ID and Card Checker

Check card numbers (Luhn and network) and national ID numbers from many countries, and mask card, account and ID numbers so only the last digits show.

### Check card numbers

Search name: `card-number-checker` · runs on the device · updates as you type

Checks payment card numbers: the Luhn check digit, the card network from the first digits (Visa, Mastercard, American Express, RuPay, Discover, JCB, UnionPay, Diners Club, Mir, Maestro, Verve) and whether the length suits that network. Use it to catch typing mistakes before a number goes into a form or a file.

1. Paste card numbers, one per line. Spaces and dashes are fine.
2. Read the Valid column; the Problem column says what is wrong.

Example:

```
in:  4111 1111 1111 1111
out: Visa, 16 digits, Luhn passes: valid. Shown as 411111••••••1111.
```

- A valid number is one that could exist. It does not mean the card is real, active or has funds: only the issuer can say that.
- Numbers are shown with the first 6 and last 4 digits, the most PCI DSS allows on screen, unless "Show full numbers" is on.
- Networks are told apart by their published number ranges. Co-branded cards (RuPay with JCB, Discover with UnionPay) are named after the range they fall in.
- Nothing is uploaded or stored.

Input:

- Card numbers, one per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Show full numbers | On or off | Off |

### Check national ID numbers

Search name: `national-id-checker` · runs on the device · updates as you type

Checks national ID and tax numbers from 28 countries against their published rules: the check digit where one is published, and the exact format otherwise. Leave the type on "Any country" to find which formats a number fits, or pick one to see why a number fails.

1. Paste numbers, one per line. Spaces, dots and dashes are fine.
2. Pick the ID type, or leave "Any country".
3. The Formats tab lists every supported type, its rule and where the rule comes from.

Example:

```
in:  2341 2341 2346
out: India, Aadhaar number: valid (check digit verified). Shown masked as ••••••••2346.
```

- A valid number is one that could have been issued. It does not mean it was issued, or to whom.
- Some formats have no published check digit (US SSN and ITIN, UK National Insurance number, India PAN, South Korea since 2020, UAE): only the format is checked, so many mistyped numbers still look valid.
- With "Any country" a short number can fit several formats (9 digits can be a Canadian SIN and a Dutch BSN); each one it fits is listed.
- Left out because no public rule could be confirmed: Australia TFN and Medicare, Saudi national ID and Iqama, Nigeria NIN, Indonesia NIK, Philippines, passport numbers and driving licences.
- Numbers are shown masked unless "Show full numbers" is on. Nothing is uploaded or stored.

Input:

- ID numbers, one per line: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| ID type | One of: Any country (find the type), Argentina: CUIT / CUIL, Belgium: National register number, Brazil: CPF, Brazil: CNPJ (company number), Canada: Social Insurance Number (SIN), Chile: RUT / RUN, China: Resident identity card number, Finland: Personal identity code (HETU), France: Social security number (NIR), Germany: Tax ID (Steuer-ID), India: Aadhaar number, India: PAN (Permanent Account Number), Ireland: PPS number, Israel: Identity number (Teudat Zehut), Italy: Codice fiscale, Japan: Individual Number (My Number), Mexico: CURP, Netherlands: BSN (citizen service number), Norway: Fødselsnummer, Poland: PESEL, Portugal: NIF (tax number), Singapore: NRIC or FIN, South Africa: ID number, South Korea: Resident registration number, Spain: DNI, Spain: NIE (foreigner number), Sweden: Personnummer, Türkiye: T.C. Kimlik No, United Arab Emirates: Emirates ID number, United Kingdom: National Insurance number, United Kingdom: NHS number, United States: Social Security number (SSN), United States: Individual Taxpayer Identification Number (ITIN) | Any country (find the type) |
| Show full numbers | On or off | Off |

### Mask card, account and ID numbers

Search name: `mask-account-numbers` · runs on the device · updates as you type

Masks card numbers, IBANs, national ID numbers and other account numbers in a text so only the last few characters show, the way banks and UIDAI's masked Aadhaar show them: XXXX XXXX 2346. Use it before sharing statements, tickets or exports.

1. Paste the text or choose a file.
2. Choose a preset: the last 4, the first 6 and last 4 (cards), or your own counts.
3. Check the result: only numbers that pass their checks are masked, except under "Other long numbers".

Example:

```
in:  Card: 4111 1111 1111 1111, Aadhaar: 2341 2341 2346
out: Card: XXXX XXXX XXXX 1111, Aadhaar: XXXX XXXX 2346
```

- Spaces and dashes stay where they were, so a masked number keeps its familiar shape.
- Short values are never shown in full: at least half of the characters are always hidden.
- "Other long numbers" masks any run of 8 or more digits (account numbers, policy numbers). It does not check them, so dates written without separators and order numbers are masked too.
- For names, emails and phone numbers as well, use Redact private details. Nothing is uploaded.

Input:

- Text: text. Type, paste, drop a file or open one.
- Or a log or text file: one file (.log, .txt, .text, .out, .csv, .tsv, .json, .jsonl, .ndjson, .xml, .yaml, .yml, .env, .ini, .conf, .cfg, .properties, .md, .sql, .har, text/*). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Show | One of: The last 4 (masked Aadhaar, SSN, accounts), The first 6 and last 4 (cards, PCI DSS), The last 2, Nothing, My own counts | The last 4 (masked Aadhaar, SSN, accounts) |
| Keep first | Number, from 0 to 12 | 0 |
| Keep last | Number, from 0 to 12 | 4 |
| Mask character | Text. Accepts {{variables}}. | X |
| Card numbers | On or off | On |
| IBANs | On or off | On |
| National ID numbers | One of: None, All countries (distinctive formats), Argentina, Belgium, Brazil, Canada, Chile, China, Finland, France, Germany, India, Ireland, Israel, Italy, Japan, Mexico, Netherlands, Norway, Poland, Portugal, Singapore, South Africa, South Korea, Spain, Sweden, Türkiye, United Arab Emirates, United Kingdom, United States | All countries (distinctive formats) |
| Other long numbers | Any run of 8 or more digits, checked or not. On or off | Off |

## JWT

Decode, check, review and sign JSON Web Tokens on this device. The security review flags expired, unsigned and weakly signed tokens. Signatures are checked with a shared secret, a PEM key or certificate, a JWK, or a JWKS key set; HS, RS, PS, ES and EdDSA algorithms are supported.

### Decode

Search name: `jwt-decoder` · runs on the device · updates as you type

A JWT (JSON Web Token) is the long three-part string, separated by dots, that many sites and APIs use to prove who you are after sign-in. This decodes one so you can read what it claims (who it is for, when it expires) and, if you supply the key, checks whether its signature is genuine.

1. Paste the token. A leading "Bearer " and any line breaks are ignored.
2. Read Summary for the expiry status, algorithm and standard claims. Payload and Header show the full JSON.
3. To check the signature, enter the shared secret (for HS256, HS384, HS512) or paste the public key, certificate, JWK or JWKS (for RS, PS, ES and EdDSA).

Example:

```
in:  The sample token (signed with the sample secret)
out: Status     Valid, expires 2100-01-01
Signature  Not checked (add a secret or public key)
Algorithm  HS256
Subject    1234567890
```

Enter the sample secret shown under the Secret option to see "Signature is valid".

- Anyone can read a JWT: the contents are only Base64URL-encoded, not encrypted. Decoding one proves nothing about who made it. Only a valid signature does.
- Signature and Status are separate checks. A token can have a valid signature and still be expired; a server would reject it.
- Warnings point out risky tokens: alg "none" (unsigned), times given in milliseconds, or a header that supplies its own key.
- Encrypted tokens (JWE, five parts) cannot be read.
- The token and keys stay on this device. Even so, treat a live token like a password and avoid pasting production tokens into tools you do not control.
- Times are shown in UTC and in this device's local time.

Input:

- Token: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Secret (HS algorithms) | The sample token is signed with: change-this-secret-change-this-secret Text. Accepts {{variables}}. |  |
| Secret is Base64 | Turn on if the secret you were given is Base64 text that stands for raw bytes. Leave off to use the characters as typed. On or off | Off |
| Public key: PEM, certificate, JWK or JWKS | From a JWKS (the JSON served at /.well-known/jwks.json) the key matching the token's kid is used. Text. Accepts {{variables}}. |  |

### Security review

Search name: `jwt-inspect` · runs on the device · updates as you type

Opens up a JWT (JSON Web Token) and shows what is inside. A JWT is the long string, usually starting with "eyJ", that websites and APIs use to prove who you are after signing in. This tool decodes its contents, turns the dates into readable times, and lists anything expired, unsigned or risky. Use it to debug a login problem or to review how tokens are issued.

1. Paste the token. A leading "Bearer" or "Authorization:" is ignored.
2. Read the Claims tab: who issued the token, who it is for, and when it expires. A claim is one named fact inside the token.
3. Open Findings for problems, sorted from High to Info.
4. To check the signature, enter the shared secret (for HS256, HS384 or HS512 tokens) or the public key (for the others) in the options.

- Decoding is not verifying. Anyone can read a JWT and anyone can write one. Only a signature check with the right key shows that the token is genuine and unchanged, and without a key the tool says "Not checked".
- A JWT payload is encoded, not encrypted. Do not paste real production tokens into tools you do not trust; this one works entirely on this device.
- Expiry is judged against the clock of this device. A wrong clock gives a wrong verdict.
- A public key can be given in PEM form (the text block starting "-----BEGIN PUBLIC KEY-----"), as an X.509 certificate or as a JWK (a key written as JSON). Private keys are not needed and should not be pasted.
- The weak-secret test tries about 30 secrets from tutorials and defaults, such as "secret". Passing it does not mean the real secret is strong.
- Encrypted tokens (JWE, five parts separated by dots) show only their header. The contents cannot be read without the key and this tool does not decrypt them.
- The findings are general good-practice checks. Whether an issuer or audience is correct for your system is something only your system can decide.

Input:

- Token: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Secret or public key (optional) | Checks the signature on this device. Leave empty to only decode. It stays in memory with this tab and is not saved. Text. Accepts {{variables}}. |  |
| Test well-known weak secrets | For HMAC tokens, tries secrets such as "secret" and "password". On or off | On |

### Sign

Search name: `jwt-generator` · runs on the device · updates as you type

Creates a signed JWT (JSON Web Token) from a JSON payload, for testing an API or a login flow.

1. Write the payload as a JSON object, for example {"sub": "123", "role": "admin"}.
2. Choose the algorithm. HS256 uses one shared secret. The RS, PS, ES and EdDSA families need a private key, which you can make in Key and Secret Generators.
3. Set how long the token should last, then copy the token or the ready Authorization header from Details.

Example:

```
in:  {"sub": "1234567890", "name": "Ada Lovelace", "role": "admin"}  with HS256 and a secret
out: eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIi...
Expiry  Valid, expires in 59m 59s
```

iat and exp are added from the options; the Authorization header is shown ready to copy.

- The token is only accepted by a server that holds the same secret or the matching public key.
- iat (issued at) and exp (expiry) are added for you unless the payload already has them.
- For HS algorithms the secret should be at least as long as the hash: 32 bytes for HS256, 48 for HS384, 64 for HS512. Details shows whether yours is.
- The default secret is a public sample value. Replace it for anything real.
- A new token is made on every run because iat changes.

Input:

- Payload (JSON): text (json). Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Algorithm | HS: one shared secret signs and checks. RS, PS, ES and EdDSA: a private key signs and the public key checks. One of: HS256, HS384, HS512, RS256, RS384, RS512, PS256, PS384, PS512, ES256, ES384, ES512, EdDSA | HS256 |
| Secret | Text. Accepts {{variables}}. | change-this-secret-change-this-secret |
| Secret is Base64 | On or off | Off |
| Private key (PEM or JWK) | PKCS#8, PKCS#1 for RSA, or a private JWK. Make one in Key Generators. Text. Accepts {{variables}}. |  |
| Add issued-at (iat) | On or off | On |
| Expires after | 0 adds no expiry. An exp in the payload is kept. Number, from 0 (min) | 60 min |
| Key ID (kid) | Written into the header so a verifier with several keys knows which one to use. Text. Accepts {{variables}}. |  |

## Key and Secret Generators

Key pairs, RSA keys, SSH keys and random secrets, generated on this device.

### Key pair

Search name: `key-pair-generator` · runs on the device · updates as you type

Generates a public and private key pair. The private key is kept secret and used to sign or decrypt; the public key is shared so others can verify or encrypt. Use it for signing JWTs, API request signing or testing cryptography code.

1. Choose the algorithm. ECDSA P-256 and Ed25519 are modern choices for signing; RSA is the most widely supported.
2. Copy or download the private and public key. Each is given as PEM (the BEGIN ... END text block) and as JWK (a JSON form).
3. Press Cmd/Ctrl+Enter for a new pair.

- The key is made by this browser and never leaves this device. It is not saved: copy or download it before you leave or regenerate.
- The private key is not protected by a passphrase. Store it somewhere safe and never commit it to a repository.
- Formats are PKCS#8 for the private key and SPKI for the public key, which most libraries and OpenSSL read. For an SSH login key, use SSH key.
- ECDH and X25519 keys are for key agreement (two parties deriving a shared secret), not for signing.
- X25519 needs a recent browser. Where it is missing you get an error and can choose ECDH.

| Option | What it does | Default |
|---|---|---|
| Algorithm | One of: ECDSA (signing), Ed25519 (signing), RSA, ECDH (key agreement), X25519 (key agreement) | ECDSA (signing) |
| Curve | P-256 is the most widely supported and is what the ES256 JWT algorithm uses. P-384 and P-521 are larger. One of: P-256, P-384, P-521 | P-256 |
| Key size | One of: 2048 bits, 3072 bits, 4096 bits | 2048 bits |
| Use | What the key will be used for. It is recorded in the JWK. One of: Signing, Encryption | Signing |

### RSA key

Search name: `rsa-key-generator` · runs on the device · updates as you type

Generates an RSA key pair, the long-established public-key algorithm that almost every system accepts. Gives the keys as PEM, plus the public key in SSH and JWK form.

1. Choose the key size. 2048 bits is the accepted minimum; 3072 or 4096 gives more margin and is slower.
2. Choose the private key layout your software expects.
3. Copy or download the keys.

- The key is made by this browser and never leaves this device. It is not saved: copy or download it before you leave or regenerate.
- PKCS#8 begins "BEGIN PRIVATE KEY" and is the modern default. PKCS#1 begins "BEGIN RSA PRIVATE KEY" and is what older tools and some libraries want. The key itself is the same.
- The private key has no passphrase.
- 4096-bit keys can take several seconds to generate.

| Option | What it does | Default |
|---|---|---|
| Key size | One of: 2048 bits, 3072 bits, 4096 bits | 2048 bits |
| Private key layout | One of: PKCS#8 (BEGIN PRIVATE KEY), PKCS#1 (BEGIN RSA PRIVATE KEY) | PKCS#8 (BEGIN PRIVATE KEY) |
| Use | Only changes the usage recorded in the JWK. The PEM files are the same. One of: Signing, Encryption | Signing |

### SSH key

Search name: `ssh-key-generator` · runs on the device · updates as you type

Generates an SSH key pair in OpenSSH format, for logging in to servers and for Git hosting such as GitHub without a password. This does the same job as the ssh-keygen command.

1. Choose the type. Ed25519 is recommended unless the server is too old to accept it.
2. Set the comment, a label that helps you recognise the key later.
3. Save the private key as the file named in Details (for example ~/.ssh/id_ed25519) and restrict it with chmod 600.
4. Add the one-line public key to the server's ~/.ssh/authorized_keys file, or paste it into your Git host's SSH key settings.

- The key is made by this browser and never leaves this device. It is not saved: copy or download it before you leave or regenerate.
- The private key has no passphrase, so anyone who gets the file can use it. Add one after saving with: ssh-keygen -p -f ~/.ssh/id_ed25519
- Only ever share the public key (the .pub line). Never send or upload the private key.
- The same key is also given as PKCS#8 PEM for tools that do not read the OpenSSH format.

| Option | What it does | Default |
|---|---|---|
| Type | One of: Ed25519 (recommended), RSA, ECDSA | Ed25519 (recommended) |
| Key size | One of: 2048 bits, 3072 bits, 4096 bits | 4096 bits |
| Curve | One of: P-256, P-384, P-521 | P-256 |
| Comment | Usually your email or user@machine. Text. Accepts {{variables}}. | user@host |

### Secret

Search name: `secret-generator` · runs on the device · updates as you type

Generates random secrets for use as API keys, session or JWT signing secrets, and tokens. The values come from the system's cryptographic random source.

1. Choose the format the consuming system expects and the strength. 256 bits suits almost everything.
2. Optionally add a prefix, or turn on ".env lines" to get NAME=value lines ready for a config file.
3. Copy the secret and store it in a password manager or secret store.

- Nothing is stored. Once you leave or regenerate, the secret cannot be recovered.
- Strength is the amount of randomness, not the length of the text. The same 256 bits is 64 characters in hex and 43 or 44 in Base64 or letters and digits.
- Base32 is the format authenticator apps accept for two-factor (TOTP) secrets.
- The prefix adds no security. It only makes the key recognisable, as in sk_live_.

| Option | What it does | Default |
|---|---|---|
| Format | One of: Letters and digits (API key), Hex, Base64, Base64 URL-safe, Base32 (authenticator apps) | Letters and digits (API key) |
| Strength | One of: 128 bits (16 bytes), 192 bits (24 bytes), 256 bits (32 bytes), 384 bits (48 bytes), 512 bits (64 bytes) | 256 bits (32 bytes) |
| Prefix | Text. Accepts {{variables}}. |  |
| How many | Number, from 1 to 1000 | 1 |
| Write as .env lines | On or off | Off |
| Variable name | Text. Accepts {{variables}}. | API_SECRET |

## Password and Key Generators

Generate passwords, passphrases, PINs and random keys with the system secure random source. Nothing is stored or sent.

### Password

Search name: `password-generator` · runs on the device · updates as you type

Makes a random password from the kinds of character you allow, and shows how hard it would be to guess. Use it whenever a site asks you to create a password, ideally together with a password manager so you do not have to remember it.

1. Set the length. Longer is stronger; 16 to 20 characters is plenty for most accounts.
2. Turn off any kind of character the site does not accept, or list the symbols it does accept under "Only these symbols".
3. Copy the password. Press Cmd or Ctrl + Enter for a different one.

Example:

```
out: ZM_1^t4QZVg4Z3FI_zWm
Entropy 128.9 bits, Very strong
```

Random each time.

- Entropy, in bits, measures how many possibilities an attacker has to try. Each extra bit doubles the work. Around 80 bits or more is a sound choice for an important account.
- The time-to-guess rows are averages for four kinds of attack, from a login form that limits tries to a stolen database with weak protection. They assume the attacker knows your settings but not the password.
- Pronounceable passwords are built from syllables with digits and a symbol at the end, which makes them easier to read out and type but weaker than random characters of the same length. The result shows both figures; add length to compensate.
- The pattern rules (start with a letter, no repeats, no runs) exist for sites that demand them. They make a password very slightly weaker, not stronger.
- The randomness comes from the secure generator built into the browser or operating system, the same source used for encryption keys.
- Nothing is saved. Copy the result into a password manager straight away; it is gone when the tool runs again.

| Option | What it does | Default |
|---|---|---|
| Style | One of: Random characters (strongest per character), Pronounceable syllables (easier to say and type) | Random characters (strongest per character) |
| Length | Slider from 4 to 128  characters | 20  characters |
| Lower case (a-z) | On or off | On |
| Upper case (A-Z) | On or off | On |
| Digits (0-9) | On or off | On |
| Symbols (!@#$...) | On or off | On |
| Only these symbols | For sites that accept a short list of symbols. Leave empty for the full set. Text. Accepts {{variables}}. |  |
| Leave out look-alike characters | Skips I l 1 \| O 0 o S 5 B 8 Z 2 and quote marks. On or off | Off |
| Never use these characters | Type the characters one after another with no separator. Use it when a site rejects particular characters. Text. Accepts {{variables}}. |  |
| Include every chosen kind | Guarantees at least one character of each kind. On or off | On |
| Start with a letter | Some systems reject passwords that begin with a digit or symbol. On or off | Off |
| No character twice in a row | Rules out pairs such as "aa" or "77". The same character may still appear elsewhere in the password. On or off | Off |
| No runs such as abc or 123 | Rules out three neighbouring letters or digits in a row, forwards or backwards, such as abc, cba or 321. On or off | Off |
| How many | More than one gives a list, one per line, that can be downloaded as a text file. Number, from 1 to 1000 | 1 |

### Passphrase

Search name: `passphrase-generator` · runs on the device · updates as you type

Makes a passphrase: several unrelated random words in a row, joined by hyphens or spaces. A passphrase is as strong as a random password but far easier to remember and type. Use it for the few secrets you must keep in your head, such as a password manager or a computer login.

1. Choose the number of words. Six is a good default; use more for something that must stay safe for many years.
2. Pick what goes between the words.
3. If the site insists on a capital, digit or symbol, turn on the matching option.
4. Copy the passphrase. Press Cmd or Ctrl + Enter for a different one.

Example:

```
out: cider-crew-roll-parcel-absorb-tell
Entropy 67.6 bits, Good
```

Random each time: six words from a list of 7,776.

- The strength comes from the words being picked at random, not from the words themselves. Do not swap words for ones you like better, and do not make up your own phrase: both are much easier to guess.
- Entropy, in bits, measures how many possibilities an attacker has to try. Each extra bit doubles the work. Around 80 bits or more is a sound choice for an important account.
- The words are common English words of 3 to 9 letters. Narrowing the word length shrinks the list, and each word then adds less strength. The tool refuses to run with fewer than 256 usable words.
- A digit or symbol is added to the end of one randomly chosen word. It adds little strength and is there to satisfy site rules.
- Nothing is saved. Copy the result into a password manager straight away; it is gone when the tool runs again.

| Option | What it does | Default |
|---|---|---|
| Words | Slider from 3 to 12 | 6 |
| Between words | One of: Hyphen, Space, Dot, Underscore, Nothing | Hyphen |
| Capitalise each word | On or off | Off |
| Add a digit to one word | For sites that insist on a number. On or off | Off |
| Add a symbol to one word | For sites that insist on a symbol. On or off | Off |
| Shortest word | Number, from 3 to 9 (letters) | 3 letters |
| Longest word | Shorter words are quicker to type but leave a smaller list, so each word adds fewer bits. The entropy shown accounts for this. Number, from 3 to 9 (letters) | 9 letters |
| Never use these words | Takes whole words out of the list, for example ones you find hard to spell. Text. Accepts {{variables}}. |  |
| How many | More than one gives a list, one per line, that can be downloaded as a text file. Number, from 1 to 1000 | 1 |

### PIN

Search name: `pin-generator` · runs on the device · updates as you type

Makes a random PIN, a short code made only of digits, for a phone lock, a bank card, a door code or a voicemail box. A random PIN avoids the birthdays and patterns that people choose and thieves try first.

Example:

```
out: 347415
1,000,000 possible PINs (19.9 bits)
```

Random each time; easily guessed PINs such as 123456 are skipped when that option is on.

- A PIN is short, so it is only safe where wrong guesses are limited, for example a card that locks after three tries. Never use a PIN where unlimited guessing is possible; use a password or passphrase there.
- With "Skip easy-to-guess PINs" on, the tool rejects one digit repeated (0000), straight runs up or down (1234, 9876), repeated halves (1212, 123123), four-digit codes that read the same backwards (1221) and four-digit years from 1930 to 2039.
- "Possible PINs" counts every code of that length, including the easy ones that were skipped.
- Nothing is saved. Memorise the PIN or store it in a password manager; it is gone when the tool runs again.

| Option | What it does | Default |
|---|---|---|
| Digits | Slider from 3 to 16 | 6 |
| Skip easy-to-guess PINs | Avoids repeated digits, runs such as 1234, repeated pairs and years. On or off | On |
| How many | More than one gives a list, one per line, that can be downloaded as a text file. Number, from 1 to 1000 | 1 |

### Random hex

Search name: `random-hex` · runs on the device · updates as you type

Makes random data and writes it in hexadecimal, the digits 0 to 9 and letters a to f, two characters for each byte. Developers use it for encryption keys, salts, API tokens and session secrets in configuration files.

- The text is twice as long as the number of bytes: 32 bytes give 64 characters and 256 bits of randomness.
- Common sizes: 16 bytes for a salt or an AES-128 key, 32 bytes for an AES-256 key or a signing secret.
- "Start with 0x" is ignored when the bytes are grouped with spaces or colons.
- The bytes come from the secure generator built into the browser or operating system. Nothing is saved, so copy the value before running again.

| Option | What it does | Default |
|---|---|---|
| Bytes | 16 bytes = 128 bits, 32 bytes = 256 bits. Number, from 1 to 4096 | 32 |
| Upper case | On or off | Off |
| Start with 0x | On or off | Off |
| Group | Puts a space or colon between each byte, as in "3f 9a 1c" or "3f:9a:1c". One of: None, Spaces, Colons | None |
| How many | More than one gives a list, one per line, that can be downloaded as a text file. Number, from 1 to 1000 | 1 |

### Random Base64

Search name: `random-base64` · runs on the device · updates as you type

Makes random data and writes it as Base64, a compact way of writing bytes with letters, digits and two symbols. Developers use it for secrets and API keys in configuration files, where it is about a third shorter than hexadecimal.

- When making one value, the same bytes are shown three ways: Base64, Base64URL and hex. Use whichever form your software asks for.
- Base64URL replaces + and / with - and _ and drops the = padding, so the value is safe in web addresses and file names.
- When making several, each line is a different random value in the single format you choose.
- 32 bytes give a 256-bit secret, written as 44 Base64 characters.
- The bytes come from the secure generator built into the browser or operating system. Nothing is saved, so copy the value before running again.

| Option | What it does | Default |
|---|---|---|
| Bytes | 32 bytes gives a 256-bit secret. Number, from 1 to 4096 | 32 |
| Format when making several | One of: Base64, Base64URL, Hex | Base64 |
| How many | More than one gives a list, one per line, that can be downloaded as a text file. Number, from 1 to 1000 | 1 |

## Photo Metadata

See the hidden data inside a photo, such as camera, date and GPS location, edit or remove chosen parts, and save a clean copy. Removal is lossless: the picture itself is copied byte for byte, never re-encoded.

### View and edit metadata

Search name: `exif-viewer` · runs on the device · updates as you type

Shows the hidden information stored inside a photo file, known as metadata or EXIF: the camera or phone that took it, the date and time, the camera settings and often the exact GPS location. Use it to check what a photo gives away before you share it, or to correct the author, copyright, description or date.

1. Drop or choose a photo. The Summary tab shows the main facts, with the location first if one is stored.
2. Open All tags for every stored value, or JSON for the same data in a form programs can read.
3. To change the file, type group names under "Remove these groups" or fill in any of the "Set" options. A new "Edited copy" tab appears with the changed file and a list of what changed.

- Viewing works for JPEG, PNG, WebP, TIFF, HEIC and AVIF. Editing works for JPEG, PNG and WebP only.
- Edits never touch the picture itself. Only the metadata blocks are rewritten, so there is no loss of quality. Your original file is not changed; you download a copy.
- Groups you can remove: gps, camera, dates, author, software, thumbnail, xmp, iptc, comments, profile. Separate them with commas or spaces.
- The same fact is often stored in more than one place. Removing "gps" clears the EXIF location, but a copy can remain in XMP, so add "xmp" as well, or use Remove metadata for a full clean.
- The "Set" options write EXIF tags. If the file also has XMP or IPTC with an older author or description, some programs keep showing that one.
- Write the date as YYYY-MM-DD HH:MM. It is stored as typed, with no time zone.
- Many photos hold a small embedded thumbnail. After cropping or editing in some apps, it can still show the original picture. It is shown in its own tab when present.
- The map links open a website in your browser and send it the coordinates. Nothing is sent unless you open a link.
- Messaging apps and social networks often remove metadata when you post, but email, cloud links and file transfers usually do not.

Input:

- Photo: one file (image/jpeg, image/png, image/webp, image/tiff, image/heic, image/heif, image/avif, .jpg, .jpeg, .png, .webp, .tif, .tiff, .heic, .heif, .avif). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Remove these groups | Any of: gps, camera, dates, author, software, thumbnail, xmp, iptc, comments, profile. The result appears in the "Edited copy" tab. Text. Accepts {{variables}}. |  |
| Set author | Written to the EXIF Artist tag. An empty box keeps the present value; to delete it, remove the author group. Text. Accepts {{variables}}. |  |
| Set copyright | Text. Accepts {{variables}}. |  |
| Set description | Text. Accepts {{variables}}. |  |
| Set date taken | Replaces the original, digitised and last-modified dates, for example 2026-03-05 14:30. Leave empty to keep them. Text. Accepts {{variables}}. |  |

### Remove metadata

Search name: `exif-remover` · runs on the device · updates as you type

Makes a copy of a photo with the hidden information taken out: GPS location, camera and phone details, dates, author names and editing history. Use it before posting or sending a photo when you do not want to reveal where, when or with what it was taken.

1. Drop or choose a JPEG, PNG or WebP photo.
2. Leave Remove on Everything, or choose "Only what I choose" and tick the groups to take out.
3. Download the file from the Clean image tab. The Report tab confirms what was removed and re-checks the clean copy.

- The picture is not re-compressed. The metadata blocks are cut out and the image data is copied byte for byte, so quality and dimensions are identical.
- With Everything, two things are kept on purpose: the colour profile, so colours do not shift, and the orientation tag of a sideways photo, so it still displays upright. Turn on "Also remove the colour profile" to drop the first.
- With "Only what I choose", only GPS location is ticked to start with. XMP and IPTC blocks are left in unless you tick them, and they often repeat the location, dates and author. The Report says when a location is still present.
- Only metadata is removed. Anything visible in the picture (faces, street signs, number plates, a screen) is still there.
- HEIC, TIFF and AVIF photos cannot be cleaned here. Convert them to JPEG first, or view them with View and edit metadata.
- Your original file is not changed. The clean copy has "-clean" added to its name.

Input:

- Photo: one file (image/jpeg, image/png, image/webp, .jpg, .jpeg, .png, .webp). Drop, browse or paste.

| Option | What it does | Default |
|---|---|---|
| Remove | Everything is the safe choice for sharing. Choosing lets you keep, for example, the date and copyright while removing the location. One of: Everything, Only what I choose | Everything |
| GPS location | On or off | On |
| Camera, lens and serial numbers | On or off | Off |
| Dates and times | On or off | Off |
| Author, owner and copyright | On or off | Off |
| Software and device name | On or off | Off |
| Embedded thumbnail | On or off | Off |
| XMP | XMP often repeats the location, dates and author, and holds editing history. On or off | Off |
| IPTC and Photoshop data | IPTC is the caption, keyword, credit and contact information used by news agencies and photo libraries. On or off | Off |
| Comments and text chunks | Free text stored in the file, such as a JPEG comment or the text entries of a PNG. Programs often write their name or settings here. On or off | Off |
| Also remove the colour profile | Off keeps colours exactly as they were. A profile can name the device or software that made it. On or off | Off |
| Remove data after the image end | Embedded previews, motion-photo video and anything appended to the file. These can carry their own metadata. On or off | On |

## SAML Decoder

Decode a SAML response or request (Base64, URL-encoded or deflated) into readable XML, with the issuer, subject, audience, validity window and attributes picked out. Runs on this device.

Search name: `saml-decoder` · runs on the device · updates as you type

Turns the SAMLResponse (or SAMLRequest) an identity provider sends during single sign-on into readable XML, and lists what usually breaks a login: who issued it, the status, the user (NameID), the audience, the time window and the attributes. Assertions hold personal data, so they are decoded on this device instead of on a website.

1. Copy the SAMLResponse value from your browser's developer tools (Network tab, the POST to your app's ACS URL) or from a SAML tracer extension. A whole URL or form body with SAMLResponse= in it works too.
2. Paste it. The summary and the XML update as you paste.
3. Check Validity first: an expired or not-yet-valid assertion is the most common cause of a failed login, often from clock skew.

- Base64 (HTTP-POST binding), deflated Base64 (HTTP-Redirect binding), URL-encoded values and raw XML are all recognised.
- Signatures are detected but not verified: that needs the identity provider's certificate. The certificate in the message is listed so you can compare it with the one your app trusts.
- An EncryptedAssertion cannot be read without the service provider's private key, so only the outer response is shown.
- Validity is judged against this device's clock, with the clock-skew allowance you set.

Input:

- SAMLResponse, SAMLRequest or XML: text. Type, paste, drop a file or open one.

| Option | What it does | Default |
|---|---|---|
| Clock skew allowed | Many service providers accept a few minutes of difference between clocks. Number, from 0 to 3600 (s) | 0 s |
| Pretty-print the XML | On or off | On |

## SSL Certificate Generator

Create certificates in the browser: self-signed, a local CA with certificates signed by it, signing with an existing CA, or a CSR. RSA, ECDSA and Ed25519 keys, subject alternative names, key usage, PEM, DER, encrypted keys and PKCS#12, plus a decoder for certificates and CSRs. Keys never leave the device and are not stored.

Makes TLS certificates and their private keys for development and internal use, for example to serve https://localhost. It can also create a CSR (certificate signing request: the file you send to a certificate authority to get a certificate) and decode an existing certificate or CSR to show what is in it.

1. On Generate, pick what to create. Self-signed: one certificate that vouches for itself. Local CA + certificate: a private certificate authority (CA) and a certificate signed by it. Sign with an existing CA: paste the CA certificate and its private key, and optionally a CSR to sign. Signing request (CSR) only: a key and a request, no certificate.
2. Enter the common name and the subject alternative names (SANs): every host name, wildcard or IP address the certificate must be valid for, one per line.
3. Choose the key type, the validity and the purpose (TLS server, client, code signing, e-mail, CA or custom), then choose Generate.
4. In Output, open each item (certificate, private key, public key, CA files, full chain, details) and copy or download it, or use Download all (.zip). A passphrase adds an encrypted copy of the key; a .pfx password enables the .pfx download (PKCS#12: one password-protected file holding the key and the certificates).
5. To inspect a file, switch to Decode and paste PEM text or open a .pem, .crt, .cer, .der or .csr file. Several PEM blocks can be pasted at once.

- Browsers and operating systems do not trust these certificates on their own. A self-signed certificate shows a warning until it is added to the trust store. With a local CA, install ca.crt in the trust store once; certificates signed by that CA are then accepted. Certificates made here are not suitable for public websites.
- Browsers match the subject alternative names only and ignore the common name. Leave "Add the common name to the alternative names" on unless you list the names yourself.
- Browsers reject TLS server certificates valid for more than 398 days; the default is 397. Browsers also do not accept Ed25519 keys for HTTPS: use ECDSA P-256 or RSA for web servers.
- Private keys and passphrases are never saved: not with the tab, not in a collection, not on disk. Only the form fields are remembered. Download the keys before closing the tab or generating again.
- Whoever holds ca.key can issue certificates your machine trusts. Keep it private and do not share it.
- With a passphrase set, Download all leaves the unencrypted keys out of the archive and includes only the encrypted one.
- Signing with an existing CA supports RSA, ECDSA P-256 and P-384, and Ed25519 CA keys. The pasted certificate must be a CA certificate and the key must belong to it. When a CSR is given, the subject and public key come from the CSR and no new key is made.
- The .pfx file uses 3DES encryption so that Windows, macOS, Java and OpenSSL can all open it. Decode needs no private key and rejects one if pasted.

## TOTP Authenticator Codes

Create a two-factor secret, see the current code and its countdown, and get the QR code for authenticator apps.

TOTP is the six-digit code, changing every 30 seconds, that authenticator apps such as Google Authenticator show for two-factor sign-in. This screen creates a TOTP secret, shows its current code with a countdown, and makes the QR code an authenticator app scans. Use it to build or test two-factor sign-in in your own software.

1. A new random secret is ready when the screen opens. Press "New secret" for another, or paste an existing Base32 secret.
2. Set the issuer (the service name) and the account. These are the labels the authenticator app will show.
3. Scan the QR code with an authenticator app, or copy the otpauth address or the secret into it.
4. To check that app and server agree, type the code from the app under "Check a code".
5. To load an existing setup, paste its otpauth:// address and press Load.

- The secret is as sensitive as a password: anyone who has it can produce valid codes. It is kept in memory only and is gone when this tab closes, so copy it if you need it.
- Do not paste the secret of a real account into any tool unless you have to. For real accounts, use a proper authenticator app.
- Codes depend on this device's clock. If codes are rejected, make sure date and time are set automatically.
- "Check a code" accepts the current code and the one just before or after it, the tolerance most servers allow.
- Leave Digits at 6, Period at 30 seconds and Algorithm at SHA-1 unless the service says otherwise. Many authenticator apps ignore other settings.
- Only time-based codes (TOTP) are supported, not counter-based ones (HOTP).

Also found by searching for: TOTP generator (`totp-generator`).
