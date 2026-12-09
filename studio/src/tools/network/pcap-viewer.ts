import { defineTool } from '~/core/types';

export default defineTool({
  id: 'pcap-viewer', name: 'Packet Capture Viewer', category: 'devops', icon: 'FileSearch',
  description: 'Open a pcap or pcapng capture in the browser: packet list, conversations, protocol breakdown, throughput over time and TCP retransmission hints, with CSV export.',
  keywords: ['network', 'networking', 'pcap', 'pcapng', 'wireshark', 'tcpdump', 'capture', 'packet capture', 'sniffer'],
  modes: [
    { id: 'pcap-viewer', name: 'Packet Capture Viewer',
      help: {
        summary: 'Reads a capture made with tcpdump, Wireshark, dumpcap or tshark, on this device: nothing is uploaded and nothing is captured. It lists the packets with their decoded headers, the conversations with bytes and rates each way, the protocol mix, the throughput of the largest conversations over time, and TCP hints: retransmissions, out-of-order segments, gaps, duplicate ACKs and zero windows.',
        steps: ['Choose a .pcap, .pcapng or .cap file.', 'Narrow it with a filter if you like, such as: tcp port 443, host 10.0.0.5, udp not dns, gtp.', 'Use the tabs; each table exports to CSV.'],
        notes: [
          'Reads Ethernet, raw IP, Linux cooked (v1 and v2) and loopback captures; decodes VLAN, MPLS, PPPoE, IPv4, IPv6, TCP, UDP, ICMP, GRE, GTP-U, VXLAN, DNS, HTTP request lines and TLS server names. Tunnelled traffic is grouped by its inner addresses.',
          'Up to 512 MB and 2 million packets; the packet table shows the first 2,000 rows on screen and exports up to 200,000.',
          'The filter is a small subset of capture-filter words, all of which must match: tcp, udp, icmp, icmpv6, arp, dns, http, tls, gre, esp, gtp, vxlan, vlan, mpls, ipv4, ipv6, host X, src X, dst X, port N, net A.B.C.D/N, and "not" before any of them. It is not the full Wireshark display filter language.',
          'TCP hints are heuristics like Wireshark\'s: a segment below the highest sequence seen is a retransmission, unless it fills a gap within the handshake RTT (or 3 ms), when it is out of order. Where the capture was taken matters: a gap means data was lost before the capture point, or the capture itself dropped packets.',
          'Checksums wrong only on one host\'s outgoing packets are usually checksum offload, not a fault.',
        ],
      },
      keywords: ['open pcap', 'pcap reader', 'pcapng viewer', 'tcp retransmission', 'conversation statistics', 'protocol hierarchy', 'throughput graph', 'tcpdump file'],
      inputs: [{ id: 'file', kind: 'file', accept: '.pcap,.pcapng,.cap,.dmp,application/vnd.tcpdump.pcap', hint: 'pcap or pcapng, up to 512 MB', reject: 'Choose a pcap or pcapng capture file.' }],
      options: [{ id: 'filter', label: 'Filter', kind: 'text', default: '', placeholder: 'tcp port 443 and not host 10.0.0.1', help: 'Words that must all match: tcp, udp, dns, gtp, host X, port N, net 10.0.0.0/8, not arp.' },
        { id: 'bin', label: 'Throughput bin', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Automatic' }, { value: '0.001', label: '1 ms' }, { value: '0.01', label: '10 ms' }, { value: '0.1', label: '100 ms' }, { value: '1', label: '1 s' }, { value: '10', label: '10 s' }] }],
      run: async (ctx) => (await import('./_pcapRun')).runPcap(ctx) },
  ],
});
