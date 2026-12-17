---
lang: plaintext
docs: Wireshark display filter reference | https://www.wireshark.org/docs/dfref/
docs: Wireshark user's guide | https://www.wireshark.org/docs/wsug_html_chunked/
docs: tshark manual | https://www.wireshark.org/docs/man-pages/tshark.html
docs: wireshark-filter syntax | https://www.wireshark.org/docs/man-pages/wireshark-filter.html
---
Display filters for Wireshark 4.x and tshark -Y, then the command-line tools. Display filters only hide packets that were already captured; capture filters (BPF, see the tcpdump sheet) decide what is recorded. A green filter bar means the filter is valid. Open .pcap files here in the Packet Capture Viewer too.

## Display filter basics

### Fields, comparisons and logic
Any field shown in the packet details pane can be filtered; right-click it > Apply as Filter to learn its name.
```
ip.addr == 10.0.0.5                     either source or destination
ip.src == 10.0.0.5 && ip.dst == 10.0.0.9
ip.addr == 10.0.0.0/24                  a subnet
tcp.port == 443 || udp.port == 53
!(arp || dns || icmp)                   hide noise
tcp.port in {80, 443, 8080}             set membership
tcp.port in {8000..8999}                range
frame.len > 1400
```

### Not equal with two-address fields
ip.addr, tcp.port and similar fields hold two values (source and destination). Since Wireshark 3.6, != means neither value matches, the same as !(...). Older versions behaved differently, so !(...) is the safe form to share.
```
!(ip.addr == 10.0.0.5)                  exclude every packet with that host (any version)
ip.addr != 10.0.0.5                     the same in Wireshark 3.6 and later
ip.addr !== 10.0.0.5                    any not equal: at least one address differs (4.0+)
ip.addr === 10.0.0.5                    all equal: both addresses are 10.0.0.5 (4.0+)
```

### Strings, contains and matches
contains is case-sensitive bytes; matches is a case-insensitive regular expression (PCRE2).
```
http.host == "api.example.com"
http.request.uri contains "/login"
dns.qry.name contains "example"
dns.qry.name matches "^(www|api)\\.example\\.com$"
http.user_agent matches "(?i)curl|python"
frame contains "password"               anywhere in the packet bytes
tls.handshake.extensions_server_name == "app.example.com"
```

### Slices, bytes and functions
```
eth.src[0:3] == 00:1a:2b                OUI (first three bytes of the MAC)
tcp.payload[0:4] == 47:45:54:20         payload starts with "GET "
len(http.request.uri) > 200
lower(http.host) == "example.com"
upper(dns.qry.name) contains "CORP"
```

### Protocols and fields that exist
Naming a protocol or field alone matches packets that have it.
```
http  dns  tls  quic  dhcp  arp  icmp  icmpv6  sip  rtp  snmp  ntp  bgp  ospf  gre  esp  vxlan
tcp.analysis.flags                      any TCP problem Wireshark noticed
http.request
!ssh && !arp                            hide your own SSH session and ARP
```

## TCP

### Problems and retransmissions
```
tcp.analysis.retransmission
tcp.analysis.fast_retransmission
tcp.analysis.duplicate_ack
tcp.analysis.lost_segment               a gap: Wireshark did not see a segment
tcp.analysis.zero_window                receiver buffer full (slow application)
tcp.analysis.window_full
tcp.analysis.out_of_order
tcp.analysis.ack_rtt > 0.2              ACKs that took over 200 ms
tcp.time_delta > 1                      gap of over a second within a stream (enable timestamps in TCP prefs)
```

### Handshakes, resets and streams
```
tcp.flags.syn == 1 && tcp.flags.ack == 0          connection attempts
tcp.flags.syn == 1 && tcp.flags.ack == 1          SYN-ACK replies
tcp.flags.reset == 1                              resets (refused or killed connections)
tcp.flags.fin == 1
tcp.stream == 7                                   one conversation (Follow > TCP Stream sets this)
tcp.completeness == 31                            streams with handshake, data and close
tcp.len > 0                                       segments with payload
```

## Application protocols

### HTTP
Plain HTTP only; HTTPS needs decryption (see TLS).
```
http.request.method == "POST"
http.response.code >= 400
http.response.code == 502
http.time > 1                           responses slower than 1 s
http.content_type contains "json"
http.cookie
http.authorization                      careful: credentials in clear text
http2.headers.path contains "/api"
```

### TLS and QUIC
```
tls.handshake.type == 1                 Client Hello
tls.handshake.type == 2                 Server Hello
tls.handshake.extensions_server_name    SNI: which site the client asked for
tls.alert_message                       handshake failures
tls.handshake.version == 0x0303         TLS 1.2 in the hello (1.3 negotiates in an extension)
tls.handshake.extensions.supported_version == 0x0304   TLS 1.3 offered
x509ce.dNSName contains "example"       certificate names (TLS 1.2 only; 1.3 encrypts certificates)
quic
```

### DNS
```
dns.flags.response == 0                 queries
dns.flags.rcode == 3                    NXDOMAIN
dns.flags.rcode != 0                    any DNS error
dns.qry.type == 28                      AAAA
dns.time > 0.5                          answers slower than 500 ms
dns.a == 93.184.216.34                  answers containing an address
mdns || llmnr || nbns                   local name discovery noise
```

### DHCP, ARP, ICMP
```
dhcp.option.dhcp == 1                   DISCOVER  (2 OFFER, 3 REQUEST, 5 ACK, 6 NAK)
dhcp.hw.mac_addr == 00:11:22:33:44:55
arp.opcode == 1                         who-has requests
arp.duplicate-address-detected
icmp.type == 3                          destination unreachable (code 4: fragmentation needed)
icmp.type == 11                         TTL exceeded (traceroute)
icmpv6.type == 135                      neighbor solicitation
```

### VoIP, tunnels and satellite links
```
sip.Method == "INVITE"
rtp.marker == 1
rtpevent                                DTMF
gre || vxlan || esp || udp.port == 4789
ip.ttl < 5
ip.flags.mf == 1 || ip.frag_offset > 0  fragmented IP
tcp.options.mss_val < 1300              small MSS (tunnels, PPPoE, satellite modems)
tcp.window_size_scalefactor == -1       scaling unknown: capture started mid-connection
```

## Wireshark GUI tips

### Columns, colouring and time
```
View > Time Display Format > Seconds Since Previous Displayed Packet   find gaps
Right-click a field > Apply as Column                                  e.g. tcp.stream, http.host
View > Coloring Rules                                                  red/black = TCP problems
Edit > Preferences > Name Resolution                                   turn off for speed and clarity
Ctrl+/ (Cmd+/)                                                         jump to the display filter bar
Ctrl+G                                                                 go to packet number
```

### Statistics and analysis
```
Statistics > Conversations                 top talkers by bytes, with duration
Statistics > Endpoints
Statistics > Protocol Hierarchy            what the traffic is made of
Statistics > I/O Graphs                    throughput over time; add a graph per filter
Statistics > TCP Stream Graphs > Stevens / Round Trip Time / Throughput / Window Scaling
Statistics > HTTP > Requests, Load Distribution
Statistics > Flow Graph                    ladder diagram of a conversation
Analyze > Expert Information               every warning Wireshark raised, grouped
Telephony > VoIP Calls, RTP Streams        jitter and loss per stream
```

### Decrypt TLS
Set SSLKEYLOGFILE before starting the browser or app; Wireshark reads the session keys. Only on systems and traffic you are allowed to inspect.
```
export SSLKEYLOGFILE=~/tls-keys.log        (then start Chrome, Firefox or curl from that shell)
Edit > Preferences > Protocols > TLS > (Pre)-Master-Secret log filename = ~/tls-keys.log
Java apps: a JSSE key-log agent such as jSSLKeyLog, or capture in front of a proxy
```

## tshark and command-line tools

### Capture with tshark
```shell
tshark -D                                                   # interfaces
sudo tshark -i eth0 -f "port 443" -w /tmp/https.pcapng       # capture filter (BPF) and save
sudo tshark -i eth0 -a duration:60 -w /tmp/1min.pcapng       # stop after 60 s
sudo tshark -i eth0 -b filesize:100000 -b files:10 -w /tmp/ring.pcapng   # ring of 10 x 100 MB
sudo tshark -i any -Y "dns" -n                              # live, display filter, no name lookups
```

### Read and filter files
```shell
tshark -r cap.pcapng -Y "http.response.code >= 500"
tshark -r cap.pcapng -Y "tcp.analysis.retransmission" | wc -l
tshark -r cap.pcapng -Y "dns" -T fields -e frame.time -e ip.src -e dns.qry.name -e dns.a
tshark -r cap.pcapng -T fields -E header=y -E separator=, -e ip.src -e ip.dst -e tcp.dstport > flows.csv
tshark -r cap.pcapng -T json -Y "http.request" | jq '.[0]._source.layers.http'
tshark -r cap.pcapng -Y "tls.handshake.type == 1" -T fields -e tls.handshake.extensions_server_name | sort | uniq -c | sort -rn
tshark -r cap.pcapng -Y "dns" -w dns-only.pcapng          # save the filtered packets
```

### Statistics with tshark
```shell
tshark -r cap.pcapng -q -z conv,tcp                # TCP conversations
tshark -r cap.pcapng -q -z endpoints,ip
tshark -r cap.pcapng -q -z io,phs                  # protocol hierarchy
tshark -r cap.pcapng -q -z io,stat,1,"tcp.analysis.retransmission"   # per second
tshark -r cap.pcapng -q -z http,tree
tshark -r cap.pcapng -q -z expert
tshark -r cap.pcapng -q -z follow,tcp,ascii,7      # print TCP stream 7
```

### capinfos, editcap, mergecap
```shell
capinfos cap.pcapng                                   # duration, packets, data rate
editcap -A "2026-03-14 09:00:00" -B "2026-03-14 09:05:00" big.pcapng window.pcapng   # time slice
editcap -c 100000 big.pcapng part.pcapng              # split every 100k packets
editcap -s 128 big.pcapng headers.pcapng              # keep only the first 128 bytes (smaller, less sensitive)
editcap -F pcap in.pcapng out.pcap                    # convert format
mergecap -w all.pcapng a.pcapng b.pcapng              # merge by timestamp
```

### Remote capture over SSH
```shell
ssh edge-01 "sudo tcpdump -i eth0 -U -s0 -w - 'not port 22'" | wireshark -k -i -
ssh edge-01 "sudo tcpdump -i eth0 -w - port 53" > dns.pcap
kubectl debug -it pod/api-7d9 --image=nicolaka/netshoot --target=api -- tcpdump -i any -w - | wireshark -k -i -
```
