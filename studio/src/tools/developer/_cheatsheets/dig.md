---
lang: shell
docs: dig manual | https://bind9.readthedocs.io/en/latest/manpages.html#dig-dns-lookup-utility
docs: DNS record types | https://en.wikipedia.org/wiki/List_of_DNS_record_types
---
dig (BIND 9) and friends. Commands are for copying; Network Diagnostics runs DNS lookups through the engine, and Email Tools checks SPF, DKIM and DMARC records.

## Lookups

### Record types
```
dig example.com                    # A record, full output
dig +short example.com             # just the answer
dig example.com AAAA +short
dig example.com MX +short
dig example.com TXT +short
dig example.com NS +short
dig www.example.com CNAME +short
dig example.com CAA +short
dig _sip._tcp.example.com SRV +short
dig example.com ANY                # many servers refuse ANY now
```

### Ask a specific resolver
```
dig @1.1.1.1 example.com +short
dig @8.8.8.8 example.com +short
dig @ns1.example.com example.com SOA       # the authoritative server
dig +https @cloudflare-dns.com example.com   # DNS over HTTPS (BIND 9.18+)
```

### Reverse lookup
```
dig -x 8.8.8.8 +short
dig -x 2001:4860:4860::8888 +short
```

### Readable output
```
dig example.com +noall +answer          # only the answer section
dig example.com +noall +answer +ttlunits
dig example.com +multiline SOA
dig example.com +nocmd +nostats +nocomments
```

## Troubleshoot

### Follow the delegation from the root
```
dig +trace example.com
```

### Check propagation and TTLs
```
for ns in 1.1.1.1 8.8.8.8 9.9.9.9 208.67.222.222; do echo "$ns: $(dig @$ns example.com +short)"; done
dig example.com +noall +answer          # second column is the TTL left in the cache
dig example.com SOA +short              # serial number changes with each zone edit
```

### Status codes in the header
```
NOERROR     the name exists (the answer can still be empty for that type)
NXDOMAIN    the name does not exist
SERVFAIL    the resolver failed (often broken DNSSEC or unreachable servers)
REFUSED     the server will not answer you
```

### DNSSEC
```
dig example.com +dnssec +multi
dig example.com DS +short
dig example.com DNSKEY +short
dig +cd example.com          # checking disabled: does it resolve without validation?
delv example.com             # validate and explain
```

### TCP, EDNS and timing
```
dig +tcp example.com
dig +bufsize=1232 example.com
dig example.com | grep "Query time"
```

## Email records

### SPF, DKIM and DMARC
```
dig example.com TXT +short | grep spf
dig selector1._domainkey.example.com TXT +short
dig _dmarc.example.com TXT +short
dig _mta-sts.example.com TXT +short
dig example.com MX +short
```

## Other tools

### host, nslookup and OS resolvers
```
host example.com
host -t MX example.com
nslookup example.com 1.1.1.1
resolvectl query example.com            # Linux, systemd-resolved
resolvectl flush-caches
dscacheutil -q host -a name example.com # macOS
sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder
Resolve-DnsName example.com -Type MX    # Windows PowerShell
ipconfig /flushdns                      # Windows
getent hosts example.com                # what applications see (includes /etc/hosts)
```

### Zone file records
```
$TTL 3600
@       IN SOA  ns1.example.com. hostmaster.example.com. (2026031401 7200 3600 1209600 300)
@       IN NS   ns1.example.com.
@       IN A    203.0.113.10
@       IN AAAA 2001:db8::10
www     IN CNAME example.com.
@       IN MX   10 mail.example.com.
@       IN TXT  "v=spf1 mx include:_spf.example.net -all"
@       IN CAA  0 issue "letsencrypt.org"
```
