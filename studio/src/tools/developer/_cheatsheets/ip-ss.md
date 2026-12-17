---
lang: shell
docs: ip(8) | https://man7.org/linux/man-pages/man8/ip.8.html
docs: ss(8) | https://man7.org/linux/man-pages/man8/ss.8.html
---
iproute2 (ip, ss) on Linux, with the older ifconfig, route and netstat equivalents and the macOS and Windows commands. Commands are for copying; changes made with ip are lost at reboot.

## Addresses and links

### Show interfaces and addresses
```
ip -br addr                     # brief: name, state, addresses
ip addr show dev eth0
ip -4 addr; ip -6 addr
ip -br link                     # MAC addresses and state
ip -s link show eth0            # packet and error counters
```

### Change addresses and links
```
sudo ip addr add 192.0.2.10/24 dev eth0
sudo ip addr del 192.0.2.10/24 dev eth0
sudo ip link set eth0 up
sudo ip link set eth0 mtu 9000
sudo ip link add link eth0 name eth0.100 type vlan id 100
```

## Routes and neighbours

### Routing table
```
ip route                        # main table
ip route get 8.8.8.8            # which route and source address a packet uses
ip -6 route
ip rule; ip route show table all
```

### Change routes
```
sudo ip route add 10.20.0.0/16 via 192.0.2.1 dev eth0
sudo ip route add default via 192.0.2.1
sudo ip route del 10.20.0.0/16
sudo ip route replace default via 192.0.2.254
```

### Neighbours (ARP and NDP)
```
ip neigh                        # ARP / neighbour table
sudo ip neigh flush dev eth0
```

### Network namespaces
```
sudo ip netns add test
sudo ip netns exec test ip -br addr
ip netns list
```

## Sockets with ss

### Listening ports and connections
```
ss -tulpn                       # TCP and UDP listening, numeric, with process
ss -tn state established        # open TCP connections
ss -tn '( dport = :443 or sport = :443 )'
ss -tnp | grep nginx
ss -s                           # summary counts
ss -ti                          # TCP internals: rtt, cwnd, retransmits
ss -o state time-wait | wc -l
```

### Who uses a port
```
sudo ss -ltnp 'sport = :8080'
sudo lsof -i :8080
sudo fuser 8080/tcp
```

## Older and other systems

### net-tools equivalents
```
ifconfig -a           ->  ip addr
route -n              ->  ip route
arp -n                ->  ip neigh
netstat -tulpn        ->  ss -tulpn
netstat -rn           ->  ip route
netstat -i            ->  ip -s link
```

### macOS
```
ifconfig en0
netstat -rn                         # routes
lsof -nP -iTCP -sTCP:LISTEN         # listening ports
networksetup -listallhardwareports
route get 8.8.8.8
```

### Windows (PowerShell and cmd)
```
ipconfig /all
Get-NetIPAddress | Format-Table
Get-NetTCPConnection -State Listen | Sort-Object LocalPort
netstat -ano | findstr :8080
route print
Test-NetConnection example.com -Port 443
```

## Diagnose

### Quick checks
```
ping -c 4 192.0.2.1
tracepath example.com             # or traceroute, mtr
mtr -rwc 50 example.com           # report with loss per hop
ip route get 203.0.113.5
nc -zv example.com 443            # is the port open
resolvectl status                 # DNS servers (systemd-resolved)
```

### Firewall (nftables and ufw)
```
sudo nft list ruleset
sudo ufw status verbose
sudo ufw allow 443/tcp
sudo iptables -L -n -v            # older systems
```

## Path, MTU and latency

### Find the path MTU
-M do sets "don't fragment". Payload + 28 bytes (IPv4 + ICMP headers) = packet size, so 1472 tests a 1500-byte MTU. Tunnels (IPsec, GRE, VXLAN, satellite modems) often lower it.
```
ping -M do -s 1472 -c 3 203.0.113.5          # Linux: fits a 1500 MTU?
ping -M do -s 1372 -c 3 203.0.113.5          # 1400
ping -D -s 1472 -c 3 203.0.113.5             # macOS
ping -f -l 1472 203.0.113.5                  # Windows
tracepath -n 203.0.113.5                     # reports pmtu per hop
ip route get 203.0.113.5                     # shows a cached mtu if learned
```
Symptoms of an MTU problem: SSH logs in but hangs on big output, TLS handshakes stall, small pings work and big ones do not.

### Clamp TCP MSS on a router or tunnel
```
sudo iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --clamp-mss-to-pmtu
sudo nft add rule inet filter forward tcp flags syn tcp option maxseg size set rt mtu
sudo ip route add 10.50.0.0/16 via 192.0.2.1 mtu lock 1400 advmss 1360
```

### Latency and loss with mtr
Loss only at a middle hop, not at the end, is usually that router rate-limiting ICMP, not real loss.
```
mtr -n -c 100 -r -w 203.0.113.5              # 100 probes, wide report
mtr -n -T -P 443 -c 50 -r api.example.com    # TCP probes (ICMP blocked)
mtr -n -u -c 50 -r 203.0.113.5               # UDP probes
mtr -n -s 1400 -c 50 -r 203.0.113.5          # bigger packets
mtr -n -4 --json -c 20 203.0.113.5 > mtr.json
```

### Ping options that help
```
ping -c 100 -i 0.2 -q 203.0.113.5     # 100 pings, summary: loss and rtt min/avg/max/mdev
ping -D -O 203.0.113.5                # timestamps, report missed replies (Linux)
ping -I eth1 203.0.113.5              # from one interface
ping -Q 0xb8 203.0.113.5              # set TOS/DSCP (EF)
sudo ping -f -c 1000 10.0.0.1         # flood: only on your own lab network
```

### Where does the time go in a connection?
```
curl -o /dev/null -s -w 'dns %{time_namelookup}  tcp %{time_connect}  tls %{time_appconnect}  first-byte %{time_starttransfer}  total %{time_total}\n' https://api.example.com/
ss -ti dst 203.0.113.5                # rtt, rttvar, cwnd, retrans for live sockets
nstat -az | grep -E 'TcpRetransSegs|TcpExtTCPTimeouts|TcpExtListenDrops'
```

## Interfaces in depth

### Link speed, errors and drops
```
ip -s -s link show eth0                # detailed RX/TX errors and drops
ethtool eth0                           # speed, duplex, link detected
ethtool -S eth0 | grep -iE 'err|drop|crc'
ethtool -k eth0 | grep -E 'segmentation|offload'   # offloads (they skew tcpdump sizes)
cat /sys/class/net/eth0/statistics/rx_dropped
```

### Bridges, bonds and tunnels
```
sudo ip link add br0 type bridge && sudo ip link set eth1 master br0
bridge link; bridge fdb show br br0
sudo ip link add bond0 type bond mode active-backup
sudo ip link add gre1 type gre remote 203.0.113.5 local 198.51.100.7 ttl 64
sudo ip link add vxlan100 type vxlan id 100 dstport 4789 dev eth0
ip -d link show vxlan100               # -d: driver details
```

### WireGuard
```
sudo wg show
sudo wg-quick up wg0
ip -br addr show wg0
```

### Persistent settings
ip changes are lost at reboot; save them in the distribution's network config.
```
cat /etc/netplan/*.yaml && sudo netplan try    # Ubuntu (reverts unless confirmed)
nmcli con show; nmcli con mod eth0 ipv4.addresses 192.0.2.10/24 && nmcli con up eth0   # RHEL, Fedora
networkctl status eth0                         # systemd-networkd
```

## Routing in depth

### Policy routing: a second uplink
```
echo "100 sat" | sudo tee -a /etc/iproute2/rt_tables
sudo ip route add default via 10.99.0.1 dev wwan0 table sat
sudo ip rule add from 10.99.0.0/24 table sat
sudo ip rule add fwmark 0x1 table sat
ip route show table sat
ip route get 8.8.8.8 from 10.99.0.5
```

### Monitor changes live
```
ip monitor all                       # links, addresses, routes as they change
ip -ts monitor route
ss -tn -E                            # socket events (closed connections)
```

## Sockets in depth

### ss filters
```
ss -tn state syn-sent                  # connections that never complete
ss -tn state established '( dport = :9092 )' | wc -l   # clients connected to Kafka
ss -tan 'dst 10.20.0.0/16'
ss -ltn | awk 'NR>1 {print $4}' | sort -u
ss -tnpi 'sport = :8443'               # with process and TCP info
ss -K dst 10.20.0.99                   # kill matching sockets (needs root and kernel support)
```

### TCP states that point to problems
```
SYN-SENT     outbound connect gets no answer: firewall or host down
SYN-RECV     many of them: a SYN flood or a full accept queue
CLOSE-WAIT   piling up: the app does not close its sockets (a bug)
TIME-WAIT    many are normal on busy clients; reuse connections to reduce
Recv-Q > 0 on LISTEN   the accept queue is backing up: app too slow to accept
```
