import { useEffect, useState, type ReactNode } from 'react';
import { ArrowRight, HardDrive, Keyboard, Layers, Lock, MousePointerClick, Share2, WifiOff } from 'lucide-react';
import { SITE } from '../config';
import { TOOLS, TOOLS_COUNT } from '../data/tools';
import { SheetMock } from './mockups/SheetMock';
import { PdfMock } from './mockups/PdfMock';
import { ApiMock } from './mockups/ApiMock';
import { WorkflowMock } from './mockups/WorkflowMock';
import { VscodeMock } from './mockups/VscodeMock';
import { OfficeMock } from './mockups/OfficeMock';
import { AppShell, SheetsSyncView, TOUR, useShell } from './mockups/AppShell';
import { SharePublishPanel } from './SharePublish';
import { Container, SectionHead, Steps, Window, cn } from './ui';

export interface Feature { id: string; eyebrow: string; title: string; body: ReactNode; steps: string[]; mock: ReactNode; hint?: string; label?: string }

const FEATURES: Feature[] = [
  {
    id: 'sheetvue', label: 'SheetVue', eyebrow: 'Spreadsheets', title: 'Open real Excel files and work on them',
    body: 'SheetVue opens .xlsx, .xls, .ods and CSV with formulas, formatting, multiple sheets and charts, and saves them back as real Excel files. No upload, no conversion service.',
    steps: ['Drop an Excel or CSV file on SheetVue, or start a blank sheet.', 'Edit cells and formulas: SUM, VLOOKUP, IF, pivots and hundreds more functions recalculate as you type.', 'Add a chart, then save as .xlsx, CSV or PDF.'],
    mock: <SheetMock />, hint: 'Change a number in the Units column.',
  },
  {
    id: 'cloud', label: 'Google Sheets & cloud', eyebrow: 'Cloud files', title: 'Google Sheets, Drive, OneDrive, SharePoint and Dropbox',
    body: 'Connect your accounts once, then open, save and convert cloud files from any tool. Link an Excel file on your computer to a Google Sheet and keep the two in sync: only changed cells are sent, edits in different cells merge, and when the same cell changed in both places you choose what to keep.',
    steps: ['Settings → Connections: sign in to Google, Microsoft or Dropbox in your browser. Devvy never sees your password.', 'Open Google Sheets, choose a sheet, then “Save a linked copy…” to your computer.', 'Work on the file in Excel or SheetVue and press Sync, or let it sync every few minutes or whenever you save.'],
    mock: <Window title="Google Sheets"><div className="h-[330px]"><SheetsSyncView compact /></div></Window>,
    hint: 'Edit on either side, then press Sync. Edit both to see the conflict dialog. Works in the desktop app, free.',
  },
  {
    id: 'pdf', label: 'PDF Studio', eyebrow: 'PDF Studio', title: 'Sign, redact and fill PDFs without uploading them',
    body: 'View, annotate, reorder, fill forms, sign and redact in one place. Redaction removes the text under the box, not just the pixels on top of it. Certificate signing and verification are built in.',
    steps: ['Open a PDF in PDF Studio.', 'Pick a tool from the toolbar: annotate, fill the form, sign, or draw redaction boxes.', 'Save. You get a new PDF and the original is left as it was.'],
    mock: <PdfMock />, hint: 'Click the toolbar to see each tool.',
  },
  {
    id: 'office', label: 'Office', eyebrow: 'Office', title: 'Convert Word, Excel and PowerPoint in batches',
    body: 'Word to PDF, Excel to CSV, PowerPoint to PDF or images, PDF back to Word, and dozens more. Inspect, merge, split and clean Office files, remove metadata, and fill .docx templates from a spreadsheet.',
    steps: ['Drop one file or a whole folder.', 'Choose the output format for each file, or one for all.', 'Download the results one by one or as a single zip.'],
    mock: <OfficeMock />,
  },
  {
    id: 'api', eyebrow: 'API client', title: 'A full API client, not a toy',
    body: 'REST, GraphQL, gRPC, WebSocket and SSE in one collection. Environments and {{variables}}, auth from Bearer to OAuth 2.0 with PKCE and AWS Signature v4, pre-request and test scripts with Postman’s pm API, and a collection runner with data files and JUnit or HTML reports. Import Postman and Insomnia exports, OpenAPI, Swagger, HAR or curl; export back to Postman or OpenAPI.',
    steps: ['Import a Postman collection, an Insomnia export or an OpenAPI file, or paste a curl command.', 'Choose an environment so {{baseUrl}} and tokens fill in.', 'Send, inspect the response and add tests; run the whole collection in one go.'],
    mock: <ApiMock />, hint: 'Switch between protocols.',
  },
  {
    id: 'workflows', eyebrow: 'Workflows', title: 'Automate with APIs, code and AI',
    body: `Connect steps on a canvas: call several APIs at once, reshape the data with JavaScript, Python or a shell command, ask an AI model to summarise it, check servers over SSH, and use any of the ${TOOLS_COUNT} tools in between. Run it by hand, or schedule it on your computer or a server.`,
    steps: ['Start from a template (several APIs, API to Python to CSV, AI summary, SSH health check) or an empty canvas.', 'Add steps and connect outputs to inputs. Keep API keys and passwords in secret variables.', 'Press Run and watch each step. Save it, then run it again or put it on a schedule.'],
    mock: <WorkflowMock />, hint: 'Switch between example workflows.',
  },
  {
    id: 'vscode', eyebrow: 'In your editor and on your desktop', title: 'Run any text tool on your selection',
    body: 'The extension brings every browser tool into VS Code, Cursor, Windsurf and VSCodium, free, and the heavy tools set up in one click. Select text, press Ctrl+Alt+D, pick a tool, and the result replaces the selection, goes below it, opens in a tab or lands on the clipboard. The desktop app works with no connection at all.',
    steps: ['Install the extension from the Marketplace or Open VSX.', 'Select some text and press Ctrl+Alt+D (Cmd+Alt+D on macOS).', 'Pick a tool. Ctrl+Alt+Shift+D runs the same tool again.'],
    mock: <VscodeMock />, hint: 'Press the blue button to step through.',
  },
  {
    id: 'own-tools', label: 'Your own tools', eyebrow: 'Bring your own tools', title: 'Bring your own tools, in any stack',
    body: <>Python, Java, Go, Node, .NET, a command-line program or a container: describe the tool in one devvy-tool.json and it gets the same tabs, search, inputs and outputs as the built-in tools. A form is drawn for you, or bring your own web app; it runs sandboxed and reaches its backend only through Devvy. Programs run on your computer, after you trust them, with time and memory limits and only the secrets they declare. Templates, a CLI and a CI workflow are open source; adding tools in the app is free, and company tool catalogs are part of Enterprise.</>,
    steps: ['Start from a template (Python, Java, Node, Go, a command, a form or a web app) or add devvy-tool.json to a tool you have.', 'Tool Builder → Add a tool: from its folder, a zip, a Git URL or the manifest. Review what it runs, trust it, and run its tests in the live test panel.', 'Or publish it from its repository’s CI to your company’s catalog, and everyone subscribed gets it and its updates.'],
    mock: <OwnToolMock />, hint: 'The manifest of the Python template.',
  },
];
export const featureById = (id: string) => FEATURES.find((f) => f.id === id)!;

function OwnToolMock() {
  const lines: [string, string][] = [
    ['"manifestVersion"', '2'], ['"id"', '"checksum"'], ['"name"', '"Checksum"'], ['"version"', '"1.0.0"'],
    ['"inputs"', '[{ "id": "text", "kind": "code" }]'], ['"options"', '[{ "id": "algorithm", "kind": "select" }]'],
    ['"outputs"', '[{ "id": "digest", "kind": "text" }]'], ['"frontend"', '{ "type": "form" }'],
    ['"backend"', '{ "type": "http", "start": ["python3", "backend/server.py"] }'], ['"runtimes"', '["python>=3.9"]'],
  ];
  return (
    <Window title="devvy-tool.json">
      <pre className="overflow-x-auto p-4 font-mono text-[12px] leading-6 text-fg-muted">{'{\n'}{lines.map(([k, v], i) => (
        <span key={k}>{'  '}<span className="text-accent">{k}</span>: <span className="text-fg">{v}</span>{i < lines.length - 1 ? ',' : ''}{'\n'}</span>
      ))}{'}'}</pre>
      <div className="flex flex-wrap gap-1.5 border-t border-line px-4 py-3 text-2xs">
        {['Python', 'Java', 'Go', 'Node', '.NET', 'Command', 'Container', 'Web app'].map((s) => <span key={s} className="rounded-md border border-line px-2 py-0.5 text-fg-muted">{s}</span>)}
      </div>
    </Window>
  );
}

const PILLARS = [
  { icon: Lock, title: 'Private by default', body: 'Most tools run on your device. Files are never uploaded unless a tool says so.' },
  { icon: WifiOff, title: 'Works offline', body: 'The desktop app and extension work with no connection; besides update checks, the only optional network use is anonymous usage counts, off unless you turn them on. In the web app an open tab keeps working offline; reloading it needs a connection.' },
  { icon: HardDrive, title: 'Heavy tools on your machine', body: 'Video and audio, OCR, Office to PDF and background removal run on your own computer, in every plan.' },
  { icon: Keyboard, title: 'Search, not menus', body: 'Type “merge pdf”, “camel case” or “emi” and land on the right tool with the right mode.' },
  { icon: Layers, title: 'One consistent workbench', body: 'Tabs, favourites, recent, collections and {{variables}}, with copy and download on every result.' },
  { icon: Share2, title: 'Share and reuse', body: 'Send a link that opens a tool, export your own tools and workflows as files, and copy share links for cloud files.' },
];

/** The sections of /features/, in order, for the in-page bar. Old links (#documents, #features) land on the first of their group. */
const SECTIONS: { id: string; label: string }[] = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'workflows', label: 'Workflows' },
  { id: 'sheetvue', label: 'Spreadsheets' },
  { id: 'cloud', label: 'Cloud files' },
  { id: 'pdf', label: 'PDF Studio' },
  { id: 'office', label: 'Office' },
  { id: 'api', label: 'API client' },
  { id: 'own-tools', label: 'Your own tools' },
  { id: 'vscode', label: 'VS Code & desktop' },
  { id: 'share', label: 'Share & publish' },
  { id: 'privacy', label: 'Privacy' },
];

/**
 * One feature: text on one side, the working sketch on the other. `flip` puts the sketch first on wide
 * screens; `compact` (the home page) leaves out the steps and links to the full section on /features/.
 */
export function FeatureRow({ f, flip, compact, extra }: { f: Feature; flip?: boolean; compact?: boolean; extra?: ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[5fr_7fr] lg:gap-14">
      <div className={cn(flip && 'lg:order-2')}>
        <div className="eyebrow font-mono">{'// '}{f.eyebrow.toLowerCase()}</div>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-fg sm:text-[28px] sm:leading-tight">{f.title}</h2>
        <p className="mt-3 text-[15px] leading-7 text-fg-muted">{f.body}</p>
        {compact ? (
          <a href={`/features/#${f.id}`} className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">More about {f.label ?? f.eyebrow}<ArrowRight size={14} /></a>
        ) : (
          <>
            <div className="mt-5 text-2xs font-semibold uppercase tracking-wider text-fg-subtle">How to use it</div>
            <Steps steps={f.steps} className="mt-3 space-y-2" />
          </>
        )}
        {extra}
      </div>
      <div className={cn('min-w-0', flip && 'lg:order-1')}>
        {f.mock}
        {f.hint && <p className="mt-2 text-center text-2xs text-fg-subtle">{f.hint}</p>}
      </div>
    </div>
  );
}

function WorkspacePanel() {
  const shell = useShell();
  const [step, setStep] = useState(0);
  const tour = TOUR.filter((t) => !['Google Sheets sync', 'SheetVue'].includes(t.label));
  return (
    <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[4fr_8fr] lg:gap-12">
      <div>
        <div className="eyebrow font-mono">{'// workspace'}</div>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-fg sm:text-[28px] sm:leading-tight">One workbench that works like your code editor</h2>
        <p className="mt-3 text-[15px] leading-7 text-fg-muted">Type “merge pdf”, “camel case” or “emi” and land on the right tool with the right mode. Tabs, favourites, recent, collections and {'{{variables}}'}, with copy and download on every result.</p>
        <div className="mt-5 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-fg-subtle"><MousePointerClick size={12} className="text-accent" />Try it in the replica</div>
        <div className="mt-2 flex flex-wrap gap-1.5" role="toolbar" aria-label="Tour">
          {tour.map((t, i) => (
            <button key={t.label} type="button" onClick={() => { t.run(shell); setStep(i); }} aria-pressed={step === i}
              className={cn('inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
                step === i ? 'border-accent/50 bg-accent/10 text-accent' : 'border-line bg-panel text-fg-muted hover:border-line-strong hover:text-fg')}>
              <t.icon size={12} />{t.label}
            </button>
          ))}
        </div>
        <p className="mt-3 min-h-[40px] text-xs leading-5 text-fg-muted" aria-live="polite">{tour[step].hint}</p>
      </div>
      <div className="min-w-0"><AppShell s={shell} height="h-[460px]" /></div>
    </div>
  );
}

function PrivacyPanel() {
  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[5fr_7fr] lg:gap-14">
      <div>
        <div className="eyebrow font-mono">{'// privacy'}</div>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight text-fg sm:text-[28px] sm:leading-tight">Your files stay on your device</h2>
        <p className="mt-3 text-[15px] leading-7 text-fg-muted">
          Browser tools run on your device: files you open in them are not uploaded, stored or seen by us. In the desktop app and VS Code the heavy tools run on your own machine too.
          Cloud tools talk directly to the service you connect. No account needed, no ads, no selling data.
        </p>
        <p className="mt-3 text-[15px] leading-7 text-fg-muted">
          In the desktop app and VS Code everything runs on your machine, in every plan: it needs no Devvy server. Your files and data never leave it; the only optional network use is anonymous daily usage counts, off unless you turn them on, and the apps check for updates. In the web app a few tools send a file to Devvy’s server, which processes it and does not keep it; each tool says so where you drop the file and in its help. You can check it in your browser’s network panel.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <a href="/privacy.html" className="btn-ghost h-9 py-0 text-xs">Privacy policy</a>
          <a href="/download/" className="btn-ghost h-9 py-0 text-xs">Get the offline desktop app<ArrowRight size={13} /></a>
        </div>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {PILLARS.map(({ icon: I, title, body }) => (
          <li key={title} className="card p-4">
            <I size={17} className="text-accent" />
            <div className="mt-2 text-sm font-semibold text-fg">{title}</div>
            <p className="mt-1 text-[13px] leading-5 text-fg-muted">{body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The section in view, for the in-page bar. */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (seen[0]) setActive(seen[0].target.id);
    }, { rootMargin: '-120px 0px -55% 0px' });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [ids]);
  return active;
}

const IDS = SECTIONS.map((s) => s.id);

function Section({ id, children, ruled = true }: { id: string; children: ReactNode; ruled?: boolean }) {
  return <section id={id} className={cn('scroll-mt-4 py-14 sm:py-16', ruled && 'border-t border-line')}>{children}</section>;
}

/** The /features/ page: every feature area, one after another, with a bar of anchors that follows the page. */
export function Features() {
  const active = useActiveSection(IDS);
  return (
    <>
      <div className="relative overflow-hidden border-b border-line">
        <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />
        <Container className="relative pb-10 pt-12 sm:pb-12 sm:pt-16">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <SectionHead eyebrow="Features" title="The tools you open ten times a day, in one place" className="max-w-3xl">
              Formatters and converters for the quick jobs, and full editors for the big ones: spreadsheets, PDFs, Office files, an API client
              and workflows. Each section below is a working sketch of the real screen.
            </SectionHead>
            <a href="/tools/" className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-accent hover:underline">Browse all tools<ArrowRight size={14} /></a>
          </div>
        </Container>
      </div>

      <nav aria-label="On this page" className="sticky top-[45px] z-40 border-b border-line bg-canvas/90 backdrop-blur-md">
        <Container>
          <ul className="scroll-thin -mx-5 flex gap-1 overflow-x-auto px-5 py-1.5 sm:mx-0 sm:px-0">
            {SECTIONS.map((s) => (
              <li key={s.id} className="shrink-0">
                <a href={`#${s.id}`} aria-current={active === s.id ? 'true' : undefined}
                  className={cn('block whitespace-nowrap rounded-md px-2.5 py-1 text-xs transition-colors', active === s.id ? 'bg-accent/10 font-medium text-accent' : 'text-fg-muted hover:bg-raised hover:text-fg')}>{s.label}</a>
              </li>
            ))}
          </ul>
        </Container>
      </nav>

      <Container>
        <Section id="workspace" ruled={false}><WorkspacePanel /></Section>
        <Section id="workflows"><FeatureRow f={featureById('workflows')} flip /></Section>
        <span id="documents" className="block scroll-mt-4" aria-hidden />
        <Section id="sheetvue"><FeatureRow f={featureById('sheetvue')} /></Section>
        <Section id="cloud"><FeatureRow f={featureById('cloud')} flip /></Section>
        <Section id="pdf"><FeatureRow f={featureById('pdf')} /></Section>
        <Section id="office"><FeatureRow f={featureById('office')} flip /></Section>
        <Section id="api"><FeatureRow f={featureById('api')} /></Section>
        <Section id="own-tools"><FeatureRow f={featureById('own-tools')} extra={<a href={`${SITE.github}/blob/main/docs/guide/onboard-a-tool.md`} className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">How to onboard a tool<ArrowRight size={14} /></a>} /></Section>
        <Section id="vscode"><FeatureRow f={featureById('vscode')} flip extra={<a href="/download/" className="mt-5 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">Get the extension or the desktop app<ArrowRight size={14} /></a>} /></Section>
        <Section id="share"><SharePublishPanel /></Section>
        <Section id="privacy"><PrivacyPanel /></Section>
      </Container>

      <div className="border-t border-line">
        <Container className="flex flex-col items-center justify-between gap-4 py-10 text-center sm:flex-row sm:text-left">
          <div>
            <div className="text-lg font-semibold text-fg">Try any of it now, free</div>
            <p className="mt-1 text-sm text-fg-muted">No account and no install. Every tool is free, unlimited, for life.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <a href={SITE.appUrl} className="btn-primary px-5">Open the app<ArrowRight size={15} /></a>
            <a href="/contribute/" className="btn-ghost px-5">Contribute</a>
          </div>
        </Container>
      </div>
    </>
  );
}
