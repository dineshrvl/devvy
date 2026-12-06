/** Function-call entry points to the connection dialogs. */
import { CloudBrowserDialog, type BrowserOptions, type CloudPick } from './CloudBrowser';
import { ConflictDialog, SaveConflictDialog, type ConflictChoice } from './ConflictDialog';
import { ConnectionsDialog } from './Connections';
import { openDialog } from './mount';
import type { ConflictInfo } from './types';

/** Show the cloud file browser. Resolves to what was chosen, or null when cancelled. */
export const pickCloudFile = (options: BrowserOptions) => openDialog<CloudPick | null>((close) => <CloudBrowserDialog {...options} onClose={close} />);
/** Show the connections manager. Resolves when it is closed. */
export const openConnections = () => openDialog<void>((close) => <ConnectionsDialog onClose={() => close()} />);
export const askConflict = (name: string, conflict: ConflictInfo) => openDialog<ConflictChoice | null>((close) => <ConflictDialog name={name} conflict={conflict} onClose={close} />);
export const askSaveConflict = (name: string, modified: string | null) => openDialog<'overwrite' | 'copy' | null>((close) => <SaveConflictDialog name={name} modified={modified} onClose={close} />);
