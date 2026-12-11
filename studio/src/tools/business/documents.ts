import { defineTool } from '~/core/types';
import { DOC_SPECS } from './_docs';

export default defineTool({
  id: 'business-documents', name: 'Business Documents', category: 'business', icon: 'ReceiptText',
  description: 'Invoices, quotes, purchase orders, receipts, credit notes, packing slips, bills and expense reports with several taxes, GST and VAT fields, discounts, payment QR codes, four templates, saved clients and items, and automatic numbering. The PDF is printed by the backend browser engine (every script, selectable text); without the backend it is drawn on the device with a font covering Latin, Greek and Cyrillic.',
  keywords: ['invoice', 'pdf', 'billing', 'estimate', 'gst', 'vat', 'upi', 'tax invoice'],
  view: () => import('./_DocumentsView'),
  savesState: true,
  // Download PDF sends the document to the backend's browser engine when the backend is running.
  usesBackendWhenAvailable: true,
  help: {
    summary: 'Makes business documents as PDF files: you fill in a form on the left and see the finished page on the right. One screen covers ten kinds of document, chosen at the top. Invoice: a request for payment for goods or services. Invoice from hours: an invoice where each line is hours worked at an hourly rate. Proforma invoice: an advance estimate sent before the real invoice, not a demand for payment. Quote: a price offer that is valid until a date. Purchase order: your order to a supplier. Receipt: proof that a payment was received. Credit note: a document that cancels or reduces an earlier invoice. Packing slip: a list of what is in a shipment, with quantities and no prices. Bill: a short, simple invoice. Expense report: a claim for money an employee spent, line by line with categories.',
    steps: [
      'Pick the kind of document at the top. Each kind keeps its own draft.',
      'Fill in your details and the customer details. Save a client or a line item to reuse it later, and save your own business details as the default for new documents.',
      'Add the lines: description, quantity and price (or hours and rate, or expense date and category).',
      'Set tax, discounts and shipping under "Tax, discount and payments". On invoices and bills you can enter an amount already paid, or mark the document as paid in full.',
      'Choose a template, accent colour, logo and paper size under Design.',
      'Press Download PDF, or Print. Press New to save the document and start the next one with the next number.',
    ],
    notes: [
      'The tool does the arithmetic and the layout. It does not check that a document meets the tax or invoicing rules of your country, so confirm the required wording, tax rates and registration numbers yourself or with an accountant.',
      'Order of calculation: line discounts are taken first, then the discount on the whole document, and tax is worked out on what remains, line by line.',
      'Several taxes can be applied. An additional tax on the whole document can have a negative rate, for tax withheld by the customer. For Indian GST the tax can be split into CGST and SGST (same state) or shown as IGST (other state).',
      'Payment details can include bank details, a payment link and a UPI ID. A QR code is printed for the UPI ID, with the amount due when the currency is INR, or for the payment link when there is no UPI ID.',
      'Document numbers continue automatically from the last one of each kind. You can set the next free number yourself.',
      'The PDF is printed by the Devvy backend when it is running, which sends the document contents to it. Without the backend the PDF is drawn on this device and covers Latin, Greek and Cyrillic letters only; for other scripts start the backend or use Print.',
      'Drafts, saved documents, clients, items and your business details are kept in the storage of this browser on this device. They are not backed up or shared between devices, and clearing browser data removes them. Save important documents as files: a document can be saved and reopened as a .json file.',
      'A logo can be a PNG, JPEG, WebP or SVG picture.',
      'Amounts are shown in the currency you choose, but nothing is converted between currencies.',
    ] },
  aliases: DOC_SPECS.map((d) => ({ id: d.id, name: d.id === 'invoice-hours' ? 'Invoice from hours' : `${d.name} generator`,
    keywords: [d.title.toLowerCase(), d.layout === 'hours' ? 'timesheet hourly rate' : '', d.id === 'quote-generator' ? 'estimate quotation' : ''].filter(Boolean) })),
});
