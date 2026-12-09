---
lang: plaintext
docs: MDN HTTP | https://developer.mozilla.org/en-US/docs/Web/HTTP
docs: RFC 9110 HTTP semantics | https://www.rfc-editor.org/rfc/rfc9110
---
HTTP methods, status codes and headers. Every status code and the common headers are listed below the everyday recipes; search finds them by number or name.

## Messages

### A request and a response
```
POST /api/orders?notify=true HTTP/1.1
Host: api.example.com
Content-Type: application/json
Authorization: Bearer eyJhbGciOi...
Accept: application/json

{"item": "mug", "qty": 2}

HTTP/1.1 201 Created
Location: /api/orders/42
Content-Type: application/json
ETag: "a1b2c3"

{"id": 42, "status": "pending"}
```

### Methods
```
GET     read; safe and idempotent; no body
HEAD    like GET, headers only
POST    create or run an action; not idempotent
PUT     replace the whole resource; idempotent
PATCH   change part of a resource
DELETE  remove; idempotent
OPTIONS ask what is allowed (CORS preflight)
```

## Recipes

### Caching static assets and HTML
Fingerprinted files (app.3f9a.js) can be cached for a year; HTML should be revalidated.
```
Cache-Control: public, max-age=31536000, immutable      # /assets/app.3f9a.js
Cache-Control: no-cache                                 # index.html: revalidate every time
Cache-Control: no-store                                 # never store (private data)
Cache-Control: private, max-age=60                      # browser only, not CDNs
Cache-Control: max-age=60, stale-while-revalidate=300
```

### Conditional requests (ETag)
```
GET /api/report HTTP/1.1
If-None-Match: "a1b2c3"

HTTP/1.1 304 Not Modified
ETag: "a1b2c3"
```

### CORS response headers
A preflight (OPTIONS) is sent for non-simple requests, such as JSON bodies or an Authorization header.
```
Access-Control-Allow-Origin: https://app.example.com
Access-Control-Allow-Methods: GET, POST, PUT, DELETE
Access-Control-Allow-Headers: Content-Type, Authorization
Access-Control-Allow-Credentials: true
Access-Control-Max-Age: 86400
Vary: Origin
```

### Security headers
```
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
Content-Security-Policy: default-src 'self'; img-src 'self' data:; frame-ancestors 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=()
Cross-Origin-Opener-Policy: same-origin
```

### Cookies
```
Set-Cookie: session=abc123; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=3600
Set-Cookie: __Host-csrf=xyz; Path=/; Secure; SameSite=Strict
Set-Cookie: session=; Path=/; Max-Age=0          # delete
```

### Authentication
```
Authorization: Bearer <access token>
Authorization: Basic dXNlcjpwYXNzd29yZA==        # base64("user:password")
WWW-Authenticate: Bearer realm="api", error="invalid_token"
X-API-Key: <key>                                  # a common custom header
```

### Redirects
301 and 308 are permanent; 302, 303 and 307 are temporary. 307 and 308 keep the method and body.
```
HTTP/1.1 308 Permanent Redirect
Location: https://example.com/new-path

HTTP/1.1 303 See Other
Location: /orders/42                              # after a POST: GET this page
```

### Rate limiting
```
HTTP/1.1 429 Too Many Requests
Retry-After: 30
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 30
```

### Downloads and ranges
```
Content-Disposition: attachment; filename="report.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf
Range: bytes=0-1023
HTTP/1.1 206 Partial Content
Content-Range: bytes 0-1023/146515
```

### Compression and negotiation
```
Accept-Encoding: gzip, br, zstd
Content-Encoding: br
Vary: Accept-Encoding
Accept-Language: en-GB, en;q=0.8, fr;q=0.5
```
