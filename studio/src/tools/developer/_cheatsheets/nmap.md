---
lang: shell
docs: Nmap reference guide | https://nmap.org/book/man.html
---
Nmap 7.9x basics. Scan only networks you own or have written permission to test. Commands are for copying.

## Discovery

### Which hosts are up
```
nmap -sn 192.168.1.0/24               # ping scan, no ports
sudo nmap -sn -PR 192.168.1.0/24      # ARP discovery on the local network
nmap -sn -iL targets.txt              # hosts from a file
nmap -Pn 203.0.113.10                 # skip discovery: treat the host as up (firewalls drop pings)
nmap -sL 10.0.0.0/28                  # just list targets, send nothing
```

## Port scans

### Choose ports
```
nmap 203.0.113.10                     # top 1000 TCP ports
nmap -p 22,80,443 203.0.113.10
nmap -p 1-65535 203.0.113.10          # all ports (or -p-)
nmap --top-ports 100 203.0.113.10
nmap -F 203.0.113.10                  # fast: top 100
```

### Scan types
```
sudo nmap -sS 203.0.113.10            # SYN scan (default as root)
nmap -sT 203.0.113.10                 # full connect (no root needed)
sudo nmap -sU -p 53,123,161 203.0.113.10   # UDP: slow, check few ports
nmap -6 2001:db8::10                  # IPv6
```

### Port states
```
open         a service is listening
closed       reachable, nothing listening
filtered     a firewall drops the probes
unfiltered   reachable, state unknown (ACK scan)
open|filtered  no answer (common for UDP)
```

## Services and scripts

### Versions and operating system
```
nmap -sV 203.0.113.10                 # service versions
sudo nmap -O 203.0.113.10             # guess the OS
sudo nmap -A 203.0.113.10             # -sV -O -sC --traceroute together
nmap -sV --version-intensity 2 -p 443 203.0.113.10
```

### NSE scripts
```
nmap -sC 203.0.113.10                              # default safe scripts
nmap --script ssl-cert,ssl-enum-ciphers -p 443 example.com
nmap --script http-title,http-headers -p 80,443 203.0.113.0/28
nmap --script ssh2-enum-algos -p 22 203.0.113.10
nmap --script dns-brute example.com
nmap --script-help ssl-enum-ciphers
```

## Speed and output

### Timing
```
nmap -T4 203.0.113.0/24               # faster (T0 slowest ... T5 fastest)
nmap --min-rate 500 --max-retries 2 -p- 203.0.113.10
nmap --host-timeout 5m 203.0.113.0/24
```

### Save results
```
nmap -oN scan.txt 203.0.113.10        # normal
nmap -oX scan.xml 203.0.113.10        # XML
nmap -oG scan.gnmap 203.0.113.10      # grepable
nmap -oA scan 203.0.113.10            # all three
grep "/open/" scan.gnmap
nmap -v --open 203.0.113.0/24         # show only open ports, verbosely
```

### Compare two scans
```
ndiff yesterday.xml today.xml
```

### Quick alternatives
```
nc -zv 203.0.113.10 20-25             # netcat port check
nc -zvu 203.0.113.10 53               # UDP
Test-NetConnection 203.0.113.10 -Port 443   # Windows PowerShell
```

## Everyday checks

### Is my service reachable from here?
```
nmap -Pn -p 443,8443 api.example.com
nmap -Pn -p 9092,9093 kafka-1.internal          # Kafka listeners
nmap -Pn -p 8123,9000,9440 clickhouse.internal  # ClickHouse HTTP, native, native TLS
nmap -Pn -p 22 --reason 10.20.0.0/24            # why each port has its state
nmap -sU -Pn -p 161,162 10.20.0.1               # SNMP on a router or modem
```

### Inventory a subnet
```
nmap -sn 10.20.0.0/24 -oG - | awk '/Up$/{print $2}'          # live IPs only
nmap -sn --resolve-all 10.20.0.0/24                          # include reverse DNS names
sudo nmap -sn 192.168.1.0/24 | grep -E 'report|MAC'          # MAC and vendor on the LAN
nmap -p 22,80,443 --open 10.20.0.0/24 -oA inventory
```

### Check TLS and SSH settings
```
nmap --script ssl-enum-ciphers -p 443 api.example.com        # protocols and cipher grades
nmap --script ssl-cert -p 443 api.example.com | grep -E 'Subject|Not valid after'
nmap -sV --script ssh2-enum-algos,ssh-hostkey -p 22 10.20.0.15
nmap --script http-security-headers -p 443 portal.example.com
```

## Targets and evasion of noise

### Include and exclude targets
```
nmap 10.0.0.1-50,100 10.0.1.0/24
nmap 10.0.0.0/24 --exclude 10.0.0.1,10.0.0.254
nmap -iL targets.txt --excludefile skip.txt
nmap -iR 10 -sn                       # 10 random hosts: avoid, it scans strangers
```

### Choose the source and interface
```
sudo nmap -e eth1 -S 10.0.0.5 10.20.0.15     # a given interface and source address
nmap --source-port 53 -p 443 10.20.0.15      # some firewalls trust a source port
nmap --dns-servers 10.0.0.2 10.20.0.0/24
nmap -n 10.20.0.0/24                         # no DNS: faster
```

### Scan through firewalls carefully
```
sudo nmap -sA -p 80,443 10.20.0.15           # ACK scan: is a stateful firewall there?
sudo nmap --traceroute -p 443 api.example.com
nmap --max-rate 50 -p- 10.20.0.15            # slow down for fragile devices
sudo nmap -f -p 443 10.20.0.15               # fragmented probes (testing IDS rules)
```

## NSE scripts in depth

### Categories and arguments
Categories include safe, default, discovery, vuln, auth, brute and intrusive; brute and intrusive can lock accounts or crash services.
```
nmap --script "safe and discovery" 10.20.0.15
nmap --script "default or vuln" -p 80,443 10.20.0.15
nmap --script http-enum --script-args http-enum.basepath=/api/ -p 8080 10.20.0.15
nmap --script dns-recursion,dns-nsid -sU -p 53 10.0.0.2
nmap --script-updatedb
ls "$(dirname "$(which nmap)")"/../share/nmap/scripts | grep '^http-' | head
```

## Output in depth

### Progress and debugging
```
nmap -v -p- 10.20.0.15                # verbose: ports as they are found
nmap --stats-every 30s -p- 10.20.0.0/24
nmap -d --packet-trace -p 443 10.20.0.15  # every packet sent and received
nmap --resume scan.gnmap              # continue a stopped scan saved with -oG or -oN
```

### Turn XML into something readable
```
xsltproc scan.xml -o scan.html
nmap -oX - -p 22,443 10.20.0.0/24 | grep -o 'portid="[0-9]*"' | sort | uniq -c
```

## Related tools

### Faster or simpler scanners
```
masscan -p443 10.0.0.0/8 --rate 10000          # very fast, only for your own large ranges
rustscan -a 10.20.0.15 -- -sV                  # fast port find, then hands off to nmap
nping --tcp -p 443 -c 5 api.example.com        # TCP "ping" with timing
ncat -lvnp 4444                                # listen on a port (test firewalls)
```
