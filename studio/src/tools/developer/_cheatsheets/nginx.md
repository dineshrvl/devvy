---
lang: shell
docs: nginx documentation | https://nginx.org/en/docs/
docs: Directive index | https://nginx.org/en/docs/dirindex.html
docs: Variables | https://nginx.org/en/docs/varindex.html
docs: Mozilla SSL configuration generator | https://ssl-config.mozilla.org/
---
nginx as a web server, reverse proxy and TLS terminator. Config lives in /etc/nginx/nginx.conf with sites in /etc/nginx/conf.d/*.conf (or sites-available and sites-enabled on Debian and Ubuntu). Every directive ends with a semicolon. Always run nginx -t before reloading.

## Commands

### Test, reload and inspect
```
sudo nginx -t                         # check syntax and files; do this before every reload
sudo nginx -T                         # test and print the whole merged config
sudo systemctl reload nginx           # graceful: old workers finish their requests
sudo nginx -s reload                  # the same without systemd
sudo systemctl restart nginx          # full restart (drops connections)
nginx -V                              # version and compiled-in modules
```

### Logs
```
sudo tail -f /var/log/nginx/access.log /var/log/nginx/error.log
sudo awk '{print $9}' /var/log/nginx/access.log | sort | uniq -c | sort -rn     # status code counts
sudo awk '$9 >= 500' /var/log/nginx/access.log | tail                          # recent 5xx
sudo awk '{print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -rn | head   # top client IPs
docker logs -f nginx                  # in the official image logs go to stdout and stderr
```

### Enable a site (Debian and Ubuntu layout)
```
sudo ln -s /etc/nginx/sites-available/app.conf /etc/nginx/sites-enabled/
sudo rm /etc/nginx/sites-enabled/default        # remove the default site
sudo nginx -t && sudo systemctl reload nginx
```

## Server blocks

### Static site
nginx picks the server block whose server_name matches the Host header; default_server catches the rest.
```nginx
server {
    listen 80;
    listen [::]:80;
    server_name example.com www.example.com;
    root /var/www/example;
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }
}
```

### Single-page app (React, Angular, Vue)
Send unknown paths to index.html so the app's router handles them; cache hashed assets for a long time.
```nginx
server {
    listen 80;
    server_name app.example.com;
    root /usr/share/nginx/html;

    location / {
        try_files $uri /index.html;
    }
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
    location = /index.html {
        add_header Cache-Control "no-cache";
    }
}
```

### Catch-all and redirects
```nginx
server {
    listen 80 default_server;
    server_name _;
    return 444;                                  # close the connection: unknown host names
}
server {
    listen 80;
    server_name example.com www.example.com;
    return 301 https://example.com$request_uri;  # HTTP to HTTPS, and www to the bare domain
}
```

### location matching order
nginx first checks exact (=) matches, then the longest prefix; ^~ on that prefix stops regex checks; otherwise the first matching regex (~, ~*) in file order wins, falling back to the longest prefix.
```nginx
location = /health      { return 200 "ok\n"; }   # exact
location ^~ /static/    { root /var/www; }       # prefix, no regex after
location ~* \.(png|jpg|svg)$ { expires 30d; }    # regex, case-insensitive
location /api/          { proxy_pass http://api; } # prefix
location /              { try_files $uri /index.html; }
```

### root versus alias
```nginx
location /files/ {
    root /srv;                 # /files/a.txt -> /srv/files/a.txt
}
location /downloads/ {
    alias /srv/public/;        # /downloads/a.txt -> /srv/public/a.txt (keep both trailing slashes)
}
```

## Reverse proxy

### Proxy to a backend
The headers tell the app the real client address and scheme (Spring Boot: server.forward-headers-strategy=framework).
```nginx
upstream api {
    server 127.0.0.1:8080;
    keepalive 32;
}
server {
    listen 80;
    server_name api.example.com;

    location / {
        proxy_pass http://api;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Trailing slash in proxy_pass
With a path after the address (even just /), nginx replaces the matched location prefix with it. These are two alternatives: use one.
```nginx
location /api/ {
    proxy_pass http://backend:8080;    # /api/users -> http://backend:8080/api/users
}
location /api/ {
    proxy_pass http://backend:8080/;   # /api/users -> http://backend:8080/users
}
```

### WebSockets and server-sent events
```nginx
location /ws/ {
    proxy_pass http://app:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 1h;
}
location /events/ {
    proxy_pass http://app:3000;
    proxy_buffering off;               # stream SSE immediately
    proxy_cache off;
}
```

### Timeouts, body size and buffering
Defaults are 60s timeouts and a 1 MB request body (larger uploads get 413).
```nginx
client_max_body_size 100m;
proxy_connect_timeout 5s;
proxy_send_timeout 120s;
proxy_read_timeout 120s;      # raise for slow reports; 504 Gateway Timeout when exceeded
proxy_buffers 16 16k;
proxy_buffer_size 16k;        # raise if you see "upstream sent too big header"
```

### Load balancing and health
```nginx
upstream api {
    least_conn;                        # or ip_hash; default is round robin
    server 10.0.1.11:8080 max_fails=3 fail_timeout=30s;
    server 10.0.1.12:8080 weight=2;
    server 10.0.1.13:8080 backup;      # only when the others are down
}
location / {
    proxy_pass http://api;
    proxy_next_upstream error timeout http_502 http_503;
}
```

## TLS

### HTTPS server
Modern settings for current browsers; certificate files from Let's Encrypt or your CA (full chain first).
```nginx
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name example.com;

    ssl_certificate     /etc/letsencrypt/live/example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/example.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 1d;

    add_header Strict-Transport-Security "max-age=63072000" always;
    location / { proxy_pass http://api; }
}
```

### Let's Encrypt with certbot
```
sudo apt install certbot python3-certbot-nginx     # or dnf install certbot python3-certbot-nginx
sudo certbot --nginx -d example.com -d www.example.com
sudo certbot renew --dry-run                       # renewal runs from a systemd timer
sudo certbot certificates
```

### Client certificates (mutual TLS)
```nginx
ssl_client_certificate /etc/nginx/ca.pem;
ssl_verify_client on;                    # optional: accept and check in the app
proxy_set_header X-Client-DN $ssl_client_s_dn;
```

### Check TLS from outside
```
openssl s_client -connect example.com:443 -servername example.com </dev/null | openssl x509 -noout -dates -subject
curl -vI https://example.com
```

## Headers, caching and compression

### Security headers
add_header in a location replaces every add_header from the server block, so repeat them or use an include file. always adds them to error responses too.
```nginx
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Content-Security-Policy "default-src 'self'" always;
server_tokens off;                                  # hide the version
```

### CORS for an API
```nginx
location /api/ {
    if ($request_method = OPTIONS) {
        add_header Access-Control-Allow-Origin "https://app.example.com";
        add_header Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS";
        add_header Access-Control-Allow-Headers "Authorization, Content-Type";
        add_header Access-Control-Max-Age 86400;
        return 204;
    }
    add_header Access-Control-Allow-Origin "https://app.example.com" always;
    proxy_pass http://api;
}
```

### gzip
```nginx
gzip on;
gzip_comp_level 5;
gzip_min_length 1024;
gzip_types text/plain text/css application/json application/javascript image/svg+xml;
gzip_vary on;
```

### Proxy cache
```nginx
proxy_cache_path /var/cache/nginx keys_zone=api_cache:10m max_size=1g inactive=60m;
location /api/catalog {
    proxy_cache api_cache;
    proxy_cache_valid 200 5m;
    proxy_cache_use_stale error timeout updating;
    add_header X-Cache-Status $upstream_cache_status;
    proxy_pass http://api;
}
```

## Access control and rate limiting

### Rate limiting
limit_req_zone goes in the http block. burst lets short spikes through; nodelay serves them at once instead of spacing them out.
```nginx
limit_req_zone $binary_remote_addr zone=perip:10m rate=10r/s;
limit_conn_zone $binary_remote_addr zone=conns:10m;
server {
    location /api/ {
        limit_req zone=perip burst=20 nodelay;
        limit_req_status 429;
        limit_conn conns 20;
        proxy_pass http://api;
    }
}
```

### Allow by IP, basic auth
```nginx
location /admin/ {
    allow 10.0.0.0/8;
    allow 192.168.1.0/24;
    deny all;
    auth_basic "Restricted";
    auth_basic_user_file /etc/nginx/.htpasswd;    # make with: htpasswd -c /etc/nginx/.htpasswd ops
    proxy_pass http://admin;
}
```

### Real client IP behind a load balancer
```nginx
set_real_ip_from 10.0.0.0/8;          # your load balancer's addresses
real_ip_header X-Forwarded-For;
real_ip_recursive on;
```

## Debugging

### Common errors
```
502 Bad Gateway        backend down, wrong port, or SELinux blocking (setsebool -P httpd_can_network_connect 1)
504 Gateway Timeout    backend too slow: raise proxy_read_timeout or fix the backend
413 Request Entity Too Large   raise client_max_body_size
404 on refresh in an SPA       missing try_files $uri /index.html
"conflicting server name"      the same server_name in two blocks; check nginx -T
"bind() to 0.0.0.0:80 failed"  something else uses the port: sudo ss -ltnp 'sport = :80'
```

### Log format with timings
upstream_response_time is the backend's share; request_time is the total.
```nginx
log_format timed '$remote_addr "$request" $status $body_bytes_sent '
                 'rt=$request_time urt=$upstream_response_time ua="$http_user_agent"';
access_log /var/log/nginx/access.log timed;
error_log /var/log/nginx/error.log warn;     # debug level needs an nginx built --with-debug
```

### Return values to test routing
```nginx
location /debug {
    default_type text/plain;
    return 200 "host=$host uri=$uri args=$args xff=$http_x_forwarded_for\n";
}
```
