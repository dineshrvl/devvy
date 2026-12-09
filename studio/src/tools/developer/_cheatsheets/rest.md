---
lang: plaintext
docs: RFC 9457 problem details | https://www.rfc-editor.org/rfc/rfc9457
docs: OpenAPI specification | https://spec.openapis.org/oas/latest.html
---
Conventions most JSON APIs follow. Use the API Client to send these requests and OpenAPI tools to test them.

## Resources and URLs

### Resource-oriented URLs
Nouns in the plural, nesting only for ownership, verbs only for actions that are not CRUD.
```
GET    /users                 list
POST   /users                 create
GET    /users/42              read one
PATCH  /users/42              update some fields
PUT    /users/42              replace
DELETE /users/42              delete
GET    /users/42/orders       a user's orders
POST   /orders/7/cancel       an action
```

### Query parameters
```
GET /orders?status=paid&customer_id=42
GET /orders?sort=-created_at,total          # - for descending
GET /orders?fields=id,total,status          # sparse fields
GET /orders?created_after=2026-01-01T00:00:00Z
GET /products?q=mug&category=kitchen
```

## Status codes to return

### Success
```
200 OK              GET, PATCH or PUT with a body
201 Created         POST that created something; add a Location header
202 Accepted        queued for background processing; return a status URL
204 No Content      DELETE, or an update with nothing to return
```

### Client errors
```
400 Bad Request             malformed JSON or parameters
401 Unauthorized            missing or invalid credentials
403 Forbidden               authenticated, but not allowed
404 Not Found               no such resource (or hidden from this user)
405 Method Not Allowed      add an Allow header
409 Conflict                duplicate, or version conflict
412 Precondition Failed     If-Match did not match (optimistic locking)
415 Unsupported Media Type  wrong Content-Type
422 Unprocessable Content   valid JSON that fails validation
429 Too Many Requests       add Retry-After
```

### Server errors
```
500 Internal Server Error   a bug: log it, do not leak details
502 Bad Gateway             an upstream service failed
503 Service Unavailable     overloaded or in maintenance; add Retry-After
504 Gateway Timeout         an upstream service was too slow
```

## Payloads

### Errors as problem details (RFC 9457)
```json
HTTP/1.1 422 Unprocessable Content
Content-Type: application/problem+json

{
  "type": "https://api.example.com/problems/validation",
  "title": "Your request is not valid",
  "status": 422,
  "detail": "2 fields have errors",
  "instance": "/orders",
  "errors": [
    { "pointer": "/email", "detail": "must be a valid email" },
    { "pointer": "/qty", "detail": "must be at least 1" }
  ]
}
```

### Cursor pagination
Stable under inserts, unlike page numbers; return the next cursor and a link.
```json
GET /orders?limit=50&cursor=eyJpZCI6MTAwfQ

{
  "data": [ { "id": 101, "total": 30 } ],
  "next_cursor": "eyJpZCI6MTUwfQ",
  "has_more": true
}
Link: </orders?limit=50&cursor=eyJpZCI6MTUwfQ>; rel="next"
```

### Offset pagination
```
GET /orders?page=3&per_page=50
X-Total-Count: 1234
Link: </orders?page=4&per_page=50>; rel="next", </orders?page=25&per_page=50>; rel="last"
```

### JSON naming and formats
```json
{
  "id": "ord_8f2k1",
  "created_at": "2026-03-14T09:30:00Z",
  "amount": { "value": "19.99", "currency": "EUR" },
  "status": "paid",
  "customer": { "id": "cus_42", "name": "Ada" },
  "tags": []
}
```

## Reliability

### Idempotency keys for safe retries
```
POST /payments
Idempotency-Key: 4f1c2a5e-0b6d-4c1f-9a3e-8d2b7c6e5f10
Content-Type: application/json

{"amount": "19.99", "currency": "EUR"}
```

### Optimistic locking with ETag
```
GET /documents/9            -> ETag: "v7"
PATCH /documents/9
If-Match: "v7"              -> 412 Precondition Failed if someone saved v8 first
```

### Long-running operations
```
POST /exports            -> 202 Accepted, Location: /exports/55
GET  /exports/55         -> 200 {"status": "running", "progress": 0.4}
GET  /exports/55         -> 303 See Other, Location: /files/export-55.csv
```

### Versioning
```
GET /v2/orders                          # in the path (most common)
Accept: application/vnd.example.v2+json  # in a media type
Deprecation: @1767225600                 # announce removal
Sunset: Wed, 30 Sep 2026 00:00:00 GMT
```

## Security

### Authentication patterns
```
Authorization: Bearer <OAuth 2.0 access token or JWT>
X-API-Key: <server-to-server key>
# Webhooks: sign the body with HMAC-SHA256 and send the signature and a timestamp
X-Signature: t=1767225600,v1=5257a869e7ecebeda32affa62cdca3fa51cad7e77a0e56ff536d0ce8e108d8bd
```

### Checklist
```
HTTPS only; HSTS
Authorise every object, not just every route (check the owner of /orders/42)
Validate input against a schema; cap sizes and page lengths
Rate limit per key and per IP; return 429 with Retry-After
Never put secrets or tokens in URLs (they end up in logs)
Return the same 404 for "missing" and "not yours"
Log a request id and return it: X-Request-Id
```
