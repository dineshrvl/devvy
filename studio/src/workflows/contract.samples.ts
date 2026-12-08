/**
 * Sample input for every kind a tool takes, for the workflow catalogue test (contract.test.ts):
 * text by language, and small real files by what a file input accepts (PDF, Word, PowerPoint,
 * Excel, images in each format, audio, video, fonts, certificates, text files).
 *
 * Test-only: nothing in the app imports this file.
 */
import forge from 'node-forge';
import { Font, Glyph, Path } from 'opentype.js';
import type { InputSpec, Mode } from '~/core/types';
import { makeDocx, makePdf, makePptx } from '~/tools/pdf/_testkit';
import { makeXlsx } from '~/tools/office/_excelTestkit';
import { CLIP_MP4, TONE_MP3 } from '~/tools/media/_fixtures';

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** 24x16 pictures (a red square and a blue line on white), made once with Pillow. */
export const IMAGES = {
  png: () => b64('iVBORw0KGgoAAAANSUhEUgAAABgAAAAQCAIAAACDRijCAAAAiklEQVR4nGP8//8/A8VAPvokC+VGMDAwPFxqzvCfAiAXdQLORnHRXU1Ngk5Qvn4dxSEwQI7X5KNPIhsBAYzIgU3QRU5GC9AcQo6LnIwW7DuXAPEamQZBHLLvXAIeNQQMIsYIwgZB/ELQCHwGEe8QfAaR5BDsBpHhEATAmt7JACwM2NI7OYBCh8ABAGmQAz2amPa8AAAAAElFTkSuQmCC'),
  jpeg: () => b64('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD2b4t+NtS8Hf2V/ZkFnL9r83f9oRmxt2YxtYf3jXnZ+NviMf8ALlpGfTypP/jldr8SfDl58RP7ObQJIUtrLzM3F0Hjjm37ceV8pLjC53gbSGG0tzjih8EvEY/5fdIz6+bJ/wDG65a0KsJtu/ov17fn6bn1OWTy2eGjGry8+t2/V7Lrpby9bNHtf9nXOsfPrZ8uzPKadGxXg9p2VsS8dUHyfMwPmYVqK3KK7/bTXwu3ofJ+zj1Vz//Z'),
  webp: () => b64('UklGRuIAAABXRUJQVlA4INYAAAAQBgCdASoYABAAPm0skkWkIqGYBABABsS2AE6XqMoDNQOv/9P/SnvYuJMA5QD+ki4CnpFJy83vzRQA/v4yWQ/9jPgV0SLOTEWowVA+nijdVl727v7t/Ar6yLpngAtMy2fcav7uVhhcYIi21/2vgnl+P9wwK3/vH/k7hq2FR3Yfmm247+Ls/3APxOwzm/Bd8JtDV4Yq/+5PrnMHlJjpam3/9BwfSfQcv6w71p/zAVPB6b3TI8nT34eaQP7SCKA7C3ueHjP5HaPYSXK45SIqAmRQhT7QAAAA'),
  gif: () => b64('R0lGODdhGAAQAIEAAP///9woKB5ayAAAACwAAAAAGAAQAEAIVQABCBxIsKBBgQIIBljIUIAAhgEOFoRIkSGAhBIvPqxoMaNHiRgnclz48COAhhspZnRosqXLgSwVjuwY0+BMkiEljnS40CTFlB09kpz5MefLi0cPBgQAOw=='),
  avif: () => b64('AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAXAAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAGAAAABAAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAZG1kYXQSAAoJGBDv7RAQ0GhAMk1F4eHhiGEkkkmUAAAAV9cqoIm6RjoIq8/wt8n2FnlF3EuZn2t6lDN3mByWp3iAEDjPtqSWdrq3TMbjs3+sy1P/ouH7fje+QlaPFdXBiA=='),
  bmp: () => b64('Qk22BAAAAAAAADYAAAAoAAAAGAAAABAAAAABABgAAAAAAIAEAADEDgAAxA4AAAAAAAAAAAAAyFoe////////////////////////////////////////////////////////////////////////////////////////////////yFoeyFoe////////////////////////////////////////////////////////////////////////////////////////////////yFoe////////////////////////////////////////////////////////////////////////////////////////////////yFoeyFoeKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjc////////////////////////////////////////////////KCjcKCjcyFoeKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjc////////////////////////////////////////////////KCjcKCjcKCjcyFoeyFoeKCjcKCjcKCjcKCjcKCjcKCjcKCjc////////////////////////////////////////////////KCjcKCjcKCjcKCjcKCjcyFoeKCjcKCjcKCjcKCjcKCjcKCjc////////////////////////////////////////////////KCjcKCjcKCjcKCjcKCjcKCjcyFoeyFoeKCjcKCjcKCjcKCjc////////////////////////////////////////////////KCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcyFoeyFoeKCjcKCjc////////////////////////////////////////////////KCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcyFoeKCjc////////////////////////////////////////////////KCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcyFoeyFoe////////////////////////////////////////////KCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjc////yFoe////////////////////////////////////////KCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjcKCjc////////yFoeyFoe////////////////////////////////////////////////////////////////////////////////////////////////yFoe////////////////////////////////////////////////////////////////////////////////////////////////yFoeyFoe////////////////////////////////////////////////////////////////////////////////////////////////yFoe'),
};

const CSV = 'name,age,city\nAda,36,London\nBob,41,Paris\nAda,36,London\n';
const JSON_SAMPLE = '{"name":"Ada","age":36,"tags":["math","code"],"address":{"city":"London"}}';
const HTML = '<!doctype html><html><head><title>Sample</title></head><body><h1>Hello</h1><p>Some <b>bold</b> text.</p><table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>';
const MARKDOWN = '# Title\n\nSome **bold** text and a [link](https://example.com).\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n## Next\n\n- one\n- two\n';
const SRT = '1\n00:00:01,000 --> 00:00:02,500\nHello there.\n\n2\n00:00:03,000 --> 00:00:04,000\nGeneral Kenobi.\n';

const BY_LANGUAGE: Record<string, string> = {
  json: JSON_SAMPLE, csv: CSV, html: HTML, xml: '<?xml version="1.0"?><root><item id="1">One</item><item id="2">Two</item></root>',
  markdown: MARKDOWN, yaml: 'name: Ada\nage: 36\ntags:\n  - math\n  - code\n', toml: 'name = "Ada"\nage = 36\n',
  sql: 'select id, name from users where age > 30 order by name;', javascript: 'function add(a, b) { return a + b; }\nconsole.log(add(1, 2));',
  typescript: 'const add = (a: number, b: number): number => a + b;', css: 'a { color: red; }\n.box { margin: 0 auto; }',
  python: 'def add(a, b):\n    return a + b\n', graphql: 'query { user(id: 1) { name } }', regex: '\\d+', shell: 'echo hello',
};

/** The text a code input gets: its own sample, the mode's documented example, or a sample of its language. */
export function sampleText(spec: Extract<InputSpec, { kind: 'code' }>, mode: Mode): string {
  if (spec.sample) return spec.sample;
  const codeInputs = (mode.inputs ?? []).filter((i) => i.kind === 'code');
  const example = mode.help?.example?.input;
  if (example && codeInputs.length === 1) return example;
  return BY_LANGUAGE[spec.language ?? ''] ?? 'Hello world 123. The quick brown fox jumps over the lazy dog.';
}

let certCache: { pem: string; p12: Uint8Array } | null = null;
/** A self-signed certificate (PEM) and the same key and certificate as a PKCS#12 file (password "test"). */
function certificate() {
  if (certCache) return certCache;
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 86_400_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 86_400_000);
  const attrs = [{ name: 'commonName', value: 'Sample' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], 'test', { algorithm: '3des' })).getBytes();
  certCache = { pem: forge.pki.certificateToPem(cert), p12: Uint8Array.from(p12, (c) => c.charCodeAt(0)) };
  return certCache;
}

/** A one-glyph TrueType font. */
function font(): Uint8Array {
  const notdef = new Glyph({ name: '.notdef', unicode: 0, advanceWidth: 650, path: new Path() });
  const p = new Path();
  p.moveTo(100, 0); p.lineTo(500, 0); p.lineTo(500, 700); p.lineTo(100, 700); p.close();
  const a = new Glyph({ name: 'A', unicode: 65, advanceWidth: 650, path: p });
  return new Uint8Array(new Font({ familyName: 'Sample', styleName: 'Regular', unitsPerEm: 1000, ascender: 800, descender: -200, glyphs: [notdef, a] }).toArrayBuffer());
}

const file = (bytes: Uint8Array | string, name: string, type: string) => new File([bytes as BlobPart], name, { type });

/** One sample file for a file input, chosen by what it accepts. */
export async function sampleFile(accept = '', n = 1): Promise<File> {
  const a = accept.toLowerCase();
  const has = (...t: string[]) => t.some((x) => a.includes(x));
  if (has('pdf')) return file(await makePdf(2 + n), `sample${n}.pdf`, 'application/pdf');
  if (has('.docx', 'wordprocessingml')) return file(await makeDocx(), `sample${n}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  if (has('.pptx', 'presentationml')) return file(await makePptx(), `sample${n}.pptx`, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  if (has('.xlsx', 'spreadsheetml')) return makeXlsx({ Sheet1: [['name', 'age', 'city'], ['Ada', 36, 'London'], ['Bob', 41, 'Paris'], ['Ada', 36, 'London']], Other: [['k', 'v'], ['x', n]] }, `sample${n}.xlsx`);
  if (has('.p12', 'pkcs12')) return file(certificate().p12, 'sample.p12', 'application/x-pkcs12');
  if (has('.pem', '.crt')) return file(certificate().pem, 'sample.pem', 'application/x-pem-file');
  if (has('.ttf', 'font/')) return file(font(), 'sample.ttf', 'font/ttf');
  if (has('.srt', 'text/vtt')) return file(SRT, 'sample.srt', 'application/x-subrip');
  if (has('video/')) return file(CLIP_MP4(), 'clip.mp4', 'video/mp4');
  if (has('audio/')) return file(TONE_MP3(), 'tone.mp3', 'audio/mpeg');
  if (has('image/')) {
    if (has('image/*', 'image/png', '.png')) return file(IMAGES.png(), `picture${n}.png`, 'image/png');
    if (has('image/jpeg', '.jpg')) return file(IMAGES.jpeg(), `picture${n}.jpg`, 'image/jpeg');
    if (has('image/webp')) return file(IMAGES.webp(), `picture${n}.webp`, 'image/webp');
    if (has('image/avif')) return file(IMAGES.avif(), `picture${n}.avif`, 'image/avif');
    if (has('image/bmp')) return file(IMAGES.bmp(), `picture${n}.bmp`, 'image/bmp');
    if (has('image/gif')) return file(IMAGES.gif(), `picture${n}.gif`, 'image/gif');
  }
  if (has('.json')) return file(JSON_SAMPLE, 'sample.json', 'application/json');
  if (has('.html')) return file(HTML, 'sample.html', 'text/html');
  if (has('.md', 'markdown')) return file(MARKDOWN, 'sample.md', 'text/markdown');
  if (has('.csv', 'text/csv')) return file(CSV, `sample${n}.csv`, 'text/csv');
  return file(`Sample text file ${n}.\nSecond line.\n`, `notes${n}.txt`, 'text/plain');
}

/** Inputs for a mode: text for code inputs, files (two for a multiple input) for file inputs. */
export async function sampleInputs(mode: Mode): Promise<{ input: Record<string, string>; files: Record<string, File[]> }> {
  const input: Record<string, string> = {};
  const files: Record<string, File[]> = {};
  const codeInputs = (mode.inputs ?? []).filter((i) => i.kind === 'code');
  const hasFileInput = (mode.inputs ?? []).some((i) => i.kind === 'file');
  for (const spec of mode.inputs ?? []) {
    if (spec.kind === 'code') {
      // A mode that takes either text or a file reads the file when one is given: give text only
      // to the first text input of a mixed mode, so both paths are not taken at once.
      if (hasFileInput && spec !== codeInputs[0] && !spec.sample) continue;
      input[spec.id] = sampleText(spec, mode);
    } else {
      files[spec.id] = spec.multiple ? [await sampleFile(spec.accept, 1), await sampleFile(spec.accept, 2)] : [await sampleFile(spec.accept, 1)];
    }
  }
  return { input, files };
}
