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

## Inspect certificates in depth

### Check expiry
-checkend takes seconds and exits 1 when the certificate expires within that time.
```
openssl x509 -in cert.pem -noout -enddate
openssl x509 -in cert.pem -noout -checkend 0 || echo "EXPIRED"
echo | openssl s_client -connect api.example.com:443 -servername api.example.com 2>/dev/null \
  | openssl x509 -noout -enddate
for h in api.example.com portal.example.com; do
  printf '%-25s ' "$h"
  echo | openssl s_client -connect "$h:443" -servername "$h" 2>/dev/null | openssl x509 -noout -enddate
done
```

### Read every certificate in a bundle
openssl x509 reads only the first certificate in a file.
```
openssl crl2pkcs7 -nocrl -certfile chain.pem | openssl pkcs7 -print_certs -noout
openssl storeutl -noout -text -certs chain.pem | grep -E 'Subject:|Issuer:|Not After'
awk '/BEGIN CERT/{n++} {print > ("cert" n ".pem")}' chain.pem   # split into files
grep -c 'BEGIN CERTIFICATE' chain.pem
```

### Fields people ask about
```
openssl x509 -in cert.pem -noout -serial
openssl x509 -in cert.pem -noout -ext subjectAltName,keyUsage,extendedKeyUsage,basicConstraints
openssl x509 -in cert.pem -noout -ocsp_uri
openssl x509 -in cert.pem -noout -text | grep -A1 'Authority Information Access'
openssl x509 -in cert.pem -noout -subject -nameopt RFC2253
openssl x509 -in cert.pem -noout -fingerprint -sha1    # Windows thumbprint style
```

### Is this file a key, a certificate or a CSR?
```
head -1 file.pem                  # -----BEGIN CERTIFICATE----- / PRIVATE KEY / CERTIFICATE REQUEST
openssl x509 -in file.der -inform der -noout -subject   # binary DER certificate
openssl pkcs12 -in file.pfx -info -noout                # PKCS#12 contents (asks for the password)
openssl asn1parse -in file.pem | head
```

## Chains and verification

### Verify a chain
Order in a server's chain file: leaf first, then intermediates; the root is not needed.
```
openssl verify -CAfile root.pem -untrusted intermediate.pem leaf.pem
openssl verify -CApath /etc/ssl/certs leaf.pem
openssl verify -purpose sslserver -verify_hostname api.example.com -CAfile ca.pem leaf.pem
cat leaf.pem intermediate.pem > fullchain.pem     # what nginx and most servers want
```

### Debug a server's chain
```
openssl s_client -connect api.example.com:443 -servername api.example.com -showcerts </dev/null 2>/dev/null \
  | grep -E '^ *[0-9] s:|^ *i:'                    # each certificate's subject and issuer
openssl s_client -connect api.example.com:443 -servername api.example.com -verify_return_error </dev/null
openssl s_client -connect api.example.com:443 -CAfile corp-root.pem </dev/null | grep 'Verify return code'
```
Verify return code 0 (ok) means the chain is good; 20 or 21 usually means a missing intermediate; 10 means expired.

### Mutual TLS (client certificates)
```
openssl s_client -connect mtls.example.com:443 -cert client.crt -key client.key -CAfile ca.pem
curl --cert client.crt --key client.key --cacert ca.pem https://mtls.example.com/
openssl s_server -accept 8443 -cert server.crt -key server.key -Verify 1 -CAfile ca.pem   # a test server
```

### OCSP and revocation
```
openssl s_client -connect api.example.com:443 -servername api.example.com -status </dev/null 2>/dev/null | grep -A3 'OCSP Response Status'
openssl ocsp -issuer intermediate.pem -cert leaf.pem -url "$(openssl x509 -in leaf.pem -noout -ocsp_uri)" -resp_text
openssl crl -in crl.pem -noout -text | head
```

## Requests and certificates in depth

### CSR from a config file
Handy when there are many SANs or a team template.
```
cat > csr.cnf <<'CNF'
[req]
prompt = no
distinguished_name = dn
req_extensions = ext
[dn]
CN = shop-api.internal.example.com
O  = Example Corp
C  = US
[ext]
subjectAltName = DNS:shop-api.internal.example.com, DNS:shop-api, IP:10.20.0.15
CNF
openssl req -new -newkey rsa:2048 -nodes -keyout shop-api.key -config csr.cnf -out shop-api.csr
openssl req -in shop-api.csr -noout -subject -ext subjectAltName
```

### CSR for an existing certificate (renewal)
```
openssl x509 -x509toreq -in old.crt -signkey old.key -copy_extensions copyall -out renew.csr
```

### Sign with your own CA and keep the SANs
```
openssl x509 -req -in app.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 397 -sha256 \
  -copy_extensions copy -out app.crt          # OpenSSL 3.0+
```

## Convert in depth

### PKCS#12 for Java keystores and Windows
OpenSSL 3 uses AES for PKCS#12 by default; add -legacy when an old Java or Windows cannot open the file.
```
openssl pkcs12 -export -inkey app.key -in app.crt -certfile chain.pem -name app -out app.p12
openssl pkcs12 -export -legacy -inkey app.key -in app.crt -out app-legacy.pfx
openssl pkcs12 -in app.p12 -clcerts -nokeys -out app.crt
openssl pkcs12 -in app.p12 -cacerts -nokeys -out chain.pem
openssl pkcs12 -in app.pfx -nocerts -noenc -out app.key     # -noenc replaces -nodes in OpenSSL 3
```

### Java keytool equivalents
```
keytool -importkeystore -srckeystore app.p12 -srcstoretype PKCS12 -destkeystore app.jks
keytool -list -v -keystore app.p12 -storetype PKCS12
keytool -importcert -alias corp-root -file corp-root.pem -keystore truststore.p12 -storetype PKCS12
keytool -importcert -alias corp-root -file corp-root.pem -cacerts      # the JDK's own trust store
```

### Key formats
```
openssl pkey -in key.pem -out key-pkcs8.pem            # to PKCS#8 (BEGIN PRIVATE KEY)
openssl rsa -in key.pem -traditional -out key-rsa.pem  # to PKCS#1 (BEGIN RSA PRIVATE KEY)
openssl pkey -in key.pem -outform der -out key.der
openssl pkey -in protected.key -out plain.key          # remove the passphrase (keep it safe)
```

## TLS testing in depth

### Protocols and what the server picked
```
for v in tls1 tls1_1 tls1_2 tls1_3; do
  echo -n "$v: "; openssl s_client -connect example.com:443 -servername example.com -$v </dev/null >/dev/null 2>&1 && echo yes || echo no
done
openssl s_client -connect example.com:443 -brief </dev/null       # protocol, cipher, peer
openssl s_client -connect example.com:443 -ciphersuites TLS_AES_256_GCM_SHA384 -tls1_3 </dev/null
```

### Through a proxy or to one backend
```
openssl s_client -connect 10.0.1.25:443 -servername api.example.com    # one node, right SNI
openssl s_client -proxy proxy.example.com:3128 -connect api.example.com:443 -servername api.example.com
openssl s_client -connect kafka-1:9093 -servername kafka-1 </dev/null  # Kafka TLS listener
```

### A quick HTTPS server for testing
```
openssl s_server -accept 8443 -cert localhost.crt -key localhost.key -www
curl --cacert localhost.crt https://localhost:8443/
```
