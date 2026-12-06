/**
 * Mermaid diagrams. The library (about 600 KB before its per-diagram chunks) is imported on first use only.
 * Diagrams are drawn as standalone SVG with real <text> labels (no HTML inside the SVG), so they stay vectors
 * in a PDF printed by a browser engine and can be exported as SVG or painted to a canvas for PNG.
 */
export type MermaidTheme = 'default' | 'dark' | 'neutral' | 'forest' | 'base';

type Lib = { initialize(c: Record<string, unknown>): void; parse(code: string): Promise<unknown>; render(id: string, code: string): Promise<{ svg: string }> };
let lib: Promise<Lib> | null = null;
let seq = 0;
let chain: Promise<unknown> = Promise.resolve();

const config = (theme: MermaidTheme) => ({
  startOnLoad: false, securityLevel: 'strict', theme, htmlLabels: false, flowchart: { htmlLabels: false }, class: { htmlLabels: false }, state: { htmlLabels: false },
  fontFamily: 'Helvetica, Arial, sans-serif', suppressErrorRendering: true,
});

/** Mermaid's own message without the trailing library version line. */
export function mermaidMessage(e: unknown): string {
  const raw = String((e as Error)?.message ?? (e as { str?: string })?.str ?? e);
  return raw.replace(/\n?(?:mermaid|Syntax error in text\s*mermaid) version [\d.]+\s*$/i, '').trim() || 'The diagram could not be drawn.';
}

/** Draw one diagram. Throws an Error with Mermaid's message (which names the line) when the text is wrong. */
export function renderMermaid(code: string, theme: MermaidTheme = 'default'): Promise<string> {
  const src = code.trim();
  if (!src) return Promise.reject(new Error('The diagram is empty.'));
  // Mermaid keeps global state (configuration, id counters), so diagrams are drawn one at a time.
  const job = chain.then(async () => {
    const m = await (lib ??= import('mermaid').then((x) => (x.default ?? x) as unknown as Lib));
    m.initialize(config(theme));
    const id = `dv-mermaid-${++seq}`;
    try {
      await m.parse(src);
      const { svg } = await m.render(id, src);
      return svg;
    } catch (e) {
      throw new Error(mermaidMessage(e));
    } finally {
      // A failed render can leave its measuring element behind.
      if (typeof document !== 'undefined') for (const el of [document.getElementById(id), document.getElementById(`d${id}`)]) el?.remove();
    }
  });
  chain = job.catch(() => undefined);
  return job;
}

const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BLOCK = /<pre><code class="(?:hljs )?language-mermaid">([\s\S]*?)<\/code><\/pre>/g;

/** True when rendered Markdown holds at least one ```mermaid block. */
export const hasMermaid = (html: string): boolean => html.includes('language-mermaid">');

/**
 * Replace every ```mermaid code block in rendered Markdown with its diagram as inline SVG. A block that cannot
 * be drawn becomes an error box in the same place, with Mermaid's message and the source, and the rest of the
 * document is unaffected.
 */
export async function mermaidInHtml(html: string, theme: MermaidTheme = 'default'): Promise<string> {
  if (!hasMermaid(html)) return html;
  const blocks = [...html.matchAll(BLOCK)];
  const drawn = new Map<string, string>();
  for (const b of blocks) {
    if (drawn.has(b[0])) continue;
    const code = decode(b[1]).replace(/\n$/, '');
    try {
      const svg = await renderMermaid(code, theme);
      drawn.set(b[0], `<figure class="mermaid">${svg}</figure>\n`);
    } catch (e) {
      drawn.set(b[0], `<div class="mermaid-error" role="alert"><strong>This Mermaid diagram could not be drawn</strong><pre>${encode((e as Error).message)}</pre><pre><code>${encode(code)}</code></pre></div>\n`);
    }
  }
  return html.replace(BLOCK, (m) => drawn.get(m) ?? m);
}

export const MERMAID_CSS = 'figure.mermaid{margin:1em 0;text-align:center;break-inside:avoid}figure.mermaid svg{max-width:100%;height:auto}'
  + '.mermaid-error{border:1px solid #cf222e;border-radius:6px;padding:10px 12px;margin:1em 0;font-size:.9em}.mermaid-error strong{color:#cf222e}.mermaid-error pre{margin:.5em 0 0;white-space:pre-wrap}';

/** Pixel size of a Mermaid SVG, from its viewBox. */
export function svgBox(svg: string): { width: number; height: number } {
  const m = /viewBox="\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)\s*"/.exec(svg);
  return { width: m ? Math.ceil(Number(m[1])) : 800, height: m ? Math.ceil(Number(m[2])) : 600 };
}
/** The SVG as a file that opens on its own: XML header, namespace, and a fixed size instead of 100 % width. */
export function standaloneSvg(svg: string, background?: string): string {
  const { width, height } = svgBox(svg);
  let out = svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    let a = attrs.replace(/\swidth="[^"]*"/, '').replace(/\sstyle="[^"]*"/, '').replace(/\sheight="[^"]*"/, '');
    if (!/xmlns=/.test(a)) a += ' xmlns="http://www.w3.org/2000/svg"';
    return `<svg${a} width="${width}" height="${height}">${background ? `<rect width="100%" height="100%" fill="${background}"/>` : ''}`;
  });
  out = out.replace(/<br\s*>/g, '<br/>');
  return `<?xml version="1.0" encoding="UTF-8"?>\n${out}`;
}
/** Paint the SVG to a PNG. `scale` 2 gives a sharp picture on high-density screens and in documents. */
export async function svgToPng(svg: string, scale = 2, background = '#ffffff'): Promise<Blob> {
  const { width, height } = svgBox(svg);
  const url = URL.createObjectURL(new Blob([standaloneSvg(svg)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('The diagram could not be turned into a picture.')); img.src = url; });
    const canvas = document.createElement('canvas');
    const k = Math.min(scale, 16000 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * k)); canvas.height = Math.max(1, Math.round(height * k));
    const g = canvas.getContext('2d');
    if (!g) throw new Error('This device cannot draw pictures here.');
    if (background !== 'transparent') { g.fillStyle = background; g.fillRect(0, 0, canvas.width, canvas.height); }
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('The picture could not be saved.'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

export const MERMAID_TEMPLATES: { id: string; name: string; code: string }[] = [
  { id: 'flowchart', name: 'Flowchart', code: 'flowchart TD\n  A[Order placed] --> B{In stock?}\n  B -- Yes --> C[Pack the order]\n  B -- No --> D[Back-order]\n  D --> E[Notify customer]\n  C --> F[Ship]\n  F --> G([Delivered])' },
  { id: 'sequence', name: 'Sequence diagram', code: 'sequenceDiagram\n  autonumber\n  actor User\n  participant App\n  participant API\n  participant DB as Database\n  User->>App: Sign in\n  App->>API: POST /login\n  API->>DB: Find user\n  DB-->>API: User record\n  alt Password correct\n    API-->>App: 200 and a token\n    App-->>User: Dashboard\n  else Wrong password\n    API-->>App: 401\n    App-->>User: Error message\n  end' },
  { id: 'class', name: 'Class diagram', code: 'classDiagram\n  class Animal {\n    +String name\n    +int age\n    +eat() void\n  }\n  class Dog {\n    +String breed\n    +bark() void\n  }\n  class Cat {\n    +bool indoor\n    +purr() void\n  }\n  Animal <|-- Dog\n  Animal <|-- Cat\n  Dog "1" --> "*" Toy : owns\n  class Toy {\n    +String kind\n  }' },
  { id: 'state', name: 'State diagram', code: 'stateDiagram-v2\n  [*] --> Draft\n  Draft --> Review: Submit\n  Review --> Draft: Changes requested\n  Review --> Approved: Approve\n  Approved --> Published: Publish\n  Published --> [*]' },
  { id: 'er', name: 'Entity relationship', code: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE_ITEM : contains\n  PRODUCT ||--o{ LINE_ITEM : "appears in"\n  CUSTOMER {\n    int id PK\n    string name\n    string email\n  }\n  ORDER {\n    int id PK\n    date placed\n    int customer_id FK\n  }\n  PRODUCT {\n    int id PK\n    string title\n    decimal price\n  }' },
  { id: 'gantt', name: 'Gantt chart', code: 'gantt\n  title Website launch\n  dateFormat YYYY-MM-DD\n  section Design\n  Wireframes      :done, d1, 2027-01-04, 7d\n  Visual design   :active, d2, after d1, 10d\n  section Build\n  Front end       :b1, after d2, 14d\n  Back end        :b2, after d2, 12d\n  section Launch\n  Testing         :t1, after b1, 7d\n  Go live         :milestone, after t1, 0d' },
  { id: 'pie', name: 'Pie chart', code: 'pie showData\n  title Traffic by source\n  "Search" : 46\n  "Direct" : 27\n  "Social" : 15\n  "Email" : 12' },
  { id: 'mindmap', name: 'Mind map', code: 'mindmap\n  root((Product launch))\n    Marketing\n      Blog post\n      Email campaign\n    Engineering\n      Performance\n      Bug fixes\n    Support\n      Help articles\n      Training' },
  { id: 'timeline', name: 'Timeline', code: 'timeline\n  title Company history\n  2019 : Founded\n       : First customer\n  2021 : Series A\n  2023 : Opened second office\n  2026 : 1 million users' },
  { id: 'git', name: 'Git graph', code: 'gitGraph\n  commit id: "init"\n  commit\n  branch feature\n  checkout feature\n  commit id: "add login"\n  commit\n  checkout main\n  merge feature\n  commit tag: "v1.0"' },
  { id: 'journey', name: 'User journey', code: 'journey\n  title Buying a ticket\n  section Find\n    Search for the event: 5: Visitor\n    Compare dates: 3: Visitor\n  section Buy\n    Choose seats: 4: Visitor\n    Pay: 2: Visitor, Payment provider\n  section After\n    Receive the ticket: 5: Visitor' },
  { id: 'quadrant', name: 'Quadrant chart', code: 'quadrantChart\n  title Effort and impact\n  x-axis Low effort --> High effort\n  y-axis Low impact --> High impact\n  quadrant-1 Plan carefully\n  quadrant-2 Do first\n  quadrant-3 Fill in\n  quadrant-4 Avoid\n  Dark mode: [0.3, 0.6]\n  New onboarding: [0.7, 0.85]\n  Fix typos: [0.1, 0.2]\n  Rewrite billing: [0.9, 0.4]' },
  { id: 'xy', name: 'XY chart', code: 'xychart-beta\n  title "Monthly sales"\n  x-axis [Jan, Feb, Mar, Apr, May, Jun]\n  y-axis "Revenue (thousands)" 0 --> 120\n  bar [42, 55, 61, 78, 96, 110]\n  line [42, 55, 61, 78, 96, 110]' },
];
