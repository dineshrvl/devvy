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
