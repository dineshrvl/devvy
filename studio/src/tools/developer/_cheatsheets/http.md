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

### Last-Modified revalidation
Used when the server has a modification time but no ETag.
```
HTTP/1.1 200 OK
Last-Modified: Sat, 14 Mar 2026 09:30:00 GMT
Cache-Control: no-cache

GET /feed.xml HTTP/1.1
If-Modified-Since: Sat, 14 Mar 2026 09:30:00 GMT

HTTP/1.1 304 Not Modified
```

### CDN and proxy cache headers
```
Cache-Control: public, max-age=60, s-maxage=600    # browsers 1 min, shared caches 10 min
Surrogate-Control: max-age=86400                   # some CDNs only (Fastly, Akamai)
CDN-Cache-Control: max-age=600                     # CDN-specific (Cloudflare and others)
Vary: Accept-Encoding, Accept-Language             # cache a separate copy per value
Age: 120                                           # seconds the response sat in a cache
X-Cache: HIT                                       # vendor header: was it served from cache
```

## Bodies and content types

### Content types you will send
```
Content-Type: application/json
Content-Type: application/x-www-form-urlencoded       # name=Ada&city=London
Content-Type: multipart/form-data; boundary=----x     # file uploads
Content-Type: application/x-ndjson                    # one JSON object per line (streaming, bulk APIs)
Content-Type: text/event-stream                       # server-sent events
Content-Type: application/problem+json                # error details (RFC 9457)
Content-Type: application/octet-stream                # raw bytes
Content-Type: text/csv; charset=utf-8
```

### Multipart upload on the wire
```
POST /upload HTTP/1.1
Content-Type: multipart/form-data; boundary=XyZ

--XyZ
Content-Disposition: form-data; name="note"

monthly report
--XyZ
Content-Disposition: form-data; name="file"; filename="data.csv"
Content-Type: text/csv

id,total
1,30
--XyZ--
```

### Server-sent events
One-way server push over a normal HTTP response; the browser reconnects and sends Last-Event-ID.
```
HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache

id: 41
event: order
data: {"id": 42, "status": "paid"}

retry: 5000
data: plain message

: comment line, often used as a keep-alive
```

### WebSocket upgrade
```
GET /ws HTTP/1.1
Host: api.example.com
Connection: Upgrade
Upgrade: websocket
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
Sec-WebSocket-Version: 13

HTTP/1.1 101 Switching Protocols
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=
```

### Chunked and streamed responses
```
HTTP/1.1 200 OK
Transfer-Encoding: chunked          # length unknown up front (HTTP/1.1 only; HTTP/2 streams frames)

19                                  # chunk size in hex (25 bytes)
{"row": 1, "total": 30.0}
0                                   # last chunk

```

## Proxies and tracing

### Forwarded client information
Trust these only when set by your own proxy or load balancer.
```
X-Forwarded-For: 203.0.113.5, 10.0.0.7        # client, then each proxy
X-Forwarded-Proto: https
X-Forwarded-Host: shop.example.com
X-Real-IP: 203.0.113.5                        # nginx convention
Forwarded: for=203.0.113.5;proto=https;host=shop.example.com   # standard form (RFC 7239)
```

### Request IDs and distributed tracing
```
X-Request-ID: 6f1c2e9b-1e8a-4d4c-9b6a-7180e5a3c201         # echo it back and log it
traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01   # W3C Trace Context
tracestate: vendor=opaque-value
baggage: tenant=acme,region=eu
```

### Gateway errors: which hop failed
```
502 Bad Gateway         the proxy got an invalid response: upstream crashed, closed the connection, wrong port or protocol
503 Service Unavailable no healthy upstream, or the app is overloaded or in maintenance (may send Retry-After)
504 Gateway Timeout     upstream did not answer within the proxy's timeout: slow query, deadlock, network drop
499 (nginx)            the client closed the connection before the response
Check the proxy's error log first: it names the upstream address and the reason.
```

## Connections and versions

### HTTP/1.1, HTTP/2 and HTTP/3
```
HTTP/1.1  text, one request at a time per connection (keep-alive reuses it), browsers open ~6 per host
HTTP/2    binary frames, many streams on one TCP connection, header compression (HPACK); needs TLS in browsers
HTTP/3    HTTP/2 ideas over QUIC (UDP): no head-of-line blocking from lost packets, faster handshakes
Alt-Svc: h3=":443"; ma=86400                 # server advertises HTTP/3
```

### Keep-alive and timeouts
```
Connection: keep-alive
Keep-Alive: timeout=5, max=1000
Connection: close                            # close after this response
# Set the client's idle timeout shorter than the server's, or requests hit closed connections.
# Typical layers, each with its own timeouts: client -> CDN -> load balancer -> ingress -> app
```

### Which requests are safe to retry
```
Safe (no change):        GET, HEAD, OPTIONS
Idempotent (same result): GET, HEAD, OPTIONS, PUT, DELETE
Not idempotent:           POST, PATCH  -> retry only with an Idempotency-Key the server honours
Retry on:  connection errors, 408, 429 (after Retry-After), 502, 503, 504
Do not retry: other 4xx (the request is wrong), 501
Back off exponentially with jitter, and cap the attempts.
```

## curl

### Everyday requests
```
curl -sS https://api.example.com/users/42                           # quiet, but show errors
curl -i https://api.example.com/health                              # include response headers
curl -X POST https://api.example.com/orders \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $TOKEN" \
  -d '{"item":"mug","qty":2}'
curl --json '{"item":"mug"}' https://api.example.com/orders         # curl 7.82+: sets JSON headers
curl -F 'file=@report.csv' -F 'note=monthly' https://api.example.com/upload
curl -G https://api.example.com/search --data-urlencode 'q=red shoes' -d page=2
curl -u user:pass https://api.example.com/private                   # Basic auth
```

### Debug connections and timing
```
curl -v https://api.example.com/                                     # TLS handshake, request and response headers
curl -o /dev/null -s -w 'dns %{time_namelookup}s connect %{time_connect}s tls %{time_appconnect}s first-byte %{time_starttransfer}s total %{time_total}s code %{http_code}\n' https://example.com
curl --resolve api.example.com:443:10.0.0.5 https://api.example.com/   # force an IP, keep the host name
curl -k https://localhost:8443/                                      # skip certificate check (local testing only)
curl --http2 -I https://example.com   |   curl --http3 -I https://example.com
curl -L --max-redirs 5 http://example.com                            # follow redirects
curl --retry 3 --retry-all-errors --connect-timeout 5 --max-time 30 https://example.com
curl -x http://proxy:3128 https://example.com                        # through a proxy
```
