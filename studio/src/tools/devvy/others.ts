import { defineTool } from '~/core/types';

export default [
  defineTool({
    id: 'markdown-visualizer', name: 'Markdown Visualizer', category: 'text', icon: 'BookOpenText', usesBackendWhenAvailable: true,
    description: 'Markdown editor with a live preview: GitHub-flavoured Markdown, footnotes, KaTeX maths, highlighted code, heading anchors, contents, front matter, synced scrolling and pasted images. Exports .md, a standalone .html and PDF (text PDF through the backend browser engine, page images on the device when it is offline).',
    keywords: ['markdown', 'md', 'preview', 'render', 'gfm', 'readme', 'export pdf', 'export html', 'katex', 'math', 'footnotes', 'table of contents', 'front matter', 'task list', 'syntax highlighting'],
    view: () => import('./_views/MarkdownVisualizer'),
    help: {
      summary: 'Write Markdown (a plain-text way of marking headings, lists, links and tables) on the left and see the formatted page on the right. Use it to draft a README or a document, then export it as a web page or a PDF.',
      steps: [
        'Type in the editor, or choose Open (or drop a .md or .txt file on the editor). The buttons above the editor insert bold, headings, lists, links, tables, code blocks and maths blocks.',
        'To add a picture, paste it from the clipboard, drop an image file on the editor, or use the Image button. It is stored inside the document, so the saved file needs no separate image files.',
        'Switch between Split, Editor and Preview. The Contents button in the preview lists the headings; click one to jump to it in both panes.',
        'Save (Ctrl/Cmd+S) writes the Markdown back to the opened file. Export HTML writes one self-contained page in the chosen page theme; Export PDF uses the chosen paper size.',
      ],
      notes: [
        'Export PDF asks the Devvy backend to print the page, which gives a PDF with selectable text. When the backend is not running, the PDF is made on this device as pictures of the pages: the text cannot be selected or searched, and it is always portrait. The Print button is an alternative: the print dialog of the browser can save a text PDF.',
        'PDF and Print always use the light page. The page theme choice applies to Export HTML only.',
        'Maths is written between $ signs (or $$ on their own lines for a block) and can be turned off with the Maths switch. Line breaks: when on, a single line break in the text starts a new line in the preview; when off, it takes a blank line to start a new paragraph, as on GitHub.',
        'A block of YAML between --- lines at the top (front matter) is shown as a table above the preview. Its title, when set, is used as the title of the exports.',
        'The preview removes scripts and other unsafe HTML written in the Markdown.',
        'Unsaved changes are kept as a draft and offered back after a reload. The tab itself remembers documents up to about 400,000 characters and pasted images up to about 1 MB; beyond that, save to a file to keep the work.',
        'In browsers that cannot write to files the Save button reads Download and gives a copy instead.',
      ],
    },
  }),
  defineTool({
    id: 'ssl-cert-generator', name: 'SSL Certificate Generator', category: 'security', icon: 'ShieldCheck',
    description: 'Create certificates in the browser: self-signed, a local CA with certificates signed by it, signing with an existing CA, or a CSR. RSA, ECDSA and Ed25519 keys, subject alternative names, key usage, PEM, DER, encrypted keys and PKCS#12, plus a decoder for certificates and CSRs. Keys never leave the device and are not stored.',
    keywords: ['ssl', 'tls', 'certificate', 'self-signed', 'x509', 'pem', 'private key', 'csr', 'https', 'openssl', 'mkcert', 'local ca', 'san', 'subject alternative name', 'ecdsa', 'ed25519', 'pkcs12', 'pfx', 'der', 'decode certificate', 'fingerprint'],
    view: () => import('./_views/SSLCertGenerator'),
    help: {
      summary: 'Makes TLS certificates and their private keys for development and internal use, for example to serve https://localhost. It can also create a CSR (certificate signing request: the file you send to a certificate authority to get a certificate) and decode an existing certificate or CSR to show what is in it.',
      steps: [
        'On Generate, pick what to create. Self-signed: one certificate that vouches for itself. Local CA + certificate: a private certificate authority (CA) and a certificate signed by it. Sign with an existing CA: paste the CA certificate and its private key, and optionally a CSR to sign. Signing request (CSR) only: a key and a request, no certificate.',
        'Enter the common name and the subject alternative names (SANs): every host name, wildcard or IP address the certificate must be valid for, one per line.',
        'Choose the key type, the validity and the purpose (TLS server, client, code signing, e-mail, CA or custom), then choose Generate.',
        'In Output, open each item (certificate, private key, public key, CA files, full chain, details) and copy or download it, or use Download all (.zip). A passphrase adds an encrypted copy of the key; a .pfx password enables the .pfx download (PKCS#12: one password-protected file holding the key and the certificates).',
        'To inspect a file, switch to Decode and paste PEM text or open a .pem, .crt, .cer, .der or .csr file. Several PEM blocks can be pasted at once.',
      ],
      notes: [
        'Browsers and operating systems do not trust these certificates on their own. A self-signed certificate shows a warning until it is added to the trust store. With a local CA, install ca.crt in the trust store once; certificates signed by that CA are then accepted. Certificates made here are not suitable for public websites.',
        'Browsers match the subject alternative names only and ignore the common name. Leave "Add the common name to the alternative names" on unless you list the names yourself.',
        'Browsers reject TLS server certificates valid for more than 398 days; the default is 397. Browsers also do not accept Ed25519 keys for HTTPS: use ECDSA P-256 or RSA for web servers.',
        'Private keys and passphrases are never saved: not with the tab, not in a collection, not on disk. Only the form fields are remembered. Download the keys before closing the tab or generating again.',
        'Whoever holds ca.key can issue certificates your machine trusts. Keep it private and do not share it.',
        'With a passphrase set, Download all leaves the unencrypted keys out of the archive and includes only the encrypted one.',
        'Signing with an existing CA supports RSA, ECDSA P-256 and P-384, and Ed25519 CA keys. The pasted certificate must be a CA certificate and the key must belong to it. When a CSR is given, the subject and public key come from the CSR and no new key is made.',
        'The .pfx file uses 3DES encryption so that Windows, macOS, Java and OpenSSL can all open it. Decode needs no private key and rejects one if pasted.',
      ],
    },
  }),
  defineTool({
    id: 'repayment-calculator', name: 'Repayment Calculator', category: 'utilities', icon: 'Landmark', usesBackendWhenAvailable: true,
    description: 'Loan repayments with a full amortisation schedule on real dates: weekly to yearly payments, compounding, interest-only periods, balloon, extra repayments, fees and rate changes. Solves for payment, amount, rate or term, shows the APR, compares two scenarios, and exports CSV, Excel, PDF and JSON.',
    keywords: ['loan', 'emi', 'amortization', 'amortisation', 'mortgage', 'interest', 'repayment schedule', 'instalment', 'apr', 'balloon', 'extra repayment', 'interest only', 'fortnightly', 'flat rate', 'pmt', 'compare loans'],
    view: () => import('./_views/RepaymentCalculator'),
    help: {
      summary: 'Works out the repayments on a loan and lists every payment with its date, interest, principal and remaining balance. Use it to see what a loan costs in total, what extra repayments save, or to compare two offers.',
      steps: [
        'Under Calculate choose what to work out: the Payment, or the Loan amount, Rate or Term that fits a payment you want to make.',
        'Enter the loan amount, the interest rate per year, the term, how often you pay and the start date. The first payment falls one period after the start date.',
        'Add what applies: an extra amount with each payment, one-off extra repayments, rate changes from a given payment number, interest-only payments at the start, a balloon (an amount left to pay with the last payment), an upfront fee and a fee per payment.',
        'Read the payment, total interest, total paid and payoff date at the top. View the schedule as every payment, by year or as a chart, and copy it or export CSV, Excel, PDF or JSON.',
        'Choose Compare to copy the loan into Scenario B, change it, and see the two side by side with the differences.',
      ],
      notes: [
        'Amounts are rounded to the smallest unit of the currency at every payment, as a lender does, and the last payment absorbs the rounding. A lender\'s own schedule can still differ by small amounts, because lenders count days and round in their own ways. Treat the result as an estimate, not a quotation.',
        'APR (annual percentage rate) is the yearly rate that the payments and fees together amount to: the rate per period found from all the cash flows, multiplied by the number of payments per year. The "effective" rate compounds that same period rate over a year. With no fees, reducing-balance interest and compounding set to "Same as payments", the APR comes out at the rate entered, give or take the rounding of payments.',
        'Flat interest charges interest on the original amount for the whole term, so the real cost is much higher than the quoted rate; compare the APR. Extra repayments and interest-only periods do not apply to flat loans and are disabled.',
        'After a rate change the payment is worked out again for the remaining term. After a one-off repayment you choose between keeping the payment and finishing sooner, or keeping the term and paying less.',
        'When solving for the loan amount, rate or term, the payment you enter excludes fees and extra repayments. A payment that only covers the interest is refused, because the loan would never be repaid.',
        'Payments on monthly or longer periods keep the day of the month of the start date, moved to the last day in shorter months. No allowance is made for weekends or holidays.',
        'Limits: at most 5,200 payments; the balloon must be smaller than the loan amount; the interest-only period must be shorter than the term.',
        'The PDF is made by the Devvy backend when it is running, otherwise on this device.',
      ],
    },
  }),
  defineTool({
    id: 'ai-assistant', name: 'AI Assistant', category: 'developer', icon: 'Sparkles',
    description: 'Shows whether an AI provider is configured in Connections and how to set one. Chatting here is not available yet: to send prompts to a model with your own key, use the AI prompt step in Workflows.',
    keywords: ['ai', 'chat', 'assistant', 'llm', 'ask', 'gpt', 'help', 'provider', 'api key'],
    view: () => import('./_views/AIChat'),
    help: {
      summary: 'A status screen for the AI provider (the service that runs a language model, such as OpenAI, Anthropic, Azure OpenAI or a local Ollama server). It shows whether one is set up in Connections and explains how to set one. It cannot chat yet; the AI prompt step in Workflows is the place to send a prompt to a model with your own key.',
      steps: [
        'Choose Open Connections (LLM / AI).',
        'Pick a provider and a model, then enter its API key. For a local server such as Ollama, or another OpenAI-compatible endpoint, enter the API URL instead of a key.',
        'Return here: the screen shows the provider, the model and whether a key is set.',
      ],
      notes: [
        'The message box and the Send button are disabled: chatting on this screen is not available yet. Nothing you type is sent to any model or to the backend.',
        'To use a model now, add an AI prompt step to a workflow. It sends the prompt to the provider (Anthropic, OpenAI, an OpenAI-compatible server or Ollama) with your own key, read from a secret variable.',
        'The API key itself is never shown here, only whether one is set and whether it comes from a variable.',
        'A key typed directly into Connections stays in memory for the session only. To keep it between sessions, store it in a secret variable and enter it as {{name}}.',
      ],
    },
  }),
];
