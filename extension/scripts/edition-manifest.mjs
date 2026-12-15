/** The extension's package.json for a company edition (scripts/edition-vsix.mjs). */
/** The public package.json as the edition's: names, publisher, wording, and no public marketing. */
export function editionManifest(pkg, cfg) {
  const name = cfg.extension?.displayName ?? cfg.name;
  const short = cfg.shortName ?? cfg.name;
  // Visible wording only: command ids, settings keys and context values are lower-case "devvy" and stay.
  const words = (s) => s.replace(/Devvy Studio/g, name).replace(/\bDevvy\b/g, short);
  const contributes = JSON.parse(words(JSON.stringify(pkg.contributes)));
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
    contributes,
  };
  delete out.repository;
  delete out.scripts;
  delete out.devDependencies;
  return out;
}
