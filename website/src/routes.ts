/**
 * The hydrated pages of the site. Each is prerendered to dist/<path>/index.html (scripts/prerender.mjs)
 * and picked on the client from location.pathname (src/main.tsx). /tools/ is a static page (src/pages).
 */
import { SITE } from './config';

export type RouteId = 'home' | 'ai' | 'features' | 'download' | 'enterprise' | 'faq' | 'contact' | 'request';

export interface Route { id: RouteId; path: string; title: string; description: string; name: string }

export const ROUTES: Route[] = [
  { id: 'home', path: '/', name: 'Home', title: '', description: '' }, // home head: homeHead() in entry-server.tsx
  { id: 'ai', path: '/ai/', name: 'AI in your editor',
    title: 'AI in your editor: let Copilot, Cursor and Claude use Devvy’s tools | Devvy Studio',
    description: 'The AI in your editor can use Devvy’s 300 developer tools over MCP: convert and format data, Office to PDF, images, mock APIs. Local, keyed, free.' },
  { id: 'features', path: '/features/', name: 'Features',
    title: 'Features: your own tools, workflows, documents and APIs | Devvy Studio',
    description: 'Your own micro apps, workflows and schedules, a spreadsheet, PDF Studio, Office conversion and an API client, in one offline-first app.' },
  { id: 'download', path: '/download/', name: 'Download',
    title: 'Download Devvy Studio for Windows and Linux',
    description: 'Desktop app for Windows and Linux: ready-made tools, your own micro apps and workflows in one place, offline, no account. Also for VS Code.' },
  { id: 'enterprise', path: '/enterprise/', name: 'Enterprise',
    title: 'Enterprise: one governed home for your company’s tools | Devvy Studio',
    description: 'Your company’s tools and micro apps in one catalogue, on your own computers and server, ready for AI. A perpetual company licence, not per user.' },
  { id: 'faq', path: '/faq/', name: 'FAQ',
    title: 'FAQ: licensing, privacy, offline use and AI | Devvy Studio',
    description: 'Answers about Devvy Studio: how the company licence works, what is free, whether files are uploaded, offline use, AI and Enterprise.' },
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
  { from: '/pricing/', to: '/enterprise/#licence' },
  // The open-source edition has its own site: contributing and sponsoring are there.
  { from: '/contribute/', to: `${SITE.openSource}#contribute` },
  { from: '/sponsor/', to: `${SITE.openSource}#sponsor` },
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
var m={pricing:'/enterprise/#licence',compare:'/compare/',sectors:'/sectors/',marketplace:'/marketplace/',contribute:'/contribute/',download:'/download/',contact:'/contact/',enterprise:'/enterprise/',sponsor:'/sponsor/',coffee:'/sponsor/',supporters:'/sponsor/',faq:'/faq/',tools:'/tools/',request:'/request/'};
var to=m[h]||(f.indexOf(h)>=0?'/features/'+(h==='features'?'':'#'+h):null);if(!to)return;
var j=to.indexOf('#');location.replace(j<0?to+q:to.slice(0,j)+q+to.slice(j));
})();</script>`;
