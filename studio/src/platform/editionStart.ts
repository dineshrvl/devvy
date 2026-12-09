/** Start a company edition in the app (app-main.tsx): catalogue, icon set, look, and its light/dark default on first run. */
import { useStore } from '~/state/store';
import { applyEdition, edition } from './edition';
import { installEditionTools } from './editionTools';
import { setIconSet } from './iconSet';
import editionIcons from 'virtual:edition-icons';

export function startEdition() {
  const p = edition();
  if (!p) return;
  installEditionTools(p);
  if (editionIcons) setIconSet(editionIcons);
  applyEdition();
  const key = `devvy.edition.${p.config.id}.started`;
  try {
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, '1');
      if (p.config.theme.defaultMode) useStore.getState().pickTheme(p.config.theme.defaultMode);
    }
  } catch { /* storage blocked */ }
}
