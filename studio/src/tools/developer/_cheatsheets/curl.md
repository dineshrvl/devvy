---
lang: shell
docs: curl manual | https://curl.se/docs/manpage.html
docs: Everything curl | https://everything.curl.dev/
---
curl 8.x. Commands are for copying; the HTTP Request Code tool turns a curl command into fetch, Python, Go and more, and the API Client runs requests.

## Requests

### GET and see what happened
```
curl https://api.example.com/users
curl -i https://example.com             # include response headers
curl -I https://example.com             # headers only (HEAD)
curl -v https://example.com             # request, response and TLS details
curl -sS https://example.com            # quiet, but show errors
curl -L http://example.com              # follow redirects
curl -f https://example.com/missing     # exit code 22 on HTTP errors (--fail-with-body keeps the body)
```

### Send JSON
```
curl -X POST https://api.example.com/users \
  -H 'Content-Type: application/json' \
  -d '{"name": "Ada", "role": "admin"}'
curl --json '{"name": "Ada"}' https://api.example.com/users     # curl 7.82+: sets both JSON headers
curl -X PATCH https://api.example.com/users/42 --json @patch.json
curl -X DELETE https://api.example.com/users/42
```

### Forms and uploads
```
curl -d 'user=ada&remember=1' https://example.com/login           # urlencoded
curl --data-urlencode 'q=a b&c' https://example.com/search
curl -F 'file=@report.pdf' -F 'title=Q1' https://example.com/upload  # multipart
curl -T big.iso https://example.com/upload/big.iso                # PUT a file
```

### Headers, query strings and cookies
```
curl -H 'Accept: application/json' -H 'X-Request-Id: 123' https://api.example.com
curl -G https://api.example.com/search --data-urlencode 'q=red mug' -d limit=10
curl -c cookies.txt -b cookies.txt https://example.com/account     # save and send cookies
curl -A 'my-tool/1.0' https://example.com                           # User-Agent
```

## Auth

### Credentials
```
curl -u ada:secret https://api.example.com                     # Basic
curl -H "Authorization: Bearer $TOKEN" https://api.example.com
curl --oauth2-bearer "$TOKEN" https://api.example.com
curl --netrc https://api.example.com                           # credentials from ~/.netrc
curl --aws-sigv4 "aws:amz:eu-west-1:execute-api" -u "$AWS_ACCESS_KEY_ID:$AWS_SECRET_ACCESS_KEY" https://abc.execute-api.eu-west-1.amazonaws.com/prod
```

## Downloads

### Save files
```
curl -O https://example.com/file.zip              # keep the remote name
curl -o out.zip https://example.com/file.zip
curl -OJ https://example.com/download?id=7        # use Content-Disposition name
curl -C - -O https://example.com/big.iso          # resume
curl --limit-rate 1M -O https://example.com/big.iso
curl -Z -O https://example.com/a.zip -O https://example.com/b.zip   # parallel
```

## Timing and debugging

### Time a request
```
curl -o /dev/null -s -w 'dns %{time_namelookup}  connect %{time_connect}  tls %{time_appconnect}  ttfb %{time_starttransfer}  total %{time_total}\n' https://example.com
curl -s -o /dev/null -w '%{http_code}\n' https://example.com
curl -w '%{json}' -o /dev/null -s https://example.com | jq '{code: .http_code, total: .time_total}'
```

### Timeouts and retries
```
curl --connect-timeout 5 --max-time 30 https://example.com
curl --retry 5 --retry-delay 2 --retry-all-errors https://example.com
```

### Talk to a specific server
```
curl --resolve example.com:443:203.0.113.10 https://example.com     # skip DNS
curl --connect-to example.com:443:staging.internal:443 https://example.com
curl -H 'Host: example.com' http://203.0.113.10/
curl --unix-socket /var/run/docker.sock http://localhost/containers/json
```

### TLS and HTTP versions
```
curl -k https://self-signed.local                      # skip certificate checks (testing only)
curl --cacert ca.pem https://internal.example.com
curl --cert client.pem --key client.key https://mtls.example.com
curl --http2 -I https://example.com; curl --http3 -I https://example.com
curl -v --tlsv1.3 https://example.com 2>&1 | grep -i 'SSL connection'
```

### Proxies
```
curl -x http://proxy.example.com:3128 https://example.com
curl --socks5-hostname localhost:1080 https://example.com
curl --noproxy '*' https://example.com
```

### Config file and trace
```
curl -K request.cfg                      # options from a file
curl --trace-ascii trace.txt https://example.com
curl --trace-time -v https://example.com
```

## APIs in practice

### Pretty JSON and status in one call
```
curl -sS https://api.example.com/users/42 | jq .
curl -sS -w '\n%{http_code}\n' https://api.example.com/users/42      # body, then the status
curl -sS --fail-with-body https://api.example.com/x || echo "failed: $?"
curl -sS -D headers.txt -o body.json https://api.example.com/x       # headers and body to files
curl -sS https://api.example.com/x -H 'Accept: application/json' --compressed
```

### Spring Boot actuator checks
```
curl -s localhost:8080/actuator/health | jq
curl -s localhost:8080/actuator/info | jq
curl -s localhost:8080/actuator/metrics/jvm.memory.used | jq '.measurements'
curl -s -X POST localhost:8080/actuator/loggers/com.example -H 'Content-Type: application/json' -d '{"configuredLevel":"DEBUG"}'
```

### Get a token, then call the API
```
TOKEN=$(curl -sS -X POST https://auth.example.com/oauth2/token \
  -d grant_type=client_credentials -u "$CLIENT_ID:$CLIENT_SECRET" | jq -r .access_token)
curl -sS -H "Authorization: Bearer $TOKEN" https://api.example.com/flights | jq '.[0]'
```

### Paginate through results
```
page=1
while :; do
  out=$(curl -sS "https://api.example.com/items?page=$page&size=100")
  [[ $(jq 'length' <<<"$out") -eq 0 ]] && break
  jq -c '.[]' <<<"$out" >> items.jsonl
  ((page++))
done
```

### Send a body from a file or stdin
```
curl --json @payload.json https://api.example.com/events
jq -n --arg id "$ID" '{id: $id, at: now}' | curl --json @- https://api.example.com/events
curl -H 'Content-Type: application/x-ndjson' --data-binary @events.ndjson https://search.example.com/_bulk
curl --data-binary @query.sql 'http://localhost:8123/?default_format=JSONEachRow'   # ClickHouse HTTP
```
-d strips newlines from a file; use --data-binary to send it exactly.

### Variables and URL globbing (curl 8.3+)
```
curl --variable host=api.example.com --expand-url 'https://{{host}}/health'
curl --variable %TOKEN --expand-header 'Authorization: Bearer {{TOKEN}}' https://api.example.com   # from the environment
curl -s 'https://api.example.com/items/[1-5]' -o 'item_#1.json'          # 5 requests
curl -s 'https://example.com/{a,b,c}.txt' -O
```

## Debug in depth

### Write-out variables worth knowing
```
curl -s -o /dev/null -w '%{remote_ip}:%{remote_port} %{http_version} %{ssl_verify_result} %{size_download}B %{speed_download}B/s\n' https://example.com
curl -s -o /dev/null -w '%{num_redirects} redirects, final %{url_effective}\n' -L http://example.com
curl -s -o /dev/null -w '%{certs}' https://example.com | head -20         # certificate chain (curl 7.88+)
curl -s -o /dev/null -w '%header{content-type}\n' https://example.com
```

### Time a request repeatedly
```
for i in $(seq 10); do curl -s -o /dev/null -w '%{time_total}\n' https://api.example.com/health; done | sort -n
cat > fmt.txt <<'FMT'
   dns:  %{time_namelookup}\n  tcp:  %{time_connect}\n  tls:  %{time_appconnect}\n  ttfb: %{time_starttransfer}\n total: %{time_total}\n
FMT
curl -s -o /dev/null -w @fmt.txt https://api.example.com/
```

### Common exit codes
```
6   could not resolve host           7   failed to connect
28  timed out                        35  TLS handshake failed
47  too many redirects               52  empty reply from server
56  failure receiving data           60  certificate could not be verified
22  HTTP status >= 400 with -f
```

### IPv4, IPv6 and interfaces
```
curl -4 https://example.com          # IPv4 only
curl -6 https://example.com
curl --interface eth1 https://example.com
curl --local-port 40000-40100 https://example.com
curl --dns-servers 10.0.0.2 https://example.com      # needs a c-ares build
```

## Other protocols

### WebSocket, SMTP, FTP and more
```
curl --http1.1 --include --no-buffer -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: SGVsbG8sIHdvcmxkIQ==' https://ws.example.com/socket   # handshake check
curl smtp://mail.example.com:587 --ssl-reqd --mail-from a@example.com --mail-rcpt b@example.com -T mail.txt -u a@example.com
curl -u user:pass ftp://ftp.example.com/pub/ -l                  # list
curl telnet://10.20.0.15:9092 </dev/null                          # is a TCP port open
curl -s 'dict://dict.org/d:latency'
```

### ~/.curlrc defaults
```
# ~/.curlrc
--connect-timeout 10
--retry 2
--show-error
--silent
user-agent = "ada-curl"
```
-q as the first option ignores ~/.curlrc for one call.
