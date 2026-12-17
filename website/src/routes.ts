/**
 * The hydrated pages of the site. Each is prerendered to dist/<path>/index.html (scripts/prerender.mjs)
 * and picked on the client from location.pathname (src/main.tsx). /tools/ is a static page (src/pages).
 */
export type RouteId = 'home' | 'ai' | 'features' | 'contribute' | 'download' | 'enterprise' | 'faq' | 'contact' | 'request';

export interface Route { id: RouteId; path: string; title: string; description: string; name: string }

export const ROUTES: Route[] = [
  { id: 'home', path: '/', name: 'Home', title: '', description: '' }, // home head: homeHead() in entry-server.tsx
  { id: 'ai', path: '/ai/', name: 'AI in your editor',
    title: 'AI in your editor: let Copilot, Cursor and Claude use Devvy’s tools | Devvy Studio',
    description: 'The AI in your editor can use Devvy’s 300 developer tools over MCP: convert and format data, Office to PDF, images, mock APIs. Local, keyed, free.' },
  { id: 'features', path: '/features/', name: 'Features',
    title: 'Features: API client, workflows, your own tools, PDF and spreadsheets | Devvy Studio',
    description: 'A full API client for REST, GraphQL, gRPC, WebSocket and SSE; no-code workflows; your own tools in any stack; a real spreadsheet, PDF Studio and Office conversion. All private.' },
  { id: 'contribute', path: '/contribute/', name: 'Contribute',
    title: 'Contribute to Devvy Studio: code, tool requests, translations and sponsoring',
    description: 'Devvy Studio is free and open source. Request a tool, report a bug, send code, build and share tools, improve the docs, or sponsor the project. Enterprise on request.' },
  { id: 'download', path: '/download/', name: 'Download',
    title: 'Download Devvy Studio: the API client and toolkit for Windows and Linux',
    description: 'Free desktop app for Windows and Linux (macOS coming soon): an API client plus every tool around it, offline, no account. Open-source VS Code extensions: Devvy Studio and Dmeter.' },
  { id: 'enterprise', path: '/enterprise/', name: 'Enterprise',
    title: 'Enterprise: your company’s tool platform | Devvy Studio',
    description: 'Custom tools shipped privately, an org tool library with review and governance, MCP for AI assistants, SSO and self-hosting. One yearly quote by company size.' },
  { id: 'faq', path: '/faq/', name: 'FAQ',
    title: 'FAQ: always free, privacy, offline and VS Code | Devvy Studio',
    description: 'Answers about Devvy Studio: is it really free, whether files are uploaded, offline use, the VS Code extension, Enterprise and open source.' },
  { id: 'contact', path: '/contact/', name: 'Contact',
    title: 'Contact Devvy Studio: Enterprise quotes, custom tools and support',
    description: 'Talk to us about Enterprise, custom tools for your company, an existing licence, or help with the app. A person reads every message.' },
  { id: 'request', path: '/request/', name: 'Request a tool',
    title: 'Request a tool | Devvy Studio',
    description: "Need a tool we don't have? Ask, and we build it free. Every request goes into one queue and the public roadmap." },
];

/** The route for a pathname: '/faq', '/faq/' and '/faq/index.html' all match. Unknown paths give home (dev only; production serves 404.html). */
export function routeFor(pathname: string): Route {
  const p = pathname.replace(/index\.html$/, '').replace(/\/*$/, '/');
  return ROUTES.find((r) => r.path === p) ?? ROUTES[0];
}

export const routePath = (id: RouteId) => ROUTES.find((r) => r.id === id)!.path;

/**
 * Pages that moved into another page. Each gets a tiny prerendered page (scripts/prerender.mjs) that sends
 * the visitor on (meta refresh, and a script that keeps the link's own #hash), with a canonical to the target.
 */
export const REDIRECTS: { from: string; to: string }[] = [
  { from: '/pricing/', to: '/contribute/' },
  { from: '/sponsor/', to: '/contribute/#sponsor' },
];

/**
 * Old one-page links (/#pricing, /?tool=x#request, /#tool=slug) moved to their own pages. Inline in the
 * home page's <head>, so it runs before the page paints or hydrates. Keeps the query string.
 */
export const HASH_REDIRECT_SCRIPT = `<script>(function(){
var h=location.hash.slice(1);if(!h)return;var q=location.search,i=h.indexOf('?');
if(i>=0){q=q?q+'&'+h.slice(i+1):'?'+h.slice(i+1);h=h.slice(0,i)}
var t=/^tool=([\\w-]+)$/.exec(h);if(t){location.replace('/tools/'+t[1]+'/');return}
var f=['features','workflows','sheetvue','cloud','pdf','api','vscode','office','workspace','privacy','documents'];
var m={pricing:'/contribute/',compare:'/contribute/',contribute:'/contribute/',download:'/download/',contact:'/contact/',enterprise:'/enterprise/',sponsor:'/contribute/#sponsor',coffee:'/contribute/#sponsor',supporters:'/contribute/#supporters',faq:'/faq/',tools:'/tools/',request:'/request/'};
var to=m[h]||(f.indexOf(h)>=0?'/features/'+(h==='features'?'':'#'+h):null);if(!to)return;
var j=to.indexOf('#');location.replace(j<0?to+q:to.slice(0,j)+q+to.slice(j));
})();</script>`;
