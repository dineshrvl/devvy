import type { ReactNode } from 'react';
import { Lock, WifiOff, Keyboard, Layers, Share2 } from 'lucide-react';
import { TOOLS } from '../data/tools';
import { SheetMock } from './mockups/SheetMock';
import { PdfMock } from './mockups/PdfMock';
import { ApiMock } from './mockups/ApiMock';
import { WorkflowMock } from './mockups/WorkflowMock';
import { VscodeMock } from './mockups/VscodeMock';
import { OfficeMock } from './mockups/OfficeMock';
import { SheetsSyncView } from './mockups/AppShell';
import { Container, SectionHead, Steps, Window, cn } from './ui';

interface Feature { id: string; eyebrow: string; title: string; body: ReactNode; steps: string[]; mock: ReactNode; hint?: string }

const FEATURES: Feature[] = [
  {
    id: 'sheetvue', eyebrow: 'Spreadsheets', title: 'Open real Excel files and work on them',
    body: 'SheetVue opens .xlsx, .xls, .ods and CSV with formulas, formatting, multiple sheets and charts, and saves them back as real Excel files. No upload, no conversion service.',
    steps: ['Drop an Excel or CSV file on SheetVue, or start a blank sheet.', 'Edit cells and formulas: SUM, VLOOKUP, IF, pivots and hundreds more functions recalculate as you type.', 'Add a chart, then save as .xlsx, CSV or PDF.'],
    mock: <SheetMock />, hint: 'Change a number in the Units column.',
  },
  {
    id: 'cloud', eyebrow: 'Cloud files', title: 'Google Sheets, Drive, OneDrive, SharePoint and Dropbox',
    body: 'Connect your accounts once, then open, save and convert cloud files from any tool. Link an Excel file on your computer to a Google Sheet and keep the two in sync: only changed cells are sent, edits in different cells merge, and when the same cell changed in both places you choose what to keep. Nothing is ever overwritten silently.',
    steps: ['Settings → Connections: sign in to Google, Microsoft or Dropbox in your browser. Devvy never sees your password.', 'Open Google Sheets, choose a sheet, then “Save a linked copy…” to your computer.', 'Work on the file in Excel or SheetVue and press Sync, or let it sync every few minutes or whenever you save.'],
    mock: <Window title="Google Sheets"><div className="h-[330px]"><SheetsSyncView compact /></div></Window>,
    hint: 'Edit on either side, then press Sync. Edit both to see the conflict dialog. Linking Office and Google Sheets to files on your computer works in the desktop app, free.',
  },
  {
    id: 'pdf', eyebrow: 'PDF Studio', title: 'Sign, redact and fill PDFs without uploading them',
    body: 'View, annotate, reorder, fill forms, sign and redact in one place. Redaction removes the text under the box, not just the pixels on top of it. Certificate signing and verification are built in.',
    steps: ['Open a PDF in PDF Studio.', 'Pick a tool from the toolbar: annotate, fill the form, sign, or draw redaction boxes.', 'Save. You get a new PDF and the original is left as it was.'],
    mock: <PdfMock />, hint: 'Click the toolbar to see each tool.',
  },
  {
    id: 'api', eyebrow: 'API client', title: 'A full API client, not a toy',
    body: 'Collections, environments and {{variables}}, auth helpers, pre-request scripts, tests and a collection runner. REST, GraphQL, gRPC and WebSocket. Import from Postman, OpenAPI or curl.',
    steps: ['Import a Postman collection or OpenAPI file, or paste a curl command.', 'Choose an environment so {{baseUrl}} and tokens fill in.', 'Send, inspect the response and add tests; run the whole collection in one go.'],
    mock: <ApiMock />, hint: 'Switch between protocols.',
  },
  {
    id: 'workflows', eyebrow: 'Workflows', title: 'Automate with APIs, code and AI',
    body: 'Connect steps on a canvas: call several APIs at once, reshape the data with JavaScript, Python or a shell command, ask an AI model to summarise it, check servers over SSH, and use any of the 850+ tools in between. Run it by hand, or schedule it on your computer or a server.',
    steps: ['Start from a template (several APIs, API to Python to CSV, AI summary, SSH health check) or an empty canvas.', 'Add steps and connect outputs to inputs. Keep API keys and passwords in secret variables.', 'Press Run and watch each step. Save it, then run it again or put it on a schedule.'],
    mock: <WorkflowMock />, hint: 'Switch between example workflows.',
  },
  {
    id: 'vscode', eyebrow: 'In your editor', title: 'Run any text tool on your selection',
    body: 'The extension brings every browser tool into VS Code, Cursor, Windsurf and VSCodium, free, and the heavy tools set up in one click. Select text, press Ctrl+Alt+D, pick a tool, and the result replaces the selection, goes below it, opens in a tab or lands on the clipboard. Spreadsheets, PDFs and Office files open in Devvy’s viewers.',
    steps: ['Install the extension from the Marketplace or Open VSX.', 'Select some text and press Ctrl+Alt+D (Cmd+Alt+D on macOS).', 'Pick a tool. Ctrl+Alt+Shift+D runs the same tool again.'],
    mock: <VscodeMock />, hint: 'Press the blue button to step through.',
  },
  {
    id: 'office', eyebrow: 'Office', title: 'Convert Word, Excel and PowerPoint in batches',
    body: 'Word to PDF, Excel to CSV, PowerPoint to PDF or images, PDF back to Word, and dozens more. Inspect, merge, split and clean Office files, remove metadata, and fill .docx templates from a spreadsheet.',
    steps: ['Drop one file or a whole folder.', 'Choose the output format for each file, or one for all.', 'Download the results one by one or as a single zip.'],
    mock: <OfficeMock />,
  },
];

const PILLARS = [
  { icon: Lock, title: 'Private by default', body: `${TOOLS.browser} tools run on your device. Files are never uploaded unless a tool says so.` },
  { icon: WifiOff, title: 'Works offline', body: 'The desktop app and extension work with no connection; the web app keeps working once loaded.' },
  { icon: Keyboard, title: 'Search, not menus', body: 'Type “merge pdf”, “camel case” or “emi” and land on the right tool with the right mode.' },
  { icon: Layers, title: 'One consistent workbench', body: 'Tabs, favourites, recent, collections and {{variables}}, with copy and download on every result.' },
  { icon: Share2, title: 'Share and reuse', body: 'Send a link that opens a tool, export your own tools and workflows as files, and copy share links for cloud files.' },
];

export function Features() {
  return (
    <section id="features" className="border-t border-line py-24">
      <Container>
        <SectionHead eyebrow="What you get" title="The tools you open ten times a day, in one place" center>
          Formatters and converters for the quick jobs, and full editors for the big ones. Each one below is a working sketch of the real screen.
        </SectionHead>
        <div className="mt-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {PILLARS.map(({ icon: I, title, body }) => (
            <div key={title} className="card p-5">
              <I size={18} className="text-accent" />
              <div className="mt-3 text-sm font-semibold text-fg">{title}</div>
              <p className="mt-1.5 text-sm leading-6 text-fg-muted">{body}</p>
            </div>
          ))}
        </div>
        <div className="mt-24 space-y-28">
          {FEATURES.map((f, i) => (
            <article key={f.id} id={f.id} className="grid grid-cols-1 items-center gap-10 lg:grid-cols-[5fr_7fr] lg:gap-16">
              <div className={cn(i % 2 === 1 && 'lg:order-2')}>
                <div className="eyebrow font-mono">{'// '}{f.eyebrow.toLowerCase()}</div>
                <h3 className="mt-3 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{f.title}</h3>
                <p className="mt-4 text-base leading-7 text-fg-muted">{f.body}</p>
                <div className="mt-6 text-xs font-semibold uppercase tracking-wider text-fg-subtle">How to use it</div>
                <Steps steps={f.steps} />
              </div>
              <div className={cn('min-w-0', i % 2 === 1 && 'lg:order-1')}>
                {f.mock}
                {f.hint && <p className="mt-3 text-center text-2xs text-fg-subtle">{f.hint}</p>}
              </div>
            </article>
          ))}
        </div>
      </Container>
    </section>
  );
}
