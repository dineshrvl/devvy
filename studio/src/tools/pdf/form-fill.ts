import { defineTool } from '~/core/types';

export default defineTool({
  id: 'pdf-form-filler', name: 'Fill PDF Form', category: 'pdf', icon: 'FormInput',
  description: 'Fill in the fields of a PDF form beside a view of the pages, then save it. Text, checkboxes, radio buttons, dropdowns, lists and dates. Nothing leaves this device.',
  keywords: ['pdf', 'form', 'fill', 'acroform', 'fields', 'checkbox', 'flatten', 'fillable', 'application form'],
  view: () => import('./_FormView'),
  savesState: true,
  help: {
    summary: 'Fills in a PDF that has real form fields (an AcroForm, the kind you can click into in a PDF reader). The fields are listed beside the pages, each one is outlined on its page, and the result is saved as a PDF that other readers open with your answers in place.',
    steps: [
      'Open the PDF with Open, or drop it on the screen.',
      'Fill in the fields in the panel on the right. Click an outlined field on the page to jump to it in the panel; click in the panel to see where the field is on the page.',
      'Optionally turn on Flatten to make the answers a fixed part of the page.',
      'Press Save (Ctrl or Cmd+S), or Save as to choose a new file.',
    ],
    notes: [
      'Field types: text (one or several lines, with a character limit when the form sets one), checkbox, radio buttons, dropdown (with typing when the form allows it), list, and date. A field is shown with a date picker only when the form itself marks it as a date; the date is written in the pattern the form asks for.',
      'Fill form from JSON: Import values reads a JSON file such as {"Name": "Ada Lovelace", "Subscribe": true, "Country": "India"} and puts each value into the field with that name. Export values saves the names and current values of every field in the same shape, which is also the way to find out what the fields are called.',
      'Flatten turns the fields into ordinary page content so the answers can no longer be changed in a PDF reader. It cannot be undone, so a flattened file is always saved as a new file ending in -flattened.',
      'Without Flatten, Save writes back to the file you opened where the browser or desktop app allows it; otherwise a copy ending in -filled is saved.',
      'PDFs of up to 3,000 pages can be opened here.',
      'Required fields that are still empty are listed above the pages. They do not stop you saving.',
      'Read-only fields, buttons and signature fields are listed but cannot be changed here. To sign a signature field, use Sign with certificate in PDF Security and Size.',
      'Calculations and checks written in JavaScript inside the form are not run, so a total that the form would normally work out is not updated.',
      'Text is drawn into the fields with Helvetica, or Noto Sans for Greek, Cyrillic and accented Latin letters. Text in other scripts is stored in the field and drawn by whichever PDF reader opens the file; it cannot be flattened here.',
      'A scanned or flat form has no fields. Use the Text tool in PDF Studio to type onto it.',
      'Password-protected PDFs must be unlocked first (Unlock in PDF Security and Size).',
    ],
  },
  aliases: [
    { id: 'pdf-fill-form', name: 'Fill PDF form', keywords: ['fillable', 'form filler', 'acroform', 'type into form'] },
    { id: 'pdf-flatten-form', name: 'Flatten PDF form', keywords: ['flatten', 'lock fields', 'make form not editable'] },
  ],
});
