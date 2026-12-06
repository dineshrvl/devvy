// Writes one small file of each kind the custom editors open, using the studio's own libraries.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

export async function writeFixtures(dir, studioDir) {
  const req = createRequire(path.join(studioDir, 'package.json'));
  fs.mkdirSync(dir, { recursive: true });

  const XLSX = req('xlsx');
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Name', 'Score'], ['Ada Lovelace', 91], ['Grace Hopper', 88]]), 'People');
  fs.writeFileSync(path.join(dir, 'people.xlsx'), XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
  fs.writeFileSync(path.join(dir, 'cities.csv'), 'City,Country\nLisbon,Portugal\nKyoto,Japan\n');

  const { PDFDocument, StandardFonts } = req('pdf-lib');
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([400, 300]).drawText('Quarterly report fixture', { x: 40, y: 240, size: 18, font });
  pdf.addPage([400, 300]).drawText('Second page', { x: 40, y: 240, size: 18, font });
  fs.writeFileSync(path.join(dir, 'report.pdf'), await pdf.save());

  const docx = req('docx');
  const doc = new docx.Document({ sections: [{ children: [
    new docx.Paragraph({ heading: docx.HeadingLevel.HEADING_1, children: [new docx.TextRun('Project charter fixture')] }),
    new docx.Paragraph({ children: [new docx.TextRun('The quick brown fox jumps over the lazy dog.')] }),
  ] }] });
  fs.writeFileSync(path.join(dir, 'charter.docx'), await docx.Packer.toBuffer(doc));

  const Pptx = req('pptxgenjs');
  const deck = new Pptx();
  deck.addSlide().addText('Launch plan fixture', { x: 0.5, y: 0.5, w: 9, h: 1, fontSize: 32 });
  deck.addSlide().addText('Second slide', { x: 0.5, y: 0.5, w: 9, h: 1, fontSize: 28 });
  fs.writeFileSync(path.join(dir, 'launch.pptx'), await deck.write({ outputType: 'nodebuffer' }));
}
