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
