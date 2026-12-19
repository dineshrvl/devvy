/** The extension's package.json for a company edition (scripts/edition-vsix.mjs). */
/**
 * What the commercial line's extension has and the published, open-source one does not
 * (studio/src/platform/publicServers.ts): the opt-in usage counter's setting and command, the mailing
 * list, and the web app's connections to this computer. A company edition is a commercial build, so
 * its manifest gets them back; the public package.json stays free of them.
 */
export const COMMERCIAL_COMMANDS = [
  { command: 'devvy.connectedWebsites', title: 'Connected Websites…', category: 'Devvy' },
  { command: 'devvy.showUsageCounts', title: 'Show What Usage Counts Send', category: 'Devvy' },
  { command: 'devvy.subscribeUpdates', title: 'Get New-Tool Updates by Email…', category: 'Devvy' },
];
export const COMMERCIAL_SETTINGS = {
  'devvy.usageCounts': {
    type: 'boolean',
    default: false,
    markdownDescription: 'Share anonymous daily usage counts: once a day, which built-in tools you used and how many times, with the date, the app, its version and your OS family. Never file names, contents, paths, inputs, outputs or any ID. Off by default, and never sent while VS Code telemetry is off. Run **Devvy: Show What Usage Counts Send** to see the exact message.',
  },
};

function withCommercial(contributes) {
  const c = JSON.parse(JSON.stringify(contributes));
  const have = new Set((c.commands ?? []).map((x) => x.command));
  c.commands = [...(c.commands ?? []), ...COMMERCIAL_COMMANDS.filter((x) => !have.has(x.command))];
  const conf = Array.isArray(c.configuration) ? c.configuration[0] : c.configuration;
  if (conf) conf.properties = { ...conf.properties, ...COMMERCIAL_SETTINGS };
  return c;
}

/** The public package.json as the edition's: names, publisher, wording, and no public marketing. */
export function editionManifest(pkg, cfg) {
  const name = cfg.extension?.displayName ?? cfg.name;
  const short = cfg.shortName ?? cfg.name;
  // Visible wording only: command ids, settings keys and context values are lower-case "devvy" and stay.
  const words = (s) => s.replace(/Devvy Studio/g, name).replace(/\bDevvy\b/g, short);
  const contributes = JSON.parse(words(JSON.stringify(withCommercial(pkg.contributes))));
  // Enterprise: Talk to Us is public marketing; Share makes links to the public website and app. Neither is in an edition.
  const dropped = new Set(['devvy.enterprise', 'devvy.share']);
  contributes.commands = contributes.commands.filter((c) => !dropped.has(c.command));
  for (const [where, list] of Object.entries(contributes.menus ?? {})) {
    if (Array.isArray(list)) contributes.menus[where] = list.filter((m) => !dropped.has(m.command));
  }
  const out = {
    ...pkg,
    name: cfg.extension?.name ?? cfg.id,
    displayName: name,
    publisher: cfg.extension?.publisher ?? (cfg.org ?? cfg.id).toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
    description: cfg.extension?.description ?? `${name}: the team's tools inside the editor.`,
    keywords: [],
    // The commercial line's home and support address, as before the public manifest moved to GitHub.
    homepage: 'https://thedevvy.com',
    bugs: { ...pkg.bugs, email: 'admin@thedevvy.com' },
    contributes,
  };
  delete out.repository;
  delete out.scripts;
  delete out.devDependencies;
  return out;
}
