---
lang: shell
docs: tcpdump manual | https://www.tcpdump.org/manpages/tcpdump.1.html
docs: pcap-filter (BPF syntax) | https://www.tcpdump.org/manpages/pcap-filter.7.html
docs: Wireshark display filters | https://www.wireshark.org/docs/dfref/
---
Capture filters (BPF, used by tcpdump and Wireshark's capture dialog) decide what is recorded; display filters (Wireshark, tshark -Y) only hide packets afterwards. Commands are for copying; open captures in the Packet Capture Viewer.

## tcpdump

### Capture basics
```
sudo tcpdump -D                              # list interfaces
sudo tcpdump -i eth0                         # capture on eth0
sudo tcpdump -i any -nn                      # all interfaces, no name or port lookups
sudo tcpdump -i eth0 -c 100                  # stop after 100 packets
sudo tcpdump -i eth0 -w capture.pcap         # save to a file
tcpdump -nn -r capture.pcap                  # read a file
```

### Show more or less
```
sudo tcpdump -nn -v -i eth0                  # more header detail (-vv, -vvv)
sudo tcpdump -nn -A port 80                  # payload as ASCII
sudo tcpdump -nn -X port 53                  # payload as hex and ASCII
sudo tcpdump -nn -e                          # link-layer (MAC) headers
sudo tcpdump -nn -tttt                       # readable timestamps
sudo tcpdump -nn -s 96 -w headers.pcap       # only the first 96 bytes of each packet
```

### Rotate capture files
```
sudo tcpdump -i eth0 -w 'cap-%Y%m%d-%H%M%S.pcap' -G 3600 -W 24    # new file each hour, keep 24
sudo tcpdump -i eth0 -w cap.pcap -C 100 -W 10                      # 100 MB files, ring of 10
```

## Capture filters (BPF)

### Hosts and networks
```
host 192.0.2.10
src host 192.0.2.10
dst net 10.0.0.0/8
not host 192.0.2.1
ether host aa:bb:cc:dd:ee:ff
```

### Ports and protocols
```
port 443
tcp port 80 or tcp port 8080
portrange 8000-8100
udp and port 53
icmp or icmp6
arp
vlan 100 and tcp
```

### Combine
```
sudo tcpdump -nn -i eth0 'host 192.0.2.10 and (port 80 or port 443)'
sudo tcpdump -nn -i eth0 'tcp and not port 22'          # everything but your SSH session
sudo tcpdump -nn -i eth0 'net 10.1.0.0/16 and not broadcast and not multicast'
```

### TCP flags and packet size
```
'tcp[tcpflags] & tcp-syn != 0 and tcp[tcpflags] & tcp-ack == 0'   # new connections (SYN only)
'tcp[tcpflags] & (tcp-rst) != 0'                                  # resets
'tcp[tcpflags] & (tcp-fin) != 0'                                  # connection closes
'greater 1000'                                                    # packets over 1000 bytes
'ip[6] & 0x20 != 0'                                               # IPv4 more-fragments flag
```

## Wireshark display filters

### Addresses and ports
```
ip.addr == 192.0.2.10
ip.src == 10.0.0.5 && ip.dst == 10.0.0.9
ipv6.addr == 2001:db8::1
tcp.port == 443
udp.dstport == 53
eth.addr == aa:bb:cc:dd:ee:ff
!(arp || icmp || dns)
```

### TCP problems
```
tcp.analysis.flags                    # anything Wireshark flags
tcp.analysis.retransmission
tcp.analysis.zero_window
tcp.analysis.duplicate_ack
tcp.flags.reset == 1
tcp.flags.syn == 1 && tcp.flags.ack == 0
tcp.time_delta > 1                    # gaps over 1 second (enable timestamps)
tcp.stream == 7                       # one conversation
```

### HTTP, DNS and TLS
```
http.request.method == "POST"
http.response.code >= 400
http.host contains "example"
dns.qry.name == "example.com"
dns.flags.rcode != 0                  # DNS errors (NXDOMAIN and others)
tls.handshake.type == 1               # Client Hello
tls.handshake.extensions_server_name == "api.example.com"
quic
```

### Operators
```
==  !=  >  <  >=  <=        comparisons (eq ne gt lt ge le)
&&  ||  !                   and or not
contains  matches           substring, regex: http.user_agent matches "(?i)curl"
in {80 443 8080}            set membership: tcp.port in {80 443 8080}
frame.len > 1400            frame.time >= "2026-03-14 09:30:00"
```

## tshark

### Command-line Wireshark
```
tshark -i eth0 -f "port 53" -Y "dns.flags.rcode != 0"         # capture filter, then display filter
tshark -r capture.pcap -Y http.request -T fields -e ip.src -e http.host -e http.request.uri
tshark -r capture.pcap -q -z conv,tcp                         # conversations
tshark -r capture.pcap -q -z io,stat,1                         # packets per second
tshark -r capture.pcap -q -z http,tree
editcap -A "2026-03-14 09:30:00" -B "2026-03-14 09:35:00" in.pcap out.pcap   # cut by time
mergecap -w all.pcap a.pcap b.pcap
```

## More capture filters

### Application traffic
```
'tcp port 9092'                                  # Kafka plaintext
'tcp port 8123 or tcp port 9000'                 # ClickHouse HTTP and native
'udp port 161 or udp port 162'                   # SNMP polls and traps
'udp port 123'                                   # NTP
'udp port 67 or udp port 68'                     # DHCP
'udp port 4789'                                  # VXLAN
'proto gre or esp or udp port 500 or udp port 4500'   # GRE and IPsec tunnels
```

### ICMP, MTU and fragments
"Fragmentation needed" (IPv4 ICMP type 3 code 4) and IPv6 "packet too big" (type 2) are how path MTU discovery works; if a firewall drops them, big packets vanish.
```
'icmp[icmptype] == icmp-unreach and icmp[icmpcode] == 4'   # IPv4 fragmentation needed
'icmp6 and ip6[40] == 2'                                    # IPv6 packet too big
'icmp[icmptype] == icmp-echo or icmp[icmptype] == icmp-echoreply'
'ip[6:2] & 0x3fff != 0'                                     # any IPv4 fragment
'tcp[tcpflags] & tcp-syn != 0'  with -v                     # shows the MSS each side offers
```

### HTTP and TLS by content
Only for unencrypted HTTP or TLS handshakes; payload offsets assume no IP options.
```
'tcp dst port 80 and tcp[((tcp[12:1] & 0xf0) >> 2):4] = 0x47455420'   # HTTP GET
'tcp port 443 and tcp[((tcp[12:1] & 0xf0) >> 2)] = 0x16'              # TLS handshake records
```

## Recipes

### Capture on a remote host, watch locally
```
ssh shop-edge-1 'sudo tcpdump -i eth0 -U -s0 -w - "not port 22"' | wireshark -k -i -
ssh shop-edge-1 'sudo tcpdump -i eth0 -w - port 9092' > kafka.pcap
```

### Capture inside a container or pod
```
sudo nsenter -t "$(docker inspect -f '{{.State.Pid}}' web)" -n tcpdump -i eth0 -nn port 8080
kubectl debug -it web-7d9f --image=nicolaka/netshoot --target=web -- tcpdump -i eth0 -nn port 8080
docker run --rm --net container:web nicolaka/netshoot tcpdump -i eth0 -nn
```

### Find who is talking the most
```
sudo tcpdump -i eth0 -nn -c 5000 -q 'ip' | awk '{print $3}' | cut -d. -f1-4 | sort | uniq -c | sort -rn | head
tshark -r cap.pcap -q -z endpoints,ip | head -20
tshark -r cap.pcap -q -z conv,ip
```

### Is the problem the network or the app?
```
sudo tcpdump -i eth0 -nn 'host 10.20.0.15 and tcp[tcpflags] & (tcp-syn|tcp-rst) != 0'
# SYN with no SYN-ACK: blocked or host down
# SYN then RST: port closed
# handshake fine, slow response: look at the application
tshark -r cap.pcap -Y 'tcp.analysis.retransmission' -T fields -e frame.time_relative -e ip.dst | head
```

### Write less, rotate safely
```
sudo tcpdump -i eth0 -nn -s 128 -w cap.pcap -C 200 -W 5 -Z root 'not port 22'
sudo tcpdump -i eth0 -w cap.pcap --print -nn port 53    # save and print at once (4.99+)
sudo tcpdump -i eth0 -Q in -nn port 443                 # only incoming (-Q out for outgoing; Linux)
```

## Wireshark analysis

### Latency and timing columns
```
tcp.analysis.ack_rtt > 0.5            # ACKs taking over 500 ms (satellite paths)
frame.time_delta_displayed > 1        # gaps between shown packets
dns.time > 0.2                        # slow DNS answers
http.time > 1                         # slow HTTP responses
tcp.analysis.bytes_in_flight > 1000000
```

### Follow and export
```
tshark -r cap.pcap -q -z follow,tcp,ascii,7                   # one TCP stream as text
tshark -r cap.pcap -Y 'tcp.stream == 7' -w stream7.pcap
tshark -r cap.pcap -o tls.keylog_file:keys.log -Y http2       # decrypt with SSLKEYLOGFILE
tshark -r cap.pcap -T json -Y dns > dns.json
capinfos cap.pcap                                             # duration, packets, data rate
```

### Decrypt your own TLS traffic
Browsers and curl write session keys when SSLKEYLOGFILE is set; Wireshark can then decrypt the capture. Never do this with other people's traffic.
```
export SSLKEYLOGFILE=$HOME/tls-keys.log
curl https://api.example.com/        # or start the browser from this shell
# Wireshark: Preferences > Protocols > TLS > (Pre)-Master-Secret log filename
```
