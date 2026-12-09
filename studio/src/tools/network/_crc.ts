/**
 * Parameterised CRCs up to 32 bits (the Rocksoft model: width, poly, init, refin, refout, xorout).
 * Parameters and check values (the CRC of the ASCII string "123456789") are from Greg Cook's
 * "Catalogue of parametrised CRC algorithms" (reveng.sourceforge.io/crc-catalogue).
 */
export interface CrcSpec { id: string; name: string; width: number; poly: number; init: number; refin: boolean; refout: boolean; xorout: number; check: number; use?: string }

export const CRCS: CrcSpec[] = [
  { id: 'crc-32', name: 'CRC-32 (ISO-HDLC)', width: 32, poly: 0x04c11db7, init: 0xffffffff, refin: true, refout: true, xorout: 0xffffffff, check: 0xcbf43926, use: 'Ethernet FCS, zip, PNG, gzip' },
  { id: 'crc-32c', name: 'CRC-32C (Castagnoli, ISCSI)', width: 32, poly: 0x1edc6f41, init: 0xffffffff, refin: true, refout: true, xorout: 0xffffffff, check: 0xe3069283, use: 'SCTP, iSCSI, ext4, Btrfs' },
  { id: 'crc-32-bzip2', name: 'CRC-32/BZIP2', width: 32, poly: 0x04c11db7, init: 0xffffffff, refin: false, refout: false, xorout: 0xffffffff, check: 0xfc891918, use: 'bzip2, AAL5' },
  { id: 'crc-32-mpeg2', name: 'CRC-32/MPEG-2', width: 32, poly: 0x04c11db7, init: 0xffffffff, refin: false, refout: false, xorout: 0, check: 0x0376e6e7, use: 'MPEG-2 transport stream tables, DVB' },
  { id: 'crc-32-cksum', name: 'CRC-32/CKSUM (POSIX)', width: 32, poly: 0x04c11db7, init: 0, refin: false, refout: false, xorout: 0xffffffff, check: 0x765e7680, use: 'cksum (without the length suffix)' },
  { id: 'crc-24-openpgp', name: 'CRC-24/OPENPGP', width: 24, poly: 0x864cfb, init: 0xb704ce, refin: false, refout: false, xorout: 0, check: 0x21cf02, use: 'OpenPGP armour' },
  { id: 'crc-16-ibm-3740', name: 'CRC-16/IBM-3740 (CCITT-FALSE)', width: 16, poly: 0x1021, init: 0xffff, refin: false, refout: false, xorout: 0, check: 0x29b1, use: 'Often called CRC-16-CCITT' },
  { id: 'crc-16-xmodem', name: 'CRC-16/XMODEM', width: 16, poly: 0x1021, init: 0, refin: false, refout: false, xorout: 0, check: 0x31c3, use: 'XMODEM, Bluetooth' },
  { id: 'crc-16-kermit', name: 'CRC-16/KERMIT', width: 16, poly: 0x1021, init: 0, refin: true, refout: true, xorout: 0, check: 0x2189, use: 'Kermit, Bluetooth' },
  { id: 'crc-16-ibm-sdlc', name: 'CRC-16/IBM-SDLC (X-25)', width: 16, poly: 0x1021, init: 0xffff, refin: true, refout: true, xorout: 0xffff, check: 0x906e, use: 'HDLC, PPP FCS-16, X.25' },
  { id: 'crc-16-arc', name: 'CRC-16/ARC', width: 16, poly: 0x8005, init: 0, refin: true, refout: true, xorout: 0, check: 0xbb3d, use: 'ARC, LHA' },
  { id: 'crc-16-modbus', name: 'CRC-16/MODBUS', width: 16, poly: 0x8005, init: 0xffff, refin: true, refout: true, xorout: 0, check: 0x4b37, use: 'Modbus RTU (sent low byte first)' },
  { id: 'crc-16-usb', name: 'CRC-16/USB', width: 16, poly: 0x8005, init: 0xffff, refin: true, refout: true, xorout: 0xffff, check: 0xb4c8, use: 'USB data packets' },
  { id: 'crc-16-dnp', name: 'CRC-16/DNP', width: 16, poly: 0x3d65, init: 0, refin: true, refout: true, xorout: 0xffff, check: 0xea82, use: 'DNP3' },
  { id: 'crc-8-smbus', name: 'CRC-8/SMBUS', width: 8, poly: 0x07, init: 0, refin: false, refout: false, xorout: 0, check: 0xf4, use: 'SMBus PEC, ATM HEC (with xorout 0x55: CRC-8/I-432-1)' },
  { id: 'crc-8-i-432-1', name: 'CRC-8/I-432-1 (ITU)', width: 8, poly: 0x07, init: 0, refin: false, refout: false, xorout: 0x55, check: 0xa1, use: 'ATM HEC (ITU-T I.432.1)' },
  { id: 'crc-8-maxim-dow', name: 'CRC-8/MAXIM-DOW', width: 8, poly: 0x31, init: 0, refin: true, refout: true, xorout: 0, check: 0xa1, use: '1-Wire' },
  { id: 'crc-8-autosar', name: 'CRC-8/AUTOSAR', width: 8, poly: 0x2f, init: 0xff, refin: false, refout: false, xorout: 0xff, check: 0xdf, use: 'AUTOSAR' },
];

const reflect = (v: number, bits: number) => { let r = 0; for (let i = 0; i < bits; i++) if (v & (2 ** i)) r += 2 ** (bits - 1 - i); return r; };

/** Bit-by-bit CRC: slow but exact for any width 1..32. Fine for packet-sized and test inputs. */
export function crc(spec: Omit<CrcSpec, 'id' | 'name' | 'check'>, data: Uint8Array): number {
  const { width, poly, refin, refout, xorout } = spec;
  const top = 2 ** (width - 1), mask = 2 ** width - 1;
  let reg = spec.init;
  for (const byte of data) {
    const b = refin ? reflect(byte, 8) : byte;
    for (let i = 7; i >= 0; i--) {
      const bit = (b >> i) & 1;
      const msb = reg >= top ? 1 : 0;
      reg = (reg * 2) % (mask + 1); // shift left within the width (stays exact past 2^31)
      if (msb ^ bit) reg = (reg ^ poly) >>> 0;
    }
  }
  if (refout) reg = reflect(reg, width);
  return ((reg ^ xorout) >>> 0) % (mask + 1);
}

export const crcHex = (v: number, width: number) => `0x${v.toString(16).toUpperCase().padStart(Math.ceil(width / 4), '0')}`;
