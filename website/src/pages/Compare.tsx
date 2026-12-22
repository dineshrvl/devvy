/**
 * /compare/ ("Why Devvy"): the four ways a company gets its tools, compared by what they mean for the business, not
 * feature by feature against a named product. The other columns describe what is typical and say so. EVIDENCE is the
 * place for facts about others: each needs a source that was read. What only Enterprise does says so in its cell.
 */
import { ArrowRight, Download, ExternalLink } from 'lucide-react';
import { TOOLS_COUNT } from '../data/tools';
import { Breadcrumbs, Layout } from './Layout';
import { H2 } from './Marketplace';

const COLUMNS = ['Online tools', 'In-house scripts and apps', 'Per-user software', 'Devvy'] as const;

const ROWS: { topic: string; cells: [string, string, string, string] }[] = [
  { topic: 'Where your data goes', cells: [
    'To someone else’s server, usually with no contract.',
    'Wherever each script saves or sends it. Rarely written down.',
    'To the vendor’s cloud, under its terms.',
    'It stays on your computers. In the desktop app, tools run locally; cloud tools talk only to services you connect.'] },
  { topic: 'Who is in control', cells: [
    'Whoever picked the first search result.',
    'Whoever wrote it.',
    'Your admin, for that one product.',
    'You. Turn tools off by role. With Enterprise, one signed catalogue for the whole company.'] },
  { topic: 'The same answer for everyone', cells: [
    'Two sites, two results.',
    'Copies drift apart from laptop to laptop.',
    'Yes, inside that product.',
    'One tool, with its rules and tests, used the same way by every team.'] },
  { topic: 'When its author is gone', cells: [
    'The site changes hands, fills with ads or disappears.',
    'The knowledge leaves with the person.',
    'Plans and features change when the vendor decides.',
    'The tool stays, described in one standard file. The version you licensed keeps working.'] },
  { topic: 'Building something new', cells: [
    'Not possible.',
    'A small project each time: screen, sign-in, hosting, support.',
    'Within what the vendor allows.',
    'Bring a script, a service or a web app. Devvy gives it the screen, the inputs, the search and the limits.'] },
  { topic: 'Working with AI', cells: [
    'You paste the same data into one more website.',
    'Each script needs its own integration.',
    'The vendor’s own assistant, often at extra cost.',
    'The assistant you already use runs Devvy’s tools on your computer, over MCP. With Enterprise, AI also builds tools and works in workflows, with your key or a local model.'] },
  { topic: 'A record of who did what', cells: [
    'None.',
    'None, unless somebody built it.',
    'Often, on the higher plans.',
    'With Enterprise: who ran which tool and when, without storing what they put in.'] },
  { topic: 'Without a connection', cells: [
    'Does not work.',
    'Depends on the script.',
    'Usually limited.',
    'The desktop app’s local tools work offline.'] },
  { topic: 'What it costs', cells: [
    'Usually free, with ads or limits.',
    'Looks free. You pay in developer time and upkeep.',
    'A fee per user, for as long as you use it.',
    'A perpetual licence for the company, not per user. Free for one person to use.'] },
];

const EVIDENCE: { title: string; body: string; href: string; source: string }[] = [
  { title: 'Two formatting sites, 80,000 saved entries', body: 'Security researchers at watchTowr collected more than 80,000 entries people had saved on JSONFormatter and CodeBeautify. They found thousands of secrets, from organisations in government, banking, healthcare and more.', href: 'https://labs.watchtowr.com/stop-putting-your-passwords-into-random-websites-yes-seriously-you-are-the-problem/', source: 'watchTowr Labs, November 2025' },
  { title: 'Fake file converters that steal', body: 'The FBI’s Denver office warned that free online file converters are being imitated by criminals, to install malware and to take private information straight from the uploaded files.', href: 'https://www.cbsnews.com/colorado/news/fbi-online-file-converter-malware-steal-private-information/', source: 'CBS News Colorado, March 2025' },
];

export function ComparePage() {
  return (
    <Layout>
      <Breadcrumbs items={[['Devvy Studio', '/'], ['Why Devvy', undefined]]} />
      <h1 className="mt-6 max-w-4xl text-3xl font-semibold tracking-tight text-fg sm:text-4xl">The real alternative is not another app. It is what your people do today.</h1>
      <p className="mt-5 max-w-3xl text-base leading-7 text-fg-muted">
        They search for a website, ask a developer for a script, or buy one more subscription. Devvy is the fourth way: {TOOLS_COUNT} ready-made tools and your own micro apps, built to one standard, managed in one place and ready for AI.
      </p>

      <H2 id="table">Four ways a company gets its tools</H2>
      <div role="table" aria-label="Online tools, in-house scripts, per-user software and Devvy compared" className="mt-5 overflow-hidden rounded-xl border border-line text-sm leading-6">
        <div role="row" className="hidden border-b border-line bg-panel font-semibold text-fg lg:grid lg:grid-cols-[150px_repeat(3,minmax(0,1fr))_minmax(0,1.3fr)]">
          <span role="columnheader" className="px-4 py-3">What matters</span>
          {COLUMNS.map((c) => <span role="columnheader" key={c} className={`px-4 py-3 ${c === 'Devvy' ? 'text-accent' : ''}`}>{c}</span>)}
        </div>
        {ROWS.map((r) => (
          <div role="row" key={r.topic} className="border-b border-line last:border-0 lg:grid lg:grid-cols-[150px_repeat(3,minmax(0,1fr))_minmax(0,1.3fr)]">
            <span role="rowheader" className="block bg-panel px-4 py-3 font-semibold text-fg lg:bg-transparent">{r.topic}</span>
            {r.cells.map((text, i) => (
              <div role="cell" key={COLUMNS[i]} className={`px-4 py-3 text-[13px] leading-5 ${COLUMNS[i] === 'Devvy' ? 'bg-accent/5 text-fg' : 'text-fg-muted'}`}>
                <span className="mb-0.5 block text-xs font-semibold text-fg lg:hidden" aria-hidden>{COLUMNS[i]}</span>
                {text}
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs leading-5 text-fg-subtle">
        The first three columns describe what is typical; individual products differ. In Devvy’s web app, a few heavy tools send the file to our server, which does not keep it. The desktop app does that work on your computer.
      </p>

      <H2 id="evidence">Why “just a quick online tool” is a risk</H2>
      <ul className="mt-5 grid gap-3 md:grid-cols-2">
        {EVIDENCE.map((e) => (
          <li key={e.href} className="flex flex-col rounded-xl border border-line bg-panel p-5">
            <h3 className="text-sm font-semibold text-fg">{e.title}</h3>
            <p className="mt-1.5 flex-1 text-[13px] leading-5 text-fg-muted">{e.body}</p>
            <a href={e.href} rel="nofollow noopener" className="mt-3 inline-flex items-center gap-1 text-xs text-accent hover:underline">{e.source}<ExternalLink size={11} aria-hidden /></a>
          </li>
        ))}
      </ul>

      <H2 id="start">Start with the tools you want to replace</H2>
      <p className="mt-4 max-w-3xl text-sm leading-6 text-fg-muted">
        List the websites and scripts one team uses in a week. Many are already built in; the rest can become micro apps. Enterprise is in early access: we set it up with each company, and the <a href="/enterprise/" className="text-accent hover:underline">Enterprise page</a> marks what is still being built. There is no macOS download yet.
      </p>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <a href="/enterprise/#talk" data-track="talk-compare" className="btn-primary px-5 py-3 text-base">Talk to us<ArrowRight size={16} aria-hidden /></a>
        <a href="/download/" className="btn-ghost px-5 py-3 text-base"><Download size={16} aria-hidden />Try the desktop app</a>
      </div>
    </Layout>
  );
}
