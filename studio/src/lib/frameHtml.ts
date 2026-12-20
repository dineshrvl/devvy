/**
 * Puts an HTML document the app made (a playground page, a converted PDF, a LaTeX preview, a user
 * tool's runner) in a sandboxed `srcdoc` frame with its scripts running, also inside an editor
 * extension's webview. See also components/SandboxFrame.tsx.
 *
 * A srcdoc frame (like a blob: or data: one) inherits the content security policy of the page that
 * made it. The webview's policy (extension/src/html.ts) runs only scripts that carry the page's
 * nonce, so there the document's inline scripts would be blocked. Before it goes in the frame, each
 * of its scripts is given the page's nonce, and its inline event handlers (onclick="…", which no
 * nonce can allow) are turned into listeners by a small script that also handles ones added later.
 * The webview's policy is unchanged, and the frame keeps its `sandbox` (never `allow-same-origin`):
 * the document still has an origin of its own and cannot reach the app, the webview's API, its
 * storage or files. Knowing the nonce lets it run scripts only in its own frame. Scripts, styles
 * and fonts from hosts the webview does not allow stay blocked there: the injected reporter tells
 * the app which host was blocked, so it can offer to allow it (lib/previewHosts.ts, devvy.previewHosts).
 * A document that brings its own content policy is left to it, with no reporter.
 */

/** The nonce the page's own scripts carry (the extension's webview), or '' where there is none. */
export function pageNonce(): string {
  if (typeof document === 'undefined' || !(window as { __DEVVY_HOST__?: unknown }).__DEVVY_HOST__) return '';
  const s = document.querySelector<HTMLScriptElement>('script[nonce]');
  return s?.nonce || s?.getAttribute('nonce') || '';
}

/** Turns inline event handlers (moved to data-devvy-on… attributes, or added later) into listeners. */
const HANDLER_SHIM = `(function(){
function bind(el){if(!el||el.nodeType!==1||!el.attributes)return;for(var i=el.attributes.length-1;i>=0;i--){var a=el.attributes[i],n=a.name,ev=n.indexOf('data-devvy-on')===0?n.slice(13):/^on[a-z]+$/.test(n)?n.slice(2):'';if(!ev)continue;el.removeAttribute(n);try{(function(f){el.addEventListener(ev,function(e){if(f.call(this,e)===false)e.preventDefault();});})(new Function('event',a.value));}catch(err){console.error(err);}}}
function all(root){bind(root);if(root.querySelectorAll){var l=root.querySelectorAll('*');for(var j=0;j<l.length;j++)bind(l[j]);}}
new MutationObserver(function(ms){ms.forEach(function(m){if(m.type==='attributes')bind(m.target);else for(var k=0;k<m.addedNodes.length;k++)all(m.addedNodes[k]);});}).observe(document,{childList:true,subtree:true,attributes:true});
document.addEventListener('DOMContentLoaded',function(){all(document.documentElement);});
})();`;

/**
 * Posts the URL of each resource the webview's content policy blocks in this frame to the app
 * (components/SandboxFrame.tsx), which offers to allow that host. Only external http(s) URLs are
 * reported: inline scripts and eval are the page's own, not a host the setting can allow.
 */
const CSP_SHIM = `(function(){
function send(u,d){try{if(window.parent&&window.parent!==window)window.parent.postMessage({__devvyCspBlocked:true,uri:u,directive:d},'*');}catch(e){}}
document.addEventListener('securitypolicyviolation',function(e){var u=e.blockedURI||'';if(u.indexOf('http://')===0||u.indexOf('https://')===0)send(u,e.effectiveDirective||e.violatedDirective||'');});
})();`;

/** The document ready for a frame under the webview's policy: its scripts carry `nonce`, its handlers become listeners. */
export function withNonce(html: string, nonce: string): string {
  // Handlers are renamed in the text first: parsing an onclick="…" here, even into an inert document, makes the
  // browser report a policy violation in the app's own console.
  const doc = new DOMParser().parseFromString(renameHandlers(html), 'text/html');
  for (const s of Array.from(doc.querySelectorAll('script'))) s.setAttribute('nonce', nonce);
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    for (const a of Array.from(el.attributes)) {
      if (!/^on[a-z]+$/i.test(a.name)) continue;
      el.removeAttribute(a.name);
      el.setAttribute(`data-devvy-on${a.name.slice(2).toLowerCase()}`, a.value);
    }
  }
  const shim = doc.createElement('script');
  shim.setAttribute('nonce', nonce);
  shim.textContent = HANDLER_SHIM;
  doc.head.insertBefore(shim, doc.head.firstChild);
  // A document with its own content policy (sanitised email HTML, a packaged web app, a user's
  // own CSP meta) keeps it: its blocks are not the webview's to relax, so no host is reported.
  const ownPolicy = Array.from(doc.querySelectorAll('meta[http-equiv]')).some((m) => (m.getAttribute('http-equiv') || '').toLowerCase() === 'content-security-policy');
  if (!ownPolicy) {
    const reporter = doc.createElement('script');
    reporter.setAttribute('nonce', nonce);
    reporter.textContent = CSP_SHIM;
    // First in <head>: before any stylesheet or script of the document can be blocked.
    doc.head.insertBefore(reporter, doc.head.firstChild);
  }
  const doctype = doc.doctype ? `<!DOCTYPE ${doc.doctype.name}>` : '';
  return doctype + doc.documentElement.outerHTML;
}

const TAG = /<[a-zA-Z][^\s/>]*(?:"[^"]*"|'[^']*'|[^'">])*>/g;
/** on…= attributes in start tags become data-devvy-on…=; quoted values are left alone. */
export function renameHandlers(html: string): string {
  return html.replace(TAG, (tag) => tag.replace(/("[^"]*"|'[^']*')|(\s)on([a-zA-Z]+)(?=\s*=)/g, (m, quoted, sp, name) => (quoted ? m : `${sp}data-devvy-on${name.toLowerCase()}`)));
}

/** `html` as a frame's srcdoc should be here: unchanged, or with the nonce where the page has one. */
export function frameDocument(html: string): string {
  const nonce = pageNonce();
  return nonce && html ? withNonce(html, nonce) : html;
}

/** Show `html` in a sandboxed frame. */
export function setFrameHtml(frame: HTMLIFrameElement, html: string): void {
  frame.srcdoc = frameDocument(html);
}
