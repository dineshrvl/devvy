import { defineTool, type OptionSpec, type RunContext } from '~/core/types';

type Fn = 'runPingHost' | 'runTraceHost' | 'runDns' | 'runTcp' | 'runTls' | 'runInterfaces';
const run = (name: Fn) => async (ctx: RunContext) => (await import('./_diagRun'))[name](ctx);

const host = (def = 'example.com'): OptionSpec => ({ id: 'host', label: 'Host', kind: 'text', default: def, placeholder: 'host name or IP address' });
const family: OptionSpec = { id: 'family', label: 'IP version', kind: 'select', default: 'any', choices: [{ value: 'any', label: 'Either' }, { value: '4', label: 'IPv4' }, { value: '6', label: 'IPv6' }] };
const DNS_TYPES = ['A', 'AAAA', 'CNAME', 'MX', 'NS', 'TXT', 'SOA', 'PTR', 'SRV', 'CAA', 'DS', 'DNSKEY', 'HTTPS', 'SVCB', 'TLSA', 'NAPTR'];
const ENGINE_NOTE = 'Runs from this computer through the Devvy engine, in the desktop app or VS Code. It is never available on the public website, nor to websites connected to the engine.';

export default defineTool({
  id: 'network-diagnostics', name: 'Network Diagnostics', category: 'devops', icon: 'Radar', needsBackend: true,
  description: 'Ping, traceroute, DNS lookup, TCP port check, TLS certificate check and the network interfaces of this computer.',
  keywords: ['network', 'networking', 'ping', 'traceroute', 'tracert', 'dns', 'dig', 'nslookup', 'port check', 'tls', 'ssl certificate', 'ifconfig', 'ipconfig', 'troubleshooting'],
  help: {
    summary: 'Everyday network checks run from your own computer, with the results parsed into tables and charts: reachability and latency, the path, name resolution, whether a port is open, and what certificate a server presents.',
    notes: [ENGINE_NOTE,
      'Host names are checked before anything runs (letters, digits, dashes and dots, or an IP address), and the programs are started without a shell, so nothing typed here can run as a command.',
      'Checks are rate limited (for example 20 pings and 6 traceroutes a minute) and every check has a time limit.',
      'ping and traceroute use the programs installed on this computer (on Linux, traceroute may need installing).'],
  },
  modes: [
    { id: 'ping-host', name: 'Ping', runsOn: 'backend', description: 'Ping a host from this computer and chart round-trip time, jitter and loss.',
      help: { summary: 'Runs the system ping and parses its output: round-trip time per reply, jitter and loss, as in Ping Output Parser.', notes: [ENGINE_NOTE, 'Some hosts and firewalls drop ICMP echo: no reply is not proof that a host is down. Try the TCP port check.'] },
      keywords: ['icmp echo', 'latency test', 'reachability'],
      options: [host(), { id: 'count', label: 'Pings', kind: 'number', default: 10, min: 1, max: 50 }, family],
      run: run('runPingHost') },
    { id: 'traceroute-host', name: 'Traceroute', runsOn: 'backend', description: 'Trace the path to a host from this computer, hop by hop, with latency per hop.',
      help: { summary: 'Runs traceroute (tracert on Windows) and parses it into a table and chart of hops.', notes: [ENGINE_NOTE, 'Routers often rate-limit or drop the replies traceroute relies on; a "*" hop, or a slow hop followed by fast ones, usually is not a problem on the path.'] },
      keywords: ['tracert', 'path', 'hops', 'route trace'],
      options: [host(), { id: 'maxHops', label: 'Maximum hops', kind: 'number', default: 30, min: 1, max: 64 }, family],
      run: run('runTraceHost') },
    { id: 'dns-lookup', name: 'DNS lookup', runsOn: 'backend', description: 'Look up DNS records of any type, from the system resolver or a server you choose.',
      help: { summary: 'Asks DNS for records of one type, like dig. Choose a server to compare what different resolvers answer. PTR takes an IP address and looks up its reverse name.', notes: [ENGINE_NOTE] },
      keywords: ['dig', 'nslookup', 'host', 'mx lookup', 'txt record', 'reverse dns', 'ptr'],
      options: [{ id: 'name', label: 'Name', kind: 'text', default: 'example.com' },
        { id: 'type', label: 'Record type', kind: 'select', default: 'A', choices: DNS_TYPES.map((t) => ({ value: t, label: t })) },
        { id: 'server', label: 'DNS server (optional IP address)', kind: 'text', default: '', placeholder: 'system resolver' }],
      run: run('runDns') },
    { id: 'tcp-port-check', name: 'TCP port check', runsOn: 'backend', description: 'Check whether a TCP port on a host accepts connections, and how long connecting takes.',
      help: { summary: 'Opens one TCP connection and closes it. "Refused" means the host answered but nothing listens; "timed out" usually means a firewall drops the packets.', notes: [ENGINE_NOTE, 'One port per check: this is not a port scanner.'] },
      keywords: ['port open', 'telnet', 'nc', 'netcat', 'firewall test', 'connectivity'],
      options: [host(), { id: 'port', label: 'Port', kind: 'number', default: 443, min: 1, max: 65535 }, { id: 'timeout', label: 'Time limit', kind: 'number', default: 5, min: 0.5, max: 30, unit: 's' }],
      run: run('runTcp') },
    { id: 'tls-certificate-check', name: 'TLS certificate check', runsOn: 'backend', description: 'See the certificate a server presents: names, issuer, expiry, key, and whether it is trusted.',
      help: { summary: 'Connects with TLS, checks the certificate against this computer\'s trusted roots and the host name, and shows it even when it is not trusted, with the reason.', notes: [ENGINE_NOTE, 'Server name (SNI) lets you ask for another name\'s certificate on the same address.'] },
      keywords: ['ssl check', 'certificate expiry', 'https certificate', 'sni', 'x509'],
      options: [host(), { id: 'port', label: 'Port', kind: 'number', default: 443, min: 1, max: 65535 }, { id: 'sni', label: 'Server name (SNI, optional)', kind: 'text', default: '' }],
      run: run('runTls') },
    { id: 'network-interfaces', name: 'Network interfaces', runsOn: 'backend', description: 'This computer\'s network interfaces: state, MTU, speed, MAC and addresses.',
      help: { summary: 'Lists the interfaces of this computer, like ip address, ifconfig or ipconfig.', notes: [ENGINE_NOTE, 'Speed and state need the psutil package in the engine; without it on Linux the list comes from "ip -j address".'] },
      keywords: ['ipconfig', 'ifconfig', 'ip address', 'nic', 'mtu'],
      run: run('runInterfaces') },
  ],
});
