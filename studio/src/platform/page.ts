/**
 * Whether tools run with a web page (the app, the desktop app) or without one (the workflow runner
 * in Node: command-line and scheduled runs; the headless API). Tiny on purpose: tools import it,
 * so it must not pull the Node-only XML support (nodeDom.ts) into the app.
 */

/** What a step that needs a page says when it runs in Node. */
export const NEEDS_APP = 'This step needs the Devvy app: it runs when the workflow runs in the app, not in scheduled or command-line runs.';
export class NeedsAppError extends Error { constructor(what = '') { super(what ? `${what} ${NEEDS_APP}` : NEEDS_APP); this.name = 'NeedsAppError'; } }

/** True where there is no page (Node): the hosts that call installNodeDom. */
export const withoutPage = (): boolean => typeof window === 'undefined' || typeof document === 'undefined';
