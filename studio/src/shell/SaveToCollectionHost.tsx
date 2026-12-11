import { lazy, Suspense } from 'react';
import { useSaveDialog } from '~/collections/save';

/** "Save to collection…" (shell/SaveToCollection.tsx): its own chunk, loaded the first time it opens. */
const SaveToCollectionDialog = lazy(() => import('./SaveToCollection'));

export function SaveToCollectionHost() {
  const open = useSaveDialog((s) => !!s.tabId);
  return open ? <Suspense fallback={null}><SaveToCollectionDialog /></Suspense> : null;
}
