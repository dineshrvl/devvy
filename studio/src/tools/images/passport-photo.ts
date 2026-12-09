import { defineTool } from '~/core/types';

export default defineTool({
  id: 'passport-photo', name: 'Passport Photo Maker', category: 'images', icon: 'ScanFace', savesState: true,
  description: 'Make a passport, visa or ID photo to a country\'s size (India 35 x 45 mm, US 2 x 2 in, Schengen and more) with a face guide, a clean white background and a 4 x 6 in print sheet of copies.',
  keywords: ['passport size photo maker', 'passport photo', 'passport size photo', 'photo resize 35x45', '35x45', '2x2 photo', 'visa photo', 'id photo', 'oci photo', 'pan card photo', 'schengen photo', 'us passport photo', 'photo for online form', 'print sheet', '4x6', 'white background'],
  view: () => import('./_PassportView'),
  aliases: [
    { id: 'visa-photo', name: 'Visa photo maker', keywords: ['us visa photo', 'schengen visa photo', 'india visa photo', '2x2 inch'] },
    { id: 'id-photo', name: 'ID photo maker', keywords: ['stamp size photo', 'pan card photo', 'admit card photo', 'id card photo'] },
  ],
  help: {
    summary: 'Turns an ordinary photo of a face into a passport, visa or ID photo of the exact size a country asks for, with the head the right size and position, the light background turned pure white, and a sheet of copies to print on 4 x 6 in photo paper or A4.',
    steps: [
      'Take a photo facing the camera against a plain white or light wall, in even light, then open it.',
      'Choose the document, such as India passport (35 x 45 mm) or US passport (2 x 2 in).',
      'Drag the frame to move it and drag its corner (or use Zoom) to size it, until the top of the hair sits between the two upper yellow lines and the chin between the two lower ones. Straighten tilts it if the head leans.',
      'Check the Result. Download the photo as a JPEG for online forms; set Largest file if the form has a KB limit.',
      'For prints, choose the paper and download the sheet as JPEG or PDF. Print it at 100 % (Actual size), with any fit-to-page or enlarge setting turned off.',
    ],
    notes: [
      'The yellow lines show the smallest and largest head the rules allow, from chin to the top of the hair. The blue oval is a middle size and the dotted blue line is roughly where the eyes should fall.',
      'Make a light background pure white looks at the colour along the top and sides of the photo and turns that colour, and anything close to it that touches it, white. It does not cut out a person from a busy or dark background: for that, use Background Remover first and open its result here. Tolerance sets how close a colour must be; raise it for a shaded wall, lower it if pale hair or a white shirt starts to disappear.',
      'Sizes and head heights follow each authority\'s published rules (ICAO 9303 based) as of 2026. Rules also cover expression, glasses, lighting and how recent the photo is, which this tool cannot check. Read the current rules of the office you apply to.',
      'Online forms often limit the file size, such as 50 KB for PAN or 240 KB for a US visa. Largest file lowers the JPEG quality step by step until the photo fits.',
      'The 4 x 6 in sheet fits 8 photos of 35 x 45 mm, or 6 of 2 x 2 in placed edge to edge (photo paper prints to the edge), turned whichever way holds more. A4 and Letter keep a margin for the printer. Copies can be fewer. Cut lines are thin grey borders to cut along.',
      'Everything is done on this device. Saving the tab to a collection keeps the settings and the frame, not the photo.',
    ],
  },
});
