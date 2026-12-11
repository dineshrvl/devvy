import { defineTool } from '~/core/types';

export default defineTool({
  id: 'mail-merge', name: 'Mail Merge', category: 'office', icon: 'Mails', usesBackendWhenAvailable: true,
  description: 'Fill a Word template with rows from a CSV, Excel or JSON file: one letter, certificate, invoice or label sheet per record, as DOCX or PDF.',
  keywords: ['mail merge', 'docx template', 'letters', 'certificates', 'invoices', 'bulk documents', 'placeholders', 'docxtemplater', 'csv to word', 'personalised'],
  view: () => import('./_MailMergeView'),
  savesState: true,
  aliases: [
    { id: 'docx-template-fill', name: 'Fill a Word template', keywords: ['template', 'placeholders', 'json to docx'] },
    { id: 'bulk-document-generator', name: 'Bulk document generator', keywords: ['certificates', 'letters', 'batch'] },
  ],
  help: {
    summary: 'Makes many personalised Word documents from one template and a list. The template is an ordinary .docx with placeholders in curly braces, such as {first_name}; the list is a CSV, Excel or JSON file with one row per document. Formatting in the template is kept exactly: a placeholder takes the formatting of the text it replaces.',
    steps: [
      'Write the template in Word. Type a placeholder wherever a value should go: Dear {first_name} {last_name}. Save it as .docx.',
      'Open the template and the data file (or drop both on the screen). Press Sample to see a working pair first.',
      'Check Fields: each placeholder is matched to the column with the same name, ignoring capitals, spaces and punctuation. Pick another column where the names differ.',
      'Step through the records in the preview with the arrows.',
      'Choose the output: one DOCX per record in a zip, one DOCX with every record starting on a new page, one PDF per record in a zip, or one PDF.',
    ],
    example: { input: 'Template: Dear {first_name}, your balance is {balance | number:2}.   Data row: first_name=Ada, balance=1250.5', output: 'Dear Ada, your balance is 1,250.50.' },
    notes: [
      'Conditions: {#vip}shown when vip has a value{/vip} and {^vip}shown when it does not{/vip}. In a text column, an empty cell, no, n, false, 0 and off count as "no". Comparisons work too: {#balance > 500}...{/}, {#country == "UK"}...{/}, with ==, !=, >, <, >= and <=. {/} closes the section opened last.',
      'Loops: set "One document per" to a column such as the order number. Rows that share a value then make one document, and {#rows}{item} x {qty}{/rows} repeats for each row; {$index} is the position in the loop and {count} the number of rows. Put {#rows} and {/rows} in their own paragraphs, or in the first and last cell of a table row, to repeat whole paragraphs or table rows. With JSON data any array in a record can be looped the same way, and {user.city} reads nested values.',
      'Filters change a value: {name | upper}, {name | lower}, {name | title}, {note | trim}, {nick | default:"customer"}, {amount | number:2} (thousands separators and fixed decimals).',
      'Line breaks inside a value become line breaks in the document. Values are inserted as plain text; pictures cannot be inserted from data.',
      'Excel values are used as they are displayed in the sheet (dates and currency as formatted). CSV and JSON values are used as written; format numbers with the number filter.',
      'Placeholders work in the body, tables, headers, footers, footnotes and text boxes. Word may split a placeholder into several formatting runs when it is edited; that is handled. If the template has a mistake, such as a brace that is never closed, the message names it.',
      'This is not Word\'s own mail merge format: MERGEFIELD codes inserted from Word\'s Mailings tab are not filled. Replace them with {placeholders}.',
      'One DOCX joins the filled documents as sections, so each record keeps its page layout and can restart page numbering at 1. Footnotes in the template are not supported in this mode: use one file per record.',
      'PDF output converts each filled document the same way as Word to PDF in Word Convert: with the Devvy backend running the text is selectable; without it pages are images. Filling the template always happens on this device; the documents are sent to the backend only for PDF output.',
      'Also found as "Fill a Word template" and "Bulk document generator": both are this screen. For a single document, use a data file with one row.',
    ],
  },
});
