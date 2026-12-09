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
