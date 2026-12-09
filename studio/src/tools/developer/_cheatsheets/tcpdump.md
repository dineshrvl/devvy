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
