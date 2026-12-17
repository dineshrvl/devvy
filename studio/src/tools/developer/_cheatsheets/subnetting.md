---
lang: plaintext
docs: RFC 4632 (CIDR) | https://www.rfc-editor.org/rfc/rfc4632
docs: RFC 1918 (private IPv4) | https://www.rfc-editor.org/rfc/rfc1918
docs: IANA IPv4 special-purpose registry | https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml
docs: IANA IPv6 special-purpose registry | https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry.xhtml
---
IPv4 and IPv6 subnetting: the CIDR table, reserved ranges, and how to work out network, broadcast and host ranges in your head. The JavaScript examples run here, so change the address and run again. For a full calculator open the Subnet calculator.

## IPv4 CIDR table

### Prefix, mask and size
Usable hosts = addresses - 2 (network and broadcast), except /31 (point-to-point links, 2 usable) and /32 (one host).
```
CIDR  Mask              Addresses     Usable    Wildcard
/8    255.0.0.0         16,777,216    16,777,214  0.255.255.255
/12   255.240.0.0        1,048,576     1,048,574  0.15.255.255
/16   255.255.0.0           65,536        65,534  0.0.255.255
/17   255.255.128.0         32,768        32,766  0.0.127.255
/18   255.255.192.0         16,384        16,382  0.0.63.255
/19   255.255.224.0          8,192         8,190  0.0.31.255
/20   255.255.240.0          4,096         4,094  0.0.15.255
/21   255.255.248.0          2,048         2,046  0.0.7.255
/22   255.255.252.0          1,024         1,022  0.0.3.255
/23   255.255.254.0            512           510  0.0.1.255
/24   255.255.255.0            256           254  0.0.0.255
/25   255.255.255.128          128           126  0.0.0.127
/26   255.255.255.192           64            62  0.0.0.63
/27   255.255.255.224           32            30  0.0.0.31
/28   255.255.255.240           16            14  0.0.0.15
/29   255.255.255.248            8             6  0.0.0.7
/30   255.255.255.252            4             2  0.0.0.3
/31   255.255.255.254            2             2  0.0.0.1   (RFC 3021 point-to-point)
/32   255.255.255.255            1             1  0.0.0.0
```

### Mask octet values
The only values a mask octet can take, and the block size each gives.
```
Bits  Octet  Block size
1     128    128
2     192     64
3     224     32
4     240     16
5     248      8
6     252      4
7     254      2
8     255      1
```

### Powers of two
```
2^1=2  2^2=4  2^3=8  2^4=16  2^5=32  2^6=64  2^7=128  2^8=256
2^9=512  2^10=1,024  2^11=2,048  2^12=4,096  2^13=8,192  2^14=16,384
2^15=32,768  2^16=65,536  2^24=16,777,216  2^32=4,294,967,296
```

## Quick math

### Find the network, broadcast and range
Work in the "interesting" octet, where the mask is neither 255 nor 0.
```
Address 172.16.45.130/26
1. /26 -> mask 255.255.255.192, interesting octet is the 4th, block size 256-192 = 64
2. Blocks in the 4th octet: 0, 64, 128, 192.   130 falls in the 128 block
3. Network   172.16.45.128
4. Broadcast 172.16.45.191   (next block 192, minus 1)
5. Hosts     172.16.45.129 - 172.16.45.190   (62 usable)
```

### A larger example
```
Address 10.20.77.9/20
1. /20 -> 255.255.240.0, interesting octet is the 3rd, block size 256-240 = 16
2. Blocks: 0, 16, 32, 48, 64, 80 ...   77 falls in the 64 block
3. Network   10.20.64.0
4. Broadcast 10.20.79.255
5. Hosts     10.20.64.1 - 10.20.79.254   (4,094 usable)
```

### Split a network into subnets
Borrowing n bits gives 2^n subnets, each half the size per bit.
```
10.0.0.0/24 into 4 subnets: borrow 2 bits -> /26, block 64
  10.0.0.0/26   10.0.0.64/26   10.0.0.128/26   10.0.0.192/26
10.0.0.0/16 into /24s: 2^8 = 256 subnets
How big for 500 hosts? 2^9 = 512 >= 502 -> /23 (32 - 9)
How big for 30 hosts?  2^5 = 32 >= 32  -> /27
```

### Is this address in that network?
Apply the mask to both and compare. 10.1.5.200 in 10.1.4.0/23? Mask 255.255.254.0: 5 AND 254 = 4, so yes.
```js run=js
const toInt = (ip) => ip.split('.').reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
const inCidr = (ip, cidr) => {
  const [net, bits] = cidr.split('/');
  const mask = bits === '0' ? 0 : (~0 << (32 - Number(bits))) >>> 0;
  return ((toInt(ip) & mask) >>> 0) === ((toInt(net) & mask) >>> 0);
};
console.log(inCidr('10.1.5.200', '10.1.4.0/23'));   // true
console.log(inCidr('10.1.6.1', '10.1.4.0/23'));     // false
console.log(inCidr('192.168.1.7', '0.0.0.0/0'));    // true
```

### Calculate a subnet
```js run=js
const toInt = (ip) => ip.split('.').reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
const toIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
function subnet(cidr) {
  const [ip, b] = cidr.split('/'); const bits = Number(b);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  const network = (toInt(ip) & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const size = 2 ** (32 - bits);
  return {
    network: toIp(network), broadcast: toIp(broadcast), mask: toIp(mask), wildcard: toIp(~mask >>> 0),
    first: toIp(bits >= 31 ? network : network + 1), last: toIp(bits >= 31 ? broadcast : broadcast - 1),
    usable: bits >= 31 ? size : size - 2,
  };
}
console.log(subnet('172.16.45.130/26'));
console.log(subnet('10.20.77.9/20'));
```

### Split into equal subnets
```js run=js
const toInt = (ip) => ip.split('.').reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
const toIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
function split(cidr, newBits) {
  const [ip, b] = cidr.split('/'); const bits = Number(b);
  const start = (toInt(ip) >>> (32 - bits)) << (32 - bits) >>> 0;
  const count = 2 ** (newBits - bits), step = 2 ** (32 - newBits);
  return Array.from({ length: count }, (_, i) => `${toIp(start + i * step)}/${newBits}`);
}
console.log(split('10.0.0.0/24', 26).join('  '));
console.log(split('10.10.0.0/22', 24).join('  '));
```

### Supernetting (route summarisation)
Find the longest prefix shared by all networks.
```
192.168.0.0/24 + 192.168.1.0/24 + 192.168.2.0/24 + 192.168.3.0/24
3rd octets 0-3 in binary: 000000 00 .. 000000 11 -> first 22 bits match
Summary: 192.168.0.0/22
```

## Reserved IPv4 ranges

### Private and special addresses
```
10.0.0.0/8          private (RFC 1918)
172.16.0.0/12       private: 172.16.0.0 - 172.31.255.255
192.168.0.0/16      private
100.64.0.0/10       carrier-grade NAT shared space (RFC 6598); also Tailscale
127.0.0.0/8         loopback
169.254.0.0/16      link-local (no DHCP answer); 169.254.169.254 is the cloud metadata service
0.0.0.0/8           "this network"; 0.0.0.0 as a listen address means every interface
224.0.0.0/4         multicast (224.0.0.0 - 239.255.255.255)
240.0.0.0/4         reserved; 255.255.255.255 limited broadcast
192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24   documentation examples (TEST-NET)
198.18.0.0/15       benchmark testing
```

### Cloud and container defaults
Avoid overlapping these when you plan VPCs, VPNs and Docker networks.
```
172.17.0.0/16       Docker default bridge (docker0); new networks take 172.18+ and 192.168.x
10.96.0.0/12        Kubernetes default service CIDR (kubeadm)
10.244.0.0/16       Flannel pod network default
172.31.0.0/16       AWS default VPC
AWS subnets: 5 addresses reserved (network, +1 router, +2 DNS, +3 future, broadcast)
Azure subnets: 5 reserved too; GCP: 4
```

### Classful history (still used in conversation)
```
Class A  0.0.0.0   - 127.255.255.255   default /8
Class B  128.0.0.0 - 191.255.255.255   default /16
Class C  192.0.0.0 - 223.255.255.255   default /24
Class D  224.0.0.0 - 239.255.255.255   multicast
Class E  240.0.0.0 - 255.255.255.255   reserved
```

## IPv6

### Notation
128 bits written as eight groups of four hex digits. Drop leading zeros in a group, and replace one run of zero groups with ::.
```
2001:0db8:0000:0000:0000:ff00:0042:8329
2001:db8:0:0:0:ff00:42:8329
2001:db8::ff00:42:8329            :: only once per address
::1                               loopback
::                                unspecified (all zeros)
[2001:db8::1]:8443                with a port, in URLs
fe80::1%eth0                      link-local with the interface (zone)
```

### Common prefix sizes
A /64 is the standard size for one LAN segment (SLAAC needs it). Sites usually get a /48 or /56.
```
/32    an ISP or large organisation's allocation
/48    a site: 65,536 /64 subnets
/56    a home or small site: 256 /64 subnets
/64    one subnet (LAN, VLAN): 2^64 addresses
/127   point-to-point link (RFC 6164)
/128   a single address (loopback, host route)
Each hex digit is 4 bits: /48 -> /52 -> /56 -> /60 -> /64 step one digit at a time
```

### Special IPv6 ranges
```
2000::/3        global unicast (public)
fc00::/7        unique local addresses (ULA); in practice fd00::/8 with a random 40-bit ID
fe80::/10       link-local (every interface has one)
ff00::/8        multicast; ff02::1 all nodes, ff02::2 all routers
2001:db8::/32   documentation
64:ff9b::/96    NAT64 well-known prefix
::ffff:0:0/96   IPv4-mapped (::ffff:192.0.2.1)
2002::/16       6to4 (deprecated)
```

### Split an IPv6 /48 into /64s
```
Site prefix 2001:db8:abcd::/48
The 4th group is yours: 2001:db8:abcd:0000::/64 to 2001:db8:abcd:ffff::/64
VLAN 10 -> 2001:db8:abcd:10::/64   (using the VLAN number as the subnet ID is easy to read)
VLAN 200 -> 2001:db8:abcd:200::/64
```

## Tools

### Commands
```shell
ipcalc 192.168.10.37/27                    # Debian/Ubuntu ipcalc
sipcalc 2001:db8::/48
python3 -c "import ipaddress as i; n=i.ip_network('10.0.0.0/22'); print(n.netmask, n.num_addresses, list(n.subnets(new_prefix=24)))"
python3 -c "import ipaddress as i; print(i.ip_address('10.1.5.200') in i.ip_network('10.1.4.0/23'))"
ip -4 addr show; ip -6 addr show
ip route get 10.20.30.40                   # which route and interface would be used
```
