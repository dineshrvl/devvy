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
