---
lang: shell
docs: iperf3 documentation | https://software.es.net/iperf/invoking.html
---
iperf3 3.x measures throughput between two machines: one runs the server, the other the client. Commands are for copying; paste the output (or --json) into Network Test Results for charts.

## Basics

### Server and client
```
iperf3 -s                         # server, port 5201
iperf3 -s -p 5202 -D              # another port, as a daemon
iperf3 -c 192.0.2.10              # client: 10 s TCP test, client -> server
iperf3 -c 192.0.2.10 -t 30 -i 5   # 30 s, report every 5 s
```

### Direction
```
iperf3 -c 192.0.2.10 -R           # reverse: server -> client (download)
iperf3 -c 192.0.2.10 --bidir      # both directions at once
```

### Parallel streams and window
```
iperf3 -c 192.0.2.10 -P 8         # 8 parallel streams (fills fat or lossy links)
iperf3 -c 192.0.2.10 -w 4M        # socket buffer / TCP window
iperf3 -c 192.0.2.10 -M 1400      # MSS
iperf3 -c 192.0.2.10 -C bbr       # congestion control (Linux)
```

## UDP

### Bitrate, loss and jitter
UDP sends at the rate you set (default 1 Mbit/s): the report shows loss and jitter.
```
iperf3 -c 192.0.2.10 -u -b 100M
iperf3 -c 192.0.2.10 -u -b 0               # as fast as possible
iperf3 -c 192.0.2.10 -u -b 20M -l 1200     # datagram size
iperf3 -c 192.0.2.10 -u -b 5M -R           # receive
```

## Output and options

### Machine-readable output
```
iperf3 -c 192.0.2.10 -J > result.json
iperf3 -c 192.0.2.10 -J | jq '.end.sum_received.bits_per_second / 1e6'
iperf3 -c 192.0.2.10 --logfile run.log --timestamps
```

### Other useful options
```
iperf3 -c 192.0.2.10 -6                  # IPv6
iperf3 -c 192.0.2.10 -B 192.0.2.20       # bind to a local address
iperf3 -c 192.0.2.10 -n 1G               # send 1 GB instead of timing
iperf3 -c 192.0.2.10 -O 3                # omit the first 3 s (TCP slow start)
iperf3 -c 192.0.2.10 -Z                  # zero copy, less CPU
iperf3 -c 192.0.2.10 --get-server-output
```

### Reading the result
```
[ ID] Interval           Transfer     Bitrate         Retr
[  5]   0.00-10.00  sec  1.09 GBytes   938 Mbits/sec   12   sender
[  5]   0.00-10.04  sec  1.09 GBytes   934 Mbits/sec        receiver
# Retr: TCP retransmissions. For UDP, look at Jitter and Lost/Total Datagrams.
```

### Public servers and firewalls
Open TCP and UDP 5201 on the server. Public iperf3 servers exist but are often busy: test between your own machines.
```
sudo ufw allow 5201
```

## Testing over satellite and other long links

### Long round trips need big windows
TCP throughput is capped near window / RTT. On a 600 ms geostationary path a 4 MB window allows about 55 Mbit/s per stream, so raise the window, add streams, or test with UDP.
```
# bandwidth-delay product: rate (bit/s) x RTT (s) / 8 = bytes in flight
# 100 Mbit/s x 0.6 s / 8 = 7.5 MB
iperf3 -c 192.0.2.10 -w 8M -t 60 -O 5
iperf3 -c 192.0.2.10 -P 4 -w 4M -t 60
sysctl net.ipv4.tcp_rmem net.ipv4.tcp_wmem net.core.rmem_max   # Linux limits on -w
sudo sysctl -w net.core.rmem_max=33554432 net.core.wmem_max=33554432
```

### Measure capacity with UDP, then step up
Increase -b until loss starts: the last clean rate is the usable capacity. UDP floods can hurt a shared link, so keep tests short.
```
for r in 5M 10M 20M 40M; do iperf3 -c 192.0.2.10 -u -b $r -t 10 -l 1200 | tail -4; done
iperf3 -c 192.0.2.10 -u -b 20M --pacing-timer 1000 -t 30
```

### Compare congestion control
```
sysctl net.ipv4.tcp_available_congestion_control
iperf3 -c 192.0.2.10 -C cubic -t 30 -O 5
iperf3 -c 192.0.2.10 -C bbr -t 30 -O 5
```

## More options

### Server options
```
iperf3 -s -1                       # handle one test, then exit
iperf3 -s --idle-timeout 60        # drop a stuck client
iperf3 -s -B 10.0.0.5              # listen on one address
iperf3 -s --rsa-private-key-path private.pem --authorized-users-path users.csv   # require a login
iperf3 -s --forceflush             # flush output immediately (logs, containers)
```

### Client options worth knowing
```
iperf3 -c host -t 0                # run until Ctrl+C
iperf3 -c host -b 50M              # cap a TCP test at 50 Mbit/s
iperf3 -c host -S 0xb8             # set DSCP EF (46) to test QoS marking
iperf3 -c host --cport 40000       # fixed client port (firewall rules)
iperf3 -c host -f m                # always Mbit/s (-f M for MByte/s)
iperf3 -c host -p 5202 --connect-timeout 3000
```

### Several tests at once
One iperf3 server handles one test at a time; run one server per port for parallel clients.
```
for p in 5201 5202 5203; do iperf3 -s -p $p -D; done
iperf3 -c host -p 5202 &
iperf3 -c host -p 5203 &
```

### In a container or Kubernetes
```
docker run --rm -p 5201:5201 -p 5201:5201/udp networkstatic/iperf3 -s
kubectl run iperf-srv --image=networkstatic/iperf3 --port=5201 -- -s
kubectl run iperf-cli --rm -it --image=networkstatic/iperf3 -- -c "$(kubectl get pod iperf-srv -o jsonpath='{.status.podIP}')"
```

### Pull numbers from JSON output
```
iperf3 -c host -J | jq '{sent_mbps: (.end.sum_sent.bits_per_second/1e6), recv_mbps: (.end.sum_received.bits_per_second/1e6), retransmits: .end.sum_sent.retransmits}'
iperf3 -c host -u -b 10M -J | jq '.end.sum | {jitter_ms, lost_percent}'
iperf3 -c host -J | jq -r '.intervals[] | [.sum.start, (.sum.bits_per_second/1e6)] | @tsv'
```

### Common errors
```
unable to connect to server: Connection refused     # server not running or firewall
the server is busy running a test                   # one test at a time: wait or use another port
unable to set socket buffer size                    # -w larger than rmem_max / wmem_max
control socket has closed unexpectedly              # a middlebox or NAT timed out the control connection
```
