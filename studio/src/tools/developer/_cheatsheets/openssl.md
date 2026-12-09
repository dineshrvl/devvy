---
lang: shell
docs: OpenSSL commands | https://docs.openssl.org/3.0/man1/
---
OpenSSL 3.x. Commands are for copying. The SSL Certificate Generator and Key Generators make keys and certificates on this device without a terminal.

## Keys

### Create private keys
```
openssl genpkey -algorithm ed25519 -out ed25519.key
openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out ec.key
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out rsa.key
openssl pkey -in rsa.key -pubout -out rsa.pub          # public key
openssl pkey -in rsa.key -aes256 -out rsa-protected.key   # add a passphrase
openssl pkey -in rsa.key -check -noout
```

## Certificates

### Certificate signing request (CSR)
```
openssl req -new -key ec.key -out app.csr -subj "/CN=app.example.com" \
  -addext "subjectAltName=DNS:app.example.com,DNS:www.app.example.com"
openssl req -in app.csr -noout -text
```

### Self-signed certificate in one command
```
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 365 \
  -keyout localhost.key -out localhost.crt -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
```

### A small CA and a signed certificate
```
openssl req -x509 -newkey rsa:4096 -nodes -days 3650 -keyout ca.key -out ca.crt -subj "/CN=Dev CA"
openssl req -new -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj "/CN=api.internal"
printf "subjectAltName=DNS:api.internal\nextendedKeyUsage=serverAuth\n" > ext.cnf
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 825 -sha256 -extfile ext.cnf -out server.crt
openssl verify -CAfile ca.crt server.crt
```

### Read a certificate
```
openssl x509 -in cert.pem -noout -text
openssl x509 -in cert.pem -noout -subject -issuer -dates -ext subjectAltName
openssl x509 -in cert.pem -noout -fingerprint -sha256
openssl x509 -in cert.pem -noout -checkend 2592000 && echo "valid for 30 more days"
```

### Does this key match this certificate?
```
openssl x509 -in cert.pem -noout -pubkey | openssl sha256
openssl pkey -in key.pem -pubout | openssl sha256          # the two hashes must match
```

## Convert formats

### PEM, DER and PKCS#12
```
openssl x509 -in cert.pem -outform der -out cert.der
openssl x509 -in cert.der -inform der -out cert.pem
openssl pkcs12 -export -inkey key.pem -in cert.pem -certfile chain.pem -out bundle.p12
openssl pkcs12 -in bundle.p12 -nodes -out all.pem            # extract everything
openssl pkcs12 -in bundle.p12 -nocerts -nodes -out key.pem
openssl pkcs7 -in certs.p7b -print_certs -out certs.pem
```

## Test TLS servers

### Connect and inspect
```
openssl s_client -connect example.com:443 -servername example.com </dev/null
openssl s_client -connect example.com:443 -servername example.com </dev/null 2>/dev/null | openssl x509 -noout -dates -subject -issuer
openssl s_client -connect example.com:443 -showcerts </dev/null    # the whole chain
openssl s_client -connect mail.example.com:587 -starttls smtp
openssl s_client -connect example.com:443 -tls1_2                 # is TLS 1.2 accepted
openssl s_client -connect example.com:443 -alpn h2 </dev/null 2>/dev/null | grep ALPN
```

### Ciphers
```
openssl ciphers -v 'HIGH:!aNULL' | head
openssl s_client -connect example.com:443 -cipher ECDHE-RSA-AES128-GCM-SHA256 </dev/null
```

## Hashes, encoding and encryption

### Hashes and HMAC
```
openssl dgst -sha256 file.iso
echo -n "hello" | openssl dgst -sha256
echo -n "payload" | openssl dgst -sha256 -hmac "secret"
openssl dgst -sha256 -sign key.pem -out file.sig file.txt
openssl dgst -sha256 -verify pub.pem -signature file.sig file.txt
```

### Base64 and random bytes
```
openssl base64 -in file.bin -out file.b64
openssl base64 -d -in file.b64 -out file.bin
openssl rand -hex 32                # 256-bit secret as hex
openssl rand -base64 24
```

### Encrypt a file with a password
For files, prefer age or gpg; this is fine for quick jobs.
```
openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -in secret.txt -out secret.enc
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in secret.enc -out secret.txt
```

### Version and providers
```
openssl version -a
openssl list -providers
```
