/**
 * Where a tool's input goes, in words people see: the help panel, the file drop area and the status bar.
 *
 * Worked out from the tool's own data (Tool.needsBackend, Mode.runsOn, usesBackendWhenAvailable,
 * desktopOnly) and from where the app runs, never written by hand per screen, so the text cannot
 * promise more privacy than the code keeps:
 *  - the desktop app, VS Code, a self-run web build, or the web app paired with Devvy on this
 *    computer: "the backend" is the Devvy engine on the user's own machine;
 *  - the hosted web app without a pairing: "the backend" is Devvy's server, which processes a file
 *    and does not keep it (backend/public_guard.py: no store, no secrets, no proxy).
 */
import type { Mode, Tool } from './types';
import { desktopOnly, needsBackend } from './reach';

export type Locality =
  /** Nothing leaves the device. */
  | 'device'
  /** On the device; sent to the Devvy engine on the user's computer when it is running. */
  | 'device-or-engine'
  /** Always on the Devvy engine on the user's computer. */
  | 'engine'
  /** On the device; some inputs go to Devvy's server (hosted web app). */
  | 'device-or-server'
  /** Always on Devvy's server (hosted web app). */
  | 'server'
  /** Needs the user's own computer: the desktop app, VS Code or a paired web app. Never a shared server. */
  | 'desktop-only';

export interface Place {
  /** The hosted web app (VITE_HOSTED=1). */
  hosted: boolean;
  /** The hosted web app connected to Devvy on this computer (platform/localEngine.ts). */
  paired: boolean;
}

/**
 * True when a device mode (or, with no mode, a custom screen) also sends its input to the backend when it can. A
 * mode's own flag decides for that mode: the screen's flag only says that some of its modes do.
 */
export function optionalBackend(tool: Tool, mode?: Mode): boolean {
  return !!(mode ? mode.usesBackendWhenAvailable : tool.usesBackendWhenAvailable);
}

/** True when this mode (or a custom screen) may send its input to the backend. */
export function mayUseBackend(tool: Tool, mode?: Mode): boolean {
  return needsBackend(tool, mode) || optionalBackend(tool, mode);
}

export function localityOf(tool: Tool, mode: Mode | undefined, place: Place): Locality {
  const server = place.hosted && !place.paired;
  if (needsBackend(tool, mode)) {
    if (desktopOnly(tool)) return server ? 'desktop-only' : 'engine';
    return server ? 'server' : 'engine';
  }
  if (optionalBackend(tool, mode)) return server ? 'device-or-server' : 'device-or-engine';
  return 'device';
}

export interface LocalityText {
  /** Short badge text. */
  badge: string;
  /** One line for the status bar. */
  status: string;
  /** One line under a file drop area. */
  files: string;
  /** A full sentence for the help panel. */
  sentence: string;
  /** Icon name: Lock when nothing leaves this device or the user's own computer. */
  icon: 'Lock' | 'Server' | 'Monitor';
  /** True when input can leave this device for a machine that is not the user's own. */
  leavesComputer: boolean;
}

const SERVER_NOTE = 'It is processed there and not kept.';

export const LOCALITY_TEXT: Record<Locality, LocalityText> = {
  device: {
    badge: 'Runs on this device',
    status: 'Runs on this device, nothing uploaded',
    files: 'Files stay on this device',
    sentence: 'Everything happens on this device. Nothing is uploaded.',
    icon: 'Lock', leavesComputer: false,
  },
  'device-or-engine': {
    badge: 'Device, or engine when running',
    status: 'Runs on this device, or on your Devvy engine when it is running',
    files: 'Files stay on this device, or go to your Devvy engine when it is running',
    sentence: 'This tool works on this device. When your Devvy engine is running it may send the input there for a better result. Nothing goes anywhere else.',
    icon: 'Lock', leavesComputer: false,
  },
  engine: {
    badge: 'Runs on your Devvy engine',
    status: 'Runs on your computer, through your Devvy engine',
    files: 'Files go to your Devvy engine, nowhere else',
    sentence: 'This tool sends its input to your Devvy engine to do the work. Nothing goes anywhere else.',
    icon: 'Server', leavesComputer: false,
  },
  'device-or-server': {
    badge: 'Device, or Devvy\'s server',
    status: 'Runs in your browser; some inputs go to Devvy\'s server, not kept',
    files: 'Some files are sent to Devvy\'s server, processed and not kept',
    sentence: `This tool works in your browser, but for some inputs it sends the file to Devvy's server for a better result. ${SERVER_NOTE} To keep everything on your machine, use the desktop app or VS Code, or connect Devvy on this computer.`,
    icon: 'Server', leavesComputer: true,
  },
  server: {
    badge: 'Runs on Devvy\'s server',
    status: 'Runs on Devvy\'s server: files are processed, not kept',
    files: 'Files are sent to Devvy\'s server, processed and not kept',
    sentence: `This tool sends your file to Devvy's server to do the work. ${SERVER_NOTE} In the desktop app or VS Code, or with Devvy on this computer connected, it runs on your own computer instead.`,
    icon: 'Server', leavesComputer: true,
  },
  'desktop-only': {
    badge: 'Desktop app and VS Code',
    status: 'Desktop app and VS Code only: free there',
    files: 'Runs only in the desktop app or with Devvy on your computer',
    sentence: 'This tool works with your own computer and accounts, so it runs only in the desktop app, in VS Code, or on this website once it is connected to Devvy on your computer. It never runs on a shared server.',
    icon: 'Monitor', leavesComputer: false,
  },
};

export const localityText = (tool: Tool, mode: Mode | undefined, place: Place): LocalityText & { locality: Locality } => {
  const locality = localityOf(tool, mode, place);
  return { locality, ...LOCALITY_TEXT[locality] };
};

/** Shown when the hosted server refuses an area it never serves (a 404 from backend/public_guard.py). */
export const HOSTED_REFUSAL = 'This runs only in the desktop app or with Devvy on your computer: Devvy\'s web server does not do it.';
