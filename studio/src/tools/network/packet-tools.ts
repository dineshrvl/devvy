import { defineTool, type RunContext } from '~/core/types';

const run = (name: 'runDecoder' | 'runInternetChecksum' | 'runCrc' | 'runMac') =>
  async (ctx: RunContext) => (await import('./_packetRun'))[name](ctx);

const SAMPLE = `00 11 22 33 44 55 0a 0b 0c 0d 0e 0f 81 00 60 64
08 00 45 00 00 68 00 01 40 00 40 11 4e 32 c0 00
02 0a c6 33 64 14 08 68 08 68 00 54 cc 30 34 ff
00 44 0a 1b 2c 3d 00 00 00 85 01 10 09 00 45 00
00 3c 1c 46 40 00 40 06 de 67 0a 2d 00 07 5d b8
d8 22 9d 78 01 bb 3b 1e 7c 20 00 00 00 00 a0 02
fa f0 a4 96 00 00 02 04 05 78 04 02 08 0a 00 00
12 34 00 00 00 00 01 03 03 07`;

// Kept here (small) so the option list does not load the CRC module.
const CRC_CHOICES = [
  ['all', 'All of the list'], ['crc-32', 'CRC-32 (Ethernet, zip)'], ['crc-32c', 'CRC-32C (SCTP, iSCSI)'], ['crc-32-bzip2', 'CRC-32/BZIP2'], ['crc-32-mpeg2', 'CRC-32/MPEG-2'],
  ['crc-32-cksum', 'CRC-32/CKSUM (POSIX)'], ['crc-24-openpgp', 'CRC-24/OPENPGP'], ['crc-16-ibm-3740', 'CRC-16/IBM-3740 (CCITT-FALSE)'], ['crc-16-xmodem', 'CRC-16/XMODEM'],
  ['crc-16-kermit', 'CRC-16/KERMIT'], ['crc-16-ibm-sdlc', 'CRC-16/IBM-SDLC (X-25, HDLC)'], ['crc-16-arc', 'CRC-16/ARC'], ['crc-16-modbus', 'CRC-16/MODBUS'], ['crc-16-usb', 'CRC-16/USB'],
  ['crc-16-dnp', 'CRC-16/DNP'], ['crc-8-smbus', 'CRC-8/SMBUS'], ['crc-8-i-432-1', 'CRC-8/I-432-1 (ATM HEC)'], ['crc-8-maxim-dow', 'CRC-8/MAXIM-DOW'], ['crc-8-autosar', 'CRC-8/AUTOSAR'], ['custom', 'Custom parameters'],
].map(([value, label]) => ({ value, label }));

export default defineTool({
  id: 'packet-tools', name: 'Packet & Checksum Tools', category: 'devops', icon: 'Binary',
  description: 'Decode packet headers from hex (Ethernet, VLAN, MPLS, IPv4, IPv6, TCP, UDP, ICMP, GRE, GTP-U, VXLAN, DNS), Internet checksums, CRC-8/16/32 variants and MAC address formatting.',
  keywords: ['network', 'networking', 'packet', 'hex', 'header', 'protocol', 'wireshark', 'dissector'],
  modes: [
    { id: 'packet-decoder', name: 'Packet header decoder',
      description: 'Paste a packet as hex and see every header field, with checksums verified.',
      help: {
        summary: 'Decodes a packet pasted as hex, layer by layer: Ethernet, 802.1Q/802.1ad VLAN tags, MPLS, PPPoE, ARP, IPv4, IPv6 with extension headers, ICMP, ICMPv6, TCP with options, UDP, GRE, GTP-U (with extension headers such as the 5G PDU session container), VXLAN, DNS, and the first line of HTTP or a TLS ClientHello server name. IPv4, TCP, UDP and ICMP checksums are verified.',
        steps: ['Paste the bytes: plain hex, 0x lists, or a Wireshark, xxd or tcpdump -X dump (offsets and the ASCII column are ignored).', 'Leave "Starts with" on Detect, or say whether the bytes start at Ethernet or IP.', 'Read the fields; a value marked "(check)" is unusual or wrong.'],
        notes: ['Tunnels are followed: UDP 2152 is read as GTP-U, UDP 4789 and 8472 as VXLAN, and GRE by its protocol type.', 'Packets captured on the sending host often have wrong TCP and UDP checksums: the network card fills them in later (checksum offload).', 'Decoding is by the field layouts in the RFCs and 3GPP TS 29.281; it does not need the rest of the conversation.'],
      },
      keywords: ['decode packet', 'hex to packet', 'packet parser', 'header decoder', 'gtp-u decoder', 'ip header', 'tcp header', 'frame decoder'],
      inputs: [{ id: 'src', kind: 'code', label: 'Packet bytes in hex', sample: SAMPLE }],
      options: [{ id: 'start', label: 'Starts with', kind: 'select', default: 'auto', choices: [{ value: 'auto', label: 'Detect' }, { value: 'eth', label: 'Ethernet' }, { value: 'ip', label: 'IP (v4 or v6)' }, { value: 'sll', label: 'Linux cooked capture' }] }],
      run: run('runDecoder') },
    { id: 'internet-checksum', name: 'Internet checksum',
      description: 'RFC 1071 one\'s-complement checksum of hex bytes, and every checksum in a pasted packet.',
      help: {
        summary: 'Computes the 16-bit Internet checksum (RFC 1071) that IPv4, ICMP, TCP and UDP use, over the bytes you paste. If the bytes are a whole packet, every checksum in it is verified too, TCP and UDP with their pseudo-headers.',
        example: { input: '45 00 00 73 00 00 40 00 40 11 00 00 c0 a8 00 01 c0 a8 00 c7', output: 'Checksum: 0xb861' },
        notes: ['To compute a header\'s checksum, paste it with the checksum field set to 00 00. Pasting a header with its checksum in gives a sum of 0xFFFF when it is correct.', 'An odd number of bytes is padded with a zero byte, as the RFC says.'],
      },
      keywords: ['ip checksum', 'tcp checksum', 'udp checksum', 'icmp checksum', 'rfc 1071', 'ones complement'],
      inputs: [{ id: 'src', kind: 'code', label: 'Bytes in hex', sample: '45 00 00 73 00 00 40 00 40 11 00 00 c0 a8 00 01 c0 a8 00 c7' }],
      run: run('runInternetChecksum') },
    { id: 'crc-calculator', name: 'CRC calculator',
      description: 'CRC-8, CRC-16, CRC-24 and CRC-32 variants (or custom parameters) of text or hex.',
      help: {
        summary: 'Computes cyclic redundancy checks of text or hex bytes with the named algorithms of the reveng CRC catalogue (CRC-32 as in Ethernet, CRC-32C, the CRC-16 family including CCITT, Modbus and X.25, several CRC-8s), or with your own width, polynomial, initial value, reflection and final XOR.',
        example: { input: '123456789', output: 'CRC-32 0xCBF43926, CRC-16/MODBUS 0x4B37, CRC-16/IBM-3740 0x29B1' },
        notes: ['Every algorithm\'s check value (its CRC of the text 123456789) matches the catalogue; the tests confirm each one.', 'Many algorithms share a name: "CRC-16-CCITT" may mean IBM-3740 (init FFFF), XMODEM (init 0) or KERMIT (reflected). Compare check values to be sure.', 'Text is read as UTF-8. Choose "Hex bytes" for binary data.'],
      },
      keywords: ['crc32', 'crc16', 'crc8', 'crc-ccitt', 'modbus crc', 'fcs', 'cyclic redundancy check', 'checksum'],
      inputs: [{ id: 'src', kind: 'code', label: 'Data', sample: '123456789' }],
      options: [{ id: 'as', label: 'Data is', kind: 'select', default: 'text', choices: [{ value: 'text', label: 'Text (UTF-8)' }, { value: 'hex', label: 'Hex bytes' }] },
        { id: 'algo', label: 'Algorithm', kind: 'select', default: 'all', choices: CRC_CHOICES },
        { id: 'width', label: 'Width', kind: 'number', default: 16, min: 1, max: 32, step: 1, unit: 'bits', showIf: (o) => o.algo === 'custom' },
        { id: 'poly', label: 'Polynomial (hex)', kind: 'text', default: '1021', showIf: (o) => o.algo === 'custom' },
        { id: 'init', label: 'Initial value (hex)', kind: 'text', default: 'FFFF', showIf: (o) => o.algo === 'custom' },
        { id: 'xorout', label: 'Final XOR (hex)', kind: 'text', default: '0', showIf: (o) => o.algo === 'custom' },
        { id: 'refin', label: 'Reflect input', kind: 'toggle', default: false, showIf: (o) => o.algo === 'custom' },
        { id: 'refout', label: 'Reflect output', kind: 'toggle', default: false, showIf: (o) => o.algo === 'custom' }],
      run: run('runCrc') },
    { id: 'mac-address-tools', name: 'MAC address formatter',
      description: 'Validate and reformat a list of MAC addresses, with unicast/multicast, local/universal and EUI-64.',
      help: {
        summary: 'Reads MAC addresses in any common notation, one per line, and writes them in the form you choose (colons, hyphens, Cisco dots or bare hex). For each it says whether it is unicast or multicast, universally or locally administered (randomised addresses on phones and laptops are local), which reserved block it is in, its OUI, and its IPv6 EUI-64 link-local address.',
        notes: ['No vendor lookup: the IEEE OUI registry is published without a licence that allows bundling it here, so the OUI is shown but not named. Look it up at the IEEE registry search.', 'The I/G bit (multicast) and U/L bit (local) are the two low bits of the first byte (IEEE Std 802-2014).'],
      },
      keywords: ['mac address', 'mac format', 'cisco mac', 'oui', 'locally administered', 'random mac', 'mac validate'],
      inputs: [{ id: 'src', kind: 'code', label: 'MAC addresses, one per line', sample: '00:1A:2B:3C:4D:5E\n001a.2b3c.4d5f\n3a-5f-11-22-33-44\n01:00:5e:00:00:fb\n33:33:00:00:00:01\nff:ff:ff:ff:ff:ff\n00:1A:2B:3C:4D' }],
      options: [{ id: 'style', label: 'Write as', kind: 'select', default: 'colon', choices: [{ value: 'colon', label: '00:1a:2b:3c:4d:5e' }, { value: 'hyphen', label: '00-1a-2b-3c-4d-5e' }, { value: 'dot', label: '001a.2b3c.4d5e (Cisco)' }, { value: 'bare', label: '001a2b3c4d5e' }] },
        { id: 'upper', label: 'Upper case', kind: 'toggle', default: false }],
      run: run('runMac') },
  ],
});
