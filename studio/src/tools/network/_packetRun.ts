/** Header decoder, checksums, CRCs and MAC address tools (packet-tools.ts). */
import { Idle, type Output, type RunContext } from '~/core/types';
import { hex16, internetChecksum, onesSum, parseHex } from './_checksum';
import { CRCS, crc, crcHex } from './_crc';
import { decode, type Start } from './_packet';
import { eui64, macInfo, macText, parseMac, type MacStyle } from './_mac';

function bytesIn(ctx: RunContext, id = 'src'): Uint8Array {
  const s = ctx.input[id] ?? '';
  if (!s.trim()) throw new Idle();
  const b = parseHex(s);
  if (!b.length) throw new Idle();
  return b;
}

export function runDecoder(ctx: RunContext): Output {
  const b = bytesIn(ctx);
  const d = decode(b, String(ctx.opt.start ?? 'auto') as Start, true);
  const s = d.summary;
  const rows = d.fields.map((f) => [f.layer, f.name, f.value + (f.warn ? '  (check)' : ''), f.offset, f.length]);
  return { kind: 'multi', parts: [
    { title: 'Fields', output: { kind: 'table', filename: 'packet.csv', columns: ['Layer', 'Field', 'Value', 'Offset', 'Bytes'], rows } },
    { title: 'Summary', output: { kind: 'kv', rows: [
      { label: 'Layers', value: s.layers.join(' / ') || '(none)' },
      { label: 'Info', value: s.info || '-' },
      ...(s.src ? [{ label: 'Source', value: `${s.src}${s.sport !== undefined ? ` port ${s.sport}` : ''}` }, { label: 'Destination', value: `${s.dst}${s.dport !== undefined ? ` port ${s.dport}` : ''}` }] : []),
      ...(s.tunnel ? [{ label: 'Outer (tunnel) addresses', value: s.tunnel }] : []),
      { label: 'Bytes', value: String(b.length) },
      { label: 'Problems', value: s.errors.length ? s.errors.join('; ') : 'None' },
    ] } },
  ] };
}

export function runInternetChecksum(ctx: RunContext): Output {
  const b = bytesIn(ctx);
  const sum = onesSum(b);
  const ck = internetChecksum(b);
  const rows = [
    { label: 'Checksum', value: hex16(ck), hint: 'One\'s complement of the one\'s-complement sum of 16-bit words (RFC 1071). Put this in the checksum field (with that field zeroed when summing).' },
    { label: 'One\'s-complement sum', value: hex16(sum) },
    { label: 'Verifies as', value: sum === 0xffff ? 'Correct (the data includes a valid checksum: the sum is 0xFFFF)' : 'Not a checksummed block (sum is not 0xFFFF)' },
    { label: 'Bytes', value: `${b.length}${b.length % 2 ? ' (odd: padded with one zero byte)' : ''}` },
  ];
  // A whole packet: check every checksum the decoder knows.
  const d = decode(b, 'auto', true);
  const checks = d.fields.filter((f) => /checksum/i.test(f.name));
  return { kind: 'multi', parts: [
    { title: 'Checksum', output: { kind: 'kv', hero: true, rows } },
    ...(checks.length && d.summary.layers.length > 1 ? [{ title: 'Checks in the packet', output: { kind: 'table' as const, columns: ['Layer', 'Field', 'Value'], rows: checks.map((f) => [f.layer, f.name, f.value]) } }] : []),
  ] };
}

function crcData(ctx: RunContext): Uint8Array {
  const s = ctx.input.src ?? '';
  if (!s) throw new Idle();
  return ctx.opt.as === 'hex' ? parseHex(s) : new TextEncoder().encode(s);
}

export function runCrc(ctx: RunContext): Output {
  const data = crcData(ctx);
  const pick = String(ctx.opt.algo ?? 'all');
  if (pick === 'custom') {
    const width = Math.round(Number(ctx.opt.width));
    if (!(width >= 1 && width <= 32)) throw new Error('Width must be 1 to 32 bits.');
    const h = (id: string) => { const t = String(ctx.opt[id] ?? '0').trim().replace(/^0x/i, ''); if (!/^[0-9a-f]+$/i.test(t)) throw new Error(`${id} must be hex.`); const v = parseInt(t, 16); if (v >= 2 ** width) throw new Error(`${id} is wider than ${width} bits.`); return v; };
    const spec = { width, poly: h('poly'), init: h('init'), xorout: h('xorout'), refin: !!ctx.opt.refin, refout: !!ctx.opt.refout };
    const v = crc(spec, data);
    return { kind: 'kv', hero: true, rows: [
      { label: 'CRC', value: crcHex(v, width) }, { label: 'Decimal', value: String(v) },
      { label: 'Check value ("123456789")', value: crcHex(crc(spec, new TextEncoder().encode('123456789')), width), hint: 'Compare with the catalogue entry to confirm the parameters' },
    ] };
  }
  const list = pick === 'all' ? CRCS : CRCS.filter((c) => c.id === pick);
  return { kind: 'table', filename: 'crc.csv', columns: ['Algorithm', 'CRC', 'Decimal', 'Width', 'Poly', 'Init', 'RefIn', 'RefOut', 'XorOut', 'Used in'],
    rows: list.map((c) => { const v = crc(c, data); return [c.name, crcHex(v, c.width), v, c.width, crcHex(c.poly, c.width), crcHex(c.init, c.width), c.refin ? 'yes' : 'no', c.refout ? 'yes' : 'no', crcHex(c.xorout, c.width), c.use ?? '']; }) };
}

export function runMac(ctx: RunContext): Output {
  const s = ctx.input.src ?? '';
  if (!s.trim()) throw new Idle();
  const style = String(ctx.opt.style ?? 'colon') as MacStyle, upper = !!ctx.opt.upper;
  const rows: (string | number)[][] = [], out: string[] = [];
  let bad = 0;
  s.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t) return;
    try {
      const m = parseMac(t), inf = macInfo(m);
      const f = macText(m, style, upper);
      out.push(f);
      const iid = eui64(m).toString(16).padStart(16, '0').match(/.{4}/g)!.map((g) => g.replace(/^0+(?=.)/, '')).join(':');
      rows.push([i + 1, t, f, inf.kind, inf.local ? 'Locally administered' : 'Universally administered (OUI)', inf.oui, `fe80::${iid}`]);
    } catch (e) { bad++; out.push(`# invalid: ${t}`); rows.push([i + 1, t, 'Invalid', (e as Error).message, '', '', '']); }
  });
  return { kind: 'multi', parts: [
    { title: 'Formatted', output: { kind: 'code', value: out.join('\n'), filename: 'mac-addresses.txt' } },
    { title: bad ? `Details (${bad} invalid)` : 'Details', output: { kind: 'table', filename: 'mac-addresses.csv', columns: ['Line', 'Input', 'Formatted', 'Kind', 'Administration', 'OUI (first 3 bytes)', 'EUI-64 link-local'], rows } },
  ] };
}
