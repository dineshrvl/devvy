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

## Design recipes

### Filtering, sorting, field selection and search
```
GET /orders?status=paid&created_after=2026-03-01T00:00:00Z
GET /orders?status=paid,shipped                 # a list as comma-separated values
GET /orders?sort=-created_at,id                 # - for descending
GET /orders?fields=id,total,customer.name       # sparse fieldsets: smaller responses
GET /orders?q=mug                               # free-text search
GET /orders?expand=customer                     # embed a related resource
GET /orders?filter[total][gte]=100              # bracket style (JSON:API and others)
```

### Actions that are not CRUD
Model them as a sub-resource or a state change, not a verb in the path root.
```
POST /orders/42/cancel                -> 200 the updated order, or 409 if already shipped
POST /orders/42/refunds               -> 201 Location: /orders/42/refunds/7
PATCH /orders/42 {"status": "cancelled"}   # alternative: a state field the server validates
POST /reports:generate                # Google-style custom method
POST /orders/search                   # complex queries that do not fit a URL (body = query)
```

### Partial updates: Merge Patch vs JSON Patch
```
PATCH /users/42
Content-Type: application/merge-patch+json      # RFC 7396: send only changed fields; null deletes

{"email": "new@example.com", "nickname": null}

PATCH /users/42
Content-Type: application/json-patch+json       # RFC 6902: list of operations

[
  { "op": "replace", "path": "/email", "value": "new@example.com" },
  { "op": "add", "path": "/tags/-", "value": "beta" },
  { "op": "remove", "path": "/nickname" },
  { "op": "test", "path": "/version", "value": 7 }
]
```

### Bulk and batch operations
```
POST /orders/batch
[{ "item": "mug", "qty": 1 }, { "item": "", "qty": 0 }]

HTTP/1.1 207 Multi-Status
{
  "results": [
    { "index": 0, "status": 201, "id": "ord_91" },
    { "index": 1, "status": 422, "error": { "pointer": "/item", "detail": "is required" } }
  ]
}
# or: accept the whole batch or none (400/422 for all), and say which in the docs
```

### Which status code?
```
Created something                          201 + Location header
Accepted for later processing              202 + a status URL
Succeeded, nothing to return               204
Malformed JSON, wrong types                400
Missing or bad credentials                 401 + WWW-Authenticate
Logged in but not allowed                  403 (or 404 to hide that it exists)
Not found, or not visible to this caller   404
Method not supported on this URL           405 + Allow header
Duplicate, wrong state, version clash      409
If-Match did not match                     412
Payload too large                          413
Unsupported Content-Type                   415
Well-formed but fails business rules       422
Rate limited                               429 + Retry-After
Bug or unexpected failure                  500 (log it, return a request id)
Dependency down or overloaded              503 + Retry-After
```

## Webhooks

### Sending webhooks
```
POST https://customer.example.com/hooks/orders
Content-Type: application/json
Webhook-Id: msg_2Kx9f                           # unique per event: receivers de-duplicate on it
Webhook-Timestamp: 1773480600                   # reject if older than 5 minutes (replays)
Webhook-Signature: v1,K5oZfzN95Z9UVu1EsfQmfVNQhnkZ2pj9o9NDN/H/pI4=

{"type": "order.paid", "id": "evt_19", "created_at": "2026-03-14T09:30:00Z", "data": {"order_id": "ord_42"}}
# Retry with backoff for ~3 days on non-2xx; let receivers replay missed events from an API
```

### Verifying a signature (receiver)
```
signed   = webhook_id + "." + timestamp + "." + raw_body          # the raw bytes, before JSON parsing
expected = base64(HMAC_SHA256(secret, signed))
compare expected with each v1 signature using a constant-time comparison
reply 2xx quickly, then process the event in the background (queue it)
```

## OAuth 2.0 and tokens

### Client credentials (service to service)
```
POST /oauth2/token HTTP/1.1
Host: auth.example.com
Content-Type: application/x-www-form-urlencoded
Authorization: Basic base64(client_id:client_secret)

grant_type=client_credentials&scope=orders.read

HTTP/1.1 200 OK
{"access_token": "eyJ...", "token_type": "Bearer", "expires_in": 3600, "scope": "orders.read"}
# cache the token until shortly before it expires; do not fetch one per request
```

### Authorization code with PKCE (user login)
```
1. App makes code_verifier (random) and code_challenge = base64url(SHA256(code_verifier))
2. Browser -> GET /authorize?response_type=code&client_id=app&redirect_uri=https://app/cb
             &scope=openid%20profile&state=xyz&code_challenge=...&code_challenge_method=S256
3. User logs in; auth server redirects to https://app/cb?code=abc&state=xyz (check state)
4. App -> POST /token grant_type=authorization_code&code=abc&redirect_uri=...&code_verifier=...
5. Response: access_token (short-lived), refresh_token, id_token (OpenID Connect, user identity)
6. Later: POST /token grant_type=refresh_token&refresh_token=...
```

### JWT claims to check
```
{
  "iss": "https://auth.example.com/",      must be your issuer
  "aud": "orders-api",                     must be this API
  "sub": "user_42",                        who
  "exp": 1773484200, "nbf": 1773480600,    reject if expired or not yet valid (allow small clock skew)
  "iat": 1773480600,
  "scope": "orders.read orders.write"      what the caller may do
}
Verify the signature with the issuer's key (JWKS), pin the algorithm (e.g. RS256), never accept "none".
```

## Documenting the API

### OpenAPI 3.1 skeleton
```yaml run=yaml
openapi: 3.1.0
info:
  title: Orders API
  version: 1.4.0
servers:
  - url: https://api.example.com/v1
paths:
  /orders/{id}:
    get:
      operationId: getOrder
      parameters:
        - name: id
          in: path
          required: true
          schema: { type: string }
      responses:
        "200":
          description: The order
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
        "404":
          description: Not found
          content:
            application/problem+json:
              schema: { $ref: "#/components/schemas/Problem" }
      security:
        - bearerAuth: [orders.read]
components:
  schemas:
    Order:
      type: object
      required: [id, status, total]
      properties:
        id: { type: string, examples: [ord_42] }
        status: { type: string, enum: [pending, paid, shipped] }
        total: { type: string, description: Decimal as a string }
    Problem:
      type: object
      properties:
        type: { type: string }
        title: { type: string }
        status: { type: integer }
  securitySchemes:
    bearerAuth: { type: http, scheme: bearer, bearerFormat: JWT }
```

### A Spring Boot controller
```java
@RestController
@RequestMapping("/v1/orders")
class OrderController {
    private final OrderService service;
    OrderController(OrderService service) { this.service = service; }

    @GetMapping("/{id}")
    OrderDto get(@PathVariable String id) { return service.find(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND)); }

    @GetMapping
    Page<OrderDto> list(@RequestParam(defaultValue = "paid") String status, Pageable pageable) { return service.list(status, pageable); }

    @PostMapping
    ResponseEntity<OrderDto> create(@Valid @RequestBody CreateOrder body, UriComponentsBuilder uri) {
        var o = service.create(body);
        return ResponseEntity.created(uri.path("/v1/orders/{id}").build(o.id())).body(o);
    }
}
// spring.mvc.problemdetails.enabled=true returns RFC 9457 errors; @RestControllerAdvice maps your exceptions
```
