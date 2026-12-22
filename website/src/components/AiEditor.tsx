import type { ReactNode } from 'react';
import { ArrowRight, Ban, Bot, Check, FileText, Globe, Hammer, Hourglass, KeyRound, Lock, Plug, Puzzle, ShieldCheck, Sparkles, ToggleLeft, Wrench } from 'lucide-react';
import { DOWNLOADS, OPEN_SOURCE_EXTENSIONS, SITE } from '../config';
import { Band, PageSection, SectionHead, cn } from './ui';

/**
 * "AI in your editor": the AI assistant in VS Code, Cursor, Windsurf, Antigravity, Claude Desktop or Claude Code
 * calls Devvy's tools over MCP (backend/mcp_server.py, docs/guide/ai-assistants.md). Shown on the home page
 * (AiHomeSection) and on /ai/ (AiPage). Claim only what ships: SOON and `soon` are the only places for what does not yet.
 */

const GUIDE = `${SITE.github}/blob/main/docs/guide/ai-assistants.md`;

/** Prompts that work today, each with the Devvy tool the assistant reaches for. */
export const PROMPTS: { prompt: string; tool: string; result: string }[] = [
  { prompt: 'Format this JSON and convert it to CSV.', tool: 'devvy_run_tool', result: 'Finds the JSON formatter and JSON to CSV in the catalogue and runs them.' },
  { prompt: 'Make a mock API for /users that returns 3 users.', tool: 'devvy_mock_create', result: 'A local endpoint on 127.0.0.1 your app can call right away.' },
  { prompt: 'Convert ~/Documents/report.docx to PDF.', tool: 'devvy_convert_document', result: 'Word, PowerPoint, Excel or OpenDocument to PDF, on your computer.' },
  { prompt: 'Compress these screenshots to WebP, under 200 KB each.', tool: 'devvy_image_convert', result: 'Convert, compress or resize images to PNG, JPEG, WebP, AVIF or GIF (reads HEIC too).' },
  { prompt: 'What tools do you have for JWTs?', tool: 'devvy_list_tools', result: 'Searches about 300 tools and lists their inputs and options.' },
  { prompt: 'Summarise the PDF at ~/Downloads/contract.pdf.', tool: 'devvy_pdf_text', result: 'Reads the PDF’s text page by page for the assistant.' },
];

/** How to turn it on, per editor. */
const EDITORS: { name: string; how: ReactNode }[] = [
  { name: 'VS Code (Copilot agent mode)', how: <>Install the Devvy extension. <b>Devvy</b> shows up in VS Code’s MCP servers by itself (VS Code 1.101 or later). Nothing to configure.</> },
  { name: 'Cursor, Windsurf, Antigravity', how: <>Run <b>Devvy: Connect AI Assistants…</b> from the Command Palette, tick the editor, check the entry it shows you, press <b>Connect</b>, then restart the editor.</> },
  { name: 'Claude Desktop, Claude Code', how: <>The same command, <b>Devvy: Connect AI Assistants…</b>, writes their config after showing you the exact entry. <b>Undo</b> takes it back. Or install Devvy for Claude directly, below.</> },
];

/** The safety model, in plain words. */
const SAFETY: { icon: typeof Lock; title: string; body: string }[] = [
  { icon: Lock, title: 'Your computer only', body: 'The tools are served by Devvy’s engine on 127.0.0.1 and need the engine’s key. The public Devvy server never offers them.' },
  { icon: Ban, title: 'Web pages are refused', body: 'Requests from a browser page are turned away even with the key, so no website can call these tools.' },
  { icon: ToggleLeft, title: 'Network and code: off until you allow', body: 'Sending web requests and running your workflows stay off until you turn them on. Catalogue tools run with no network access.' },
  { icon: KeyRound, title: 'Secrets stay hidden', body: 'Collections come back with passwords, tokens, keys and cookies hidden. No key is written into another program’s settings.' },
];

/**
 * "Build with Devvy": the assistant saving things in Devvy, in the order of the guide's "Try it". Needs
 * Devvy: Let AI Make Changes… once; every change shows in Devvy as it is saved and can be undone.
 */
export const BUILD: { prompt: string; tool: string }[] = [
  { prompt: 'Create an API collection “Orders” with GET /orders and POST /orders against {{baseUrl}}, and an environment “local” with baseUrl=http://localhost:4000.', tool: 'devvy_collection_save · devvy_variable_set' },
  { prompt: 'Create a mock for it returning 3 sample orders, and a 400 when the body has no items.', tool: 'devvy_mock_create' },
  { prompt: 'Run GET /orders against the mock.', tool: 'devvy_run_request' },
  { prompt: 'Open the JSON formatter with that response.', tool: 'devvy_open_tool' },
  { prompt: 'Undo the last change.', tool: 'devvy_undo_last' },
];

/** Claude: what there is for each Claude app. `soon` marks what arrives with the next Devvy release. */
const CLAUDE: { name: string; how: ReactNode; soon?: string }[] = [
  { name: 'Claude Code: plugin', how: <>In Claude Code run <code className="font-mono">/plugin marketplace add dineshrvl/devvy</code>, then <code className="font-mono">/plugin install devvy@devvy</code>. You get the tools, skills for data, documents, mocks and building, and <code className="font-mono">/devvy:mock</code>.</> },
  { name: 'Claude Desktop: one-click extension', how: <>Download <code className="font-mono">devvy.mcpb</code> from the release and open it. If Devvy’s engine is not on your computer, the extension downloads it once and checks its SHA-256.</>, soon: 'with the next release' },
  { name: 'claude.ai: skills', how: <>Upload the skills from <code className="font-mono">devvy-skills.zip</code> in Customize, Skills. They teach Claude how to use Devvy’s tools wherever they are connected.</>, soon: 'with the next release' },
  { name: 'claude.ai, Desktop and mobile: connector', how: <>Add a custom connector in Claude’s Settings, Connectors, with the URL <code className="font-mono">https://mcp.thedevvy.com/mcp</code>. Devvy’s text tools then run on our server, with nothing to install and nothing stored.</>, soon: 'coming soon' },
];

/** "Why tools, if the AI can do it?": the same five lines in the guide and the extension's README. */
export const WHY: string[] = [
  'Big files never enter the chat, so you save tokens and the context stays clean.',
  'Exact, tested results every time.',
  'What it makes is saved in Devvy and keeps working after the chat: collections, mocks, workflows.',
  'Scheduled workflows run with no AI and no tokens.',
  'Your data stays on your computer.',
];

/** Not released yet. */
export const SOON: string[] = [
  'Devvy in Claude’s plugin directory',
];

/** Where to get the extension: the Marketplace listing when it is live, otherwise the download page. */
function InstallLinks({ center }: { center?: boolean }) {
  const ext = DOWNLOADS.extension;
  return (
    <div className="flex flex-col gap-2">
      <div className={cn('flex flex-col gap-3 sm:flex-row', center && 'justify-center')}>
      {ext.listed
        ? <a href={ext.marketplace} data-track="download" data-platform="vscode-marketplace" className="btn-primary px-5"><Puzzle size={16} />Install for VS Code</a>
        : <a href="/download/" className="btn-primary px-5"><Puzzle size={16} />Get the extension</a>}
      {ext.openVsxListed
        ? <a href={ext.openVsx} data-track="download" data-platform="open-vsx" className="btn-ghost px-5">Open VSX (Cursor, Windsurf)</a>
        : <a href="/download/" className="btn-ghost px-5">Other editors</a>}
      </div>
      <p className={cn('text-xs text-fg-subtle', center && 'text-center')}>
        The VS Code extension is open source (AGPL-3.0): <a href={OPEN_SOURCE_EXTENSIONS[0].source} className="text-accent hover:underline">read its source</a>.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------------------------------------- */
/* The chat mock-up: generic chat styling, the Devvy tool calls as they really are named.          */
/* ---------------------------------------------------------------------------------------------- */

function Bubble({ children }: { children: ReactNode }) {
  return (
    <div className="ml-auto max-w-[88%] rounded-2xl rounded-br-md bg-accent/15 px-3.5 py-2.5 text-[13px] leading-5 text-fg">{children}</div>
  );
}

function Reply({ children }: { children: ReactNode }) {
  return <div className="max-w-[92%] text-[13px] leading-5 text-fg">{children}</div>;
}

/** One tool call, as chat panels show them: the tool's name, its arguments, and what came back. */
function ToolCall({ name, args, result }: { name: string; args: string; result?: ReactNode }) {
  return (
    <div className="max-w-[92%] overflow-hidden rounded-lg border border-line bg-canvas/70 text-[12px]">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <Check size={13} className="shrink-0 text-ok" />
        <span className="text-fg-muted">Ran</span>
        <code className="font-mono font-semibold text-accent">{name}</code>
        <span className="ml-auto hidden shrink-0 rounded bg-raised px-1.5 font-mono text-[10px] text-fg-subtle sm:inline">Devvy</span>
      </div>
      <div className="border-t border-line px-2.5 py-1.5 font-mono text-[11px] leading-4 text-fg-subtle">
        <div className="truncate">{args}</div>
        {result && <div className="mt-1 text-fg-muted">{result}</div>}
      </div>
    </div>
  );
}

const Code = ({ children, wrap }: { children: string; wrap?: boolean }) => (
  <pre className={cn('mt-2 overflow-x-auto rounded-md border border-line bg-canvas px-2.5 py-2 font-mono text-[11px] leading-4 text-fg-muted', wrap && 'whitespace-pre-wrap break-all')}>{children}</pre>
);

/** A static, illustrative chat in which an editor's AI assistant uses Devvy's tools. */
export function AiChatMock({ className }: { className?: string }) {
  return (
    <figure className={cn('overflow-hidden rounded-xl border border-line-strong bg-panel shadow-window', className)} aria-label="Illustration: an AI assistant in an editor's chat uses Devvy's tools to convert JSON to CSV and create a mock API">
      <div className="flex h-9 items-center gap-2 border-b border-line bg-canvas px-3 text-xs">
        <Sparkles size={13} className="text-accent" />
        <span className="font-medium text-fg">Chat</span>
        <span className="text-fg-subtle">· agent</span>
        <span className="chip ml-auto border-accent/30 bg-accent/10 text-accent"><Wrench size={11} />Devvy tools on</span>
      </div>
      <div className="space-y-3 p-4" aria-hidden>
        <Bubble>
          Format this JSON and convert it to CSV.
          <Code wrap>{'[{"id":1,"name":"Ada","role":"admin"},{"id":2,"name":"Linus","role":"dev"},{"id":3,"name":"Grace","role":"dev"}]'}</Code>
        </Bubble>
        <ToolCall name="devvy_list_tools" args={'{ "query": "json to csv" }'} result="json-to-csv · csv-to-json · json-to-excel …" />
        <ToolCall name="devvy_run_tool" args={'{ "tool": "json-to-csv", "inputs": { … } }'} />
        <Reply>
          Here it is as CSV, 3 rows:
          <Code>{'id,name,role\n1,Ada,admin\n2,Linus,dev\n3,Grace,dev'}</Code>
        </Reply>
        <Bubble>Now make a mock API for /users that returns those 3 users.</Bubble>
        <ToolCall name="devvy_mock_create" args={'{ "name": "Users", "endpoints": [{ "path": "/users", … }] }'} result="url: http://127.0.0.1:52817/api/studio/mock/4f1c…" />
        <Reply>
          Done. <code className="rounded bg-raised px-1 font-mono text-[12px]">GET …/users</code> now answers on your computer with the 3 users.
          It is also in Devvy’s Mock API screen if you want to change it.
        </Reply>
      </div>
      <div className="border-t border-line p-3">
        <div className="flex h-9 items-center rounded-lg border border-line bg-canvas px-3 text-[12px] text-fg-subtle" aria-hidden>Ask anything…</div>
      </div>
      <figcaption className="sr-only">Illustration. The assistant searches Devvy’s tools, runs JSON to CSV, then creates a local mock API.</figcaption>
    </figure>
  );
}

/* ---------------------------------------------------------------------------------------------- */

function PromptList({ items }: { items: typeof PROMPTS }) {
  return (
    <ul className="space-y-2.5">
      {items.map((p) => (
        <li key={p.prompt} className="rounded-xl border border-line bg-panel/70 px-4 py-3">
          <div className="text-[14px] font-medium leading-5 text-fg">“{p.prompt}”</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-5 text-fg-muted">
            <code className="font-mono text-[11px] text-accent">{p.tool}</code>
            <span>{p.result}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function BuildList() {
  return (
    <ol className="space-y-2.5">
      {BUILD.map((b, i) => (
        <li key={b.prompt} className="flex gap-3 rounded-xl border border-line bg-panel/70 px-4 py-3">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs font-semibold text-accent">{i + 1}</span>
          <div>
            <div className="text-[14px] font-medium leading-5 text-fg">“{b.prompt}”</div>
            <code className="mt-1 block font-mono text-[11px] text-accent">{b.tool}</code>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** "Why tools, if the AI can do it?", in a few plain lines. */
function WhyTools({ className }: { className?: string }) {
  return (
    <div className={cn('rounded-2xl border border-line p-5', className)}>
      <div className="text-sm font-semibold text-fg">Why tools, if the AI can do it?</div>
      <ul className="mt-3 space-y-1.5">
        {WHY.map((w) => (
          <li key={w} className="flex gap-2 text-[13px] leading-5 text-fg-muted"><Check size={14} className="mt-0.5 shrink-0 text-accent" />{w}</li>
        ))}
      </ul>
    </div>
  );
}

function Soon() {
  return (
    <div className="rounded-2xl border border-dashed border-line-strong p-5">
      <div className="flex items-center gap-2 text-sm font-semibold text-fg">
        <Hourglass size={15} className="text-fg-subtle" />Coming soon
      </div>
      <ul className="mt-3 space-y-1.5">
        {SOON.map((s) => <li key={s} className="text-[13px] leading-5 text-fg-muted">· {s}</li>)}
      </ul>
    </div>
  );
}

/** Home page band, right under the hero: the pitch, three prompts and the chat mock-up. */
export function AiHomeSection() {
  return (
    <Band id="ai" inner="py-14 sm:py-16">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-14">
        <div>
          <SectionHead as="h2" eyebrow="AI skills and MCP" title={<>The AI in your editor can use Devvy’s <span className="text-accent">300 developer tools</span>.</>}>
            Copilot agent mode in VS Code, Cursor, Windsurf, Antigravity, Claude Desktop and Claude Code can call Devvy to convert,
            format, mock and read files, on your own computer. Just ask in chat.
          </SectionHead>
          <div className="mt-6"><PromptList items={PROMPTS.slice(0, 3)} /></div>
          <p className="mt-5 text-sm leading-6 text-fg-muted">
            Skills go with it: short instructions an assistant follows for a job, such as testing an API with Devvy. The app’s Skills screen lists them, free. <a href={`${SITE.github}/blob/main/docs/guide/skills.md`} className="font-medium text-accent hover:underline">About skills</a>
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <a href="/ai/" className="btn-primary px-5">See how it works<ArrowRight size={15} /></a>
            <a href="/download/" className="btn-ghost px-5"><Puzzle size={15} />Get the extension</a>
          </div>
        </div>
        <AiChatMock />
      </div>
    </Band>
  );
}

/** /ai/: the whole story. */
export function AiPage() {
  return (
    <>
      <PageSection inner="pb-10 sm:pb-14">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-14">
          <div>
            <SectionHead eyebrow="AI in your editor" title={<>The AI in your editor can use Devvy’s <span className="text-accent">300 developer tools</span>.</>}>
              Install the Devvy extension and the AI assistant you already use can format and convert data, turn Word files
              into PDFs, read PDFs, compress images, spin up mock APIs and read your Collections. Every tool runs on your computer.
            </SectionHead>
            <div className="mt-7"><InstallLinks /></div>
            <p className="mt-3 text-xs leading-5 text-fg-subtle">
              Free. Works through MCP, the Model Context Protocol. Devvy’s engine does the work: set it up once with
              <b className="text-fg-muted"> Devvy: Set up the engine</b> (the desktop app has it already).
            </p>
          </div>
          <AiChatMock />
        </div>
      </PageSection>

      <Band id="prompts" inner="py-14">
        <SectionHead as="h2" eyebrow="Try these" title="Ask for the job, not the tool" center className="max-w-3xl">
          Type these in your assistant’s chat. It picks the Devvy tool, and your editor shows you each call.
        </SectionHead>
        <div className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-x-6 md:grid-cols-2">
          <PromptList items={PROMPTS.slice(0, 3)} />
          <div className="mt-2.5 md:mt-0"><PromptList items={PROMPTS.slice(3)} /></div>
        </div>
        <WhyTools className="mx-auto mt-8 max-w-3xl" />
        <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-fg-subtle">
          Also: change and delete mocks, read your saved requests, variables, Collections and workflows, and open a Devvy tool in a tab with its inputs filled in. Sending web requests and running your saved workflows are there too, off until you allow them.
        </p>
      </Band>

      <Band id="setup" inner="py-14">
        <SectionHead as="h2" eyebrow="Set up" title="One extension, every assistant" center className="max-w-3xl">
          Install the Devvy extension in VS Code (or Cursor, Windsurf, VSCodium), then:
        </SectionHead>
        <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-3">
          {EDITORS.map((e) => (
            <li key={e.name} className="card p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><Plug size={17} /></span>
              <h3 className="mt-3 text-sm font-semibold text-fg">{e.name}</h3>
              <p className="mt-1 text-[13px] leading-5 text-fg-muted">{e.how}</p>
            </li>
          ))}
        </ul>
        <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-fg-subtle">
          Devvy writes only its own <code className="font-mono">devvy</code> entry and leaves the rest of the file as it is. Other MCP clients can start the same launcher or connect over HTTP:
          see <a href={GUIDE} className="text-accent hover:underline">the AI assistants guide</a>.
        </p>
      </Band>

      <Band id="safety" inner="py-14">
        <SectionHead as="h2" eyebrow="Safety" title="Local, keyed and off by default where it matters" center className="max-w-3xl">
          An assistant gets Devvy’s tools only on your computer, only through the engine’s key, and never the risky ones until you say so.
        </SectionHead>
        <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SAFETY.map(({ icon: I, title, body }) => (
            <li key={title} className="card p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><I size={17} /></span>
              <div className="mt-3 text-sm font-semibold text-fg">{title}</div>
              <p className="mt-1 text-[13px] leading-5 text-fg-muted">{body}</p>
            </li>
          ))}
        </ul>
        <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-fg-subtle">
          <ShieldCheck size={12} className="mr-1 inline text-accent" />Your editor still asks before each call unless you tell it not to.
          Turn it all off with the <code className="font-mono">devvy.ai.enabled</code> setting.
        </p>
      </Band>

      <Band id="build" inner="py-14">
        <SectionHead as="h2" eyebrow="Build with Devvy" title="Let it build, then undo what you don’t want" center className="max-w-3xl">
          Run <b>Devvy: Let AI Make Changes…</b> once and tick what the assistant may change. Then ask, one at a time.
          Each change appears in Devvy as it is saved.
        </SectionHead>
        <div className="mx-auto mt-10 max-w-3xl"><BuildList /></div>
        <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-fg-subtle">
          <Hammer size={12} className="mr-1 inline text-accent" />Also: saved requests, variables, workflows and My tools.
          <b> Devvy: Undo the AI’s Last Change</b> takes back the last change.
        </p>
      </Band>

      <Band id="claude" inner="py-14">
        <SectionHead as="h2" eyebrow="Claude" title="Devvy for Claude, without the extension" center className="max-w-3xl">
          Claude Code and Claude Desktop can start Devvy themselves. What each may do (web requests, workflows, changes) is set in that app.
        </SectionHead>
        <ul className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {CLAUDE.map((c) => (
            <li key={c.name} className="card p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent"><Bot size={17} /></span>
              <h3 className="mt-3 flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                {c.name}
                {c.soon && <span className="rounded-full bg-hover px-2 py-0.5 text-2xs font-semibold text-fg-subtle">{c.soon}</span>}
              </h3>
              <p className="mt-1 text-[13px] leading-5 text-fg-muted">{c.how}</p>
            </li>
          ))}
        </ul>
        <div className="mx-auto mt-8 max-w-3xl"><Soon /></div>
      </Band>

      <section className="relative overflow-hidden border-t border-line">
        <div className="pointer-events-none absolute bottom-[-260px] left-1/2 h-[420px] w-[900px] -translate-x-1/2 rounded-full bg-accent/10 blur-3xl" aria-hidden />
        <div className="relative mx-auto max-w-site px-5 py-16 text-center sm:px-8 sm:py-20">
          <h2 className="text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Give your assistant a toolbox</h2>
          <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-fg-muted">Free, and everything runs on your own computer.</p>
          <div className="mt-8"><InstallLinks center /></div>
          <p className="mt-4 flex items-center justify-center gap-3 text-xs text-fg-subtle">
            <a href="/download/" className="inline-flex items-center gap-1 hover:text-fg"><Globe size={12} />All downloads</a>
            <a href={GUIDE} className="inline-flex items-center gap-1 hover:text-fg"><FileText size={12} />Read the guide</a>
          </p>
        </div>
      </section>
    </>
  );
}
