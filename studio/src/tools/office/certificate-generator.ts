import { defineTool } from '~/core/types';

export default defineTool({
  id: 'certificate-generator', name: 'Certificate Generator', category: 'office', icon: 'Award', savesState: true,
  description: 'Put names and other details from a CSV or Excel list onto your own certificate design (a picture or PDF): drag the text into place, then get one PDF per person and one PDF with all of them, in a ZIP.',
  keywords: ['certificate generator', 'bulk certificate generator', 'certificate maker with names', 'training certificate template', 'participation certificate', 'e-certificate', 'award certificate', 'badges', 'names on image', 'csv to pdf', 'canva bulk create'],
  view: () => import('./_CertificateView'),
  aliases: [
    { id: 'bulk-certificates', name: 'Bulk certificates from a list', keywords: ['training certificates', 'event certificates', 'attendance certificate'] },
  ],
  help: {
    summary: 'Makes a certificate for every person on a list from one design. The design is a picture (PNG or JPEG) or a PDF, such as one exported from Canva, PowerPoint or Word without the names. You place each text by dragging it on the preview, and each piece of text can take values from the list: {name}, {course}, {date}.',
    steps: [
      'Open the background: your certificate design, without the names. Press Sample to see a working example.',
      'Open the list (CSV, Excel or JSON) with a header row. A text for the name column is added for you.',
      'Drag each text to where it belongs. Set its font, size, colour and alignment on the left; Add text for more lines, such as the course or the date. Click a column to put it into the selected text.',
      'Step through the rows with the arrows to check long names.',
      'Choose how files are named, such as Certificate {name}, then make the ZIP (one PDF each plus one with all) or a single PDF with every certificate.',
    ],
    example: { input: 'Background: a landscape certificate. List: name,course / Asha Rao,Fire Safety. Texts: {name} centred on the line, for completing {course} below it.', output: 'Certificate Asha Rao.pdf and the others, plus all-certificates.pdf, in one ZIP.' },
    notes: [
      'The position of a text is its anchor: the left end, the middle or the right end of the line, depending on the alignment. Centred text stays centred however long the name is.',
      'Longest line sets how wide a text may get. A longer name is made smaller to fit instead of running off the design.',
      'A picture background is printed on an A4-wide page with the picture\'s own proportions. A PDF background keeps the size of its first page, and its vector artwork stays sharp.',
      'The fonts are the standard PDF fonts (Helvetica, Times and Courier). Names in scripts they lack, such as Polish or Cyrillic letters, use Noto Sans instead; scripts Noto Sans does not cover print as question marks.',
      'Placeholders work as in the other list tools: capitals and spaces in column names are ignored, {n} is the row number, and filters such as {name|upper} or {date|date:DD MMM YYYY} change a value.',
      'Saving the tab to a collection keeps the layout, the list (up to 2,000 rows) and a background up to 1.5 MB.',
      'For letters and documents written in Word, use Mail Merge instead. Everything here is made on this device.',
    ],
  },
});
