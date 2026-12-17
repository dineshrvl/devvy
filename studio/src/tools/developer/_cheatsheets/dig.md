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

## Inside clusters and private networks

### Kubernetes service discovery
```
kubectl run dns --rm -it --image=nicolaka/netshoot -- dig web.shop.svc.cluster.local +short
dig @10.96.0.10 web.shop.svc.cluster.local +short            # ask CoreDNS directly
dig @10.96.0.10 _http._tcp.web.shop.svc.cluster.local SRV +short
kubectl exec deploy/web -- cat /etc/resolv.conf               # search domains, ndots:5
kubectl -n kube-system logs -l k8s-app=kube-dns --tail=50
```
With ndots:5, a short name like api.example.com is first tried with every search suffix; add a trailing dot (api.example.com.) to skip them.

### AWS Route 53 and VPC DNS
```
dig @169.254.169.253 internal.example.local +short      # VPC resolver from an EC2 instance
aws route53 list-hosted-zones --query 'HostedZones[].[Name,Id,Config.PrivateZone]' -o table
aws route53 list-resource-record-sets --hosted-zone-id Z123 --query "ResourceRecordSets[?Name=='api.example.com.']"
aws route53 test-dns-answer --hosted-zone-id Z123 --record-name api.example.com --record-type A
```

### Split DNS and VPNs
Different answers inside and outside the network are normal for split-horizon zones; compare the resolvers.
```
scutil --dns | grep -E 'resolver|nameserver|domain'     # macOS: per-domain resolvers
resolvectl status | grep -E 'Link|DNS Servers|DNS Domain'
cat /etc/resolv.conf
dig @"$(awk '/^nameserver/{print $2; exit}' /etc/resolv.conf)" api.internal +short
```

## Diagnose in depth

### Is it DNS? A quick routine
```
getent hosts api.example.com           # what the app sees (hosts file, then DNS)
dig api.example.com +short             # the default resolver
dig @1.1.1.1 api.example.com +short    # a public resolver
dig api.example.com +trace +nodnssec | tail -5   # the authoritative answer
dig api.example.com +norecurse @ns1.example.com  # ask the owner directly
```

### Negative caching and TTLs
A name that did not exist is cached for the SOA minimum (last SOA field); lower TTLs a day before a planned change.
```
dig nosuch.example.com +noall +authority     # SOA shows how long NXDOMAIN is cached
dig example.com +noall +answer @1.1.1.1      # TTL counting down in a cache
dig example.com +noall +answer @ns1.example.com   # the full TTL from the source
```

### Batch and scripted lookups
```
dig -f names.txt +noall +answer
for h in $(cat hosts.txt); do printf '%-30s %s\n' "$h" "$(dig +short "$h" | tail -1)"; done
dig +short +identify example.com           # which server answered
dig example.com +yaml                      # structured output (BIND 9.16+)
```

### Flags in the header
```
qr  a response              aa  authoritative answer
rd  recursion desired       ra  recursion available
ad  DNSSEC-validated        cd  validation disabled
tc  truncated: retry over TCP
```

### Encrypted DNS
```
dig +tls @1.1.1.1 example.com               # DNS over TLS (port 853)
dig +https @dns.google example.com          # DNS over HTTPS
kdig -d @1.1.1.1 +tls-ca example.com        # knot-dnsutils, verbose TLS
curl -s -H 'accept: application/dns-json' 'https://cloudflare-dns.com/dns-query?name=example.com&type=A' | jq
```

## Reverse DNS and other records

### PTR, CNAME chains and wildcards
```
dig -x 203.0.113.10 +short
dig 10.113.0.203.in-addr.arpa PTR +short    # the same, spelled out
dig www.example.com +noall +answer          # shows each CNAME hop
dig random-name.example.com +short          # answers? a wildcard record exists
dig example.com HTTPS +short                # HTTPS/SVCB records (ALPN hints)
dig example.com TXT +short | grep -i verification   # domain ownership checks
```
