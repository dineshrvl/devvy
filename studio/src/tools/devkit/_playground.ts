import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';

export interface PlayCode {
  html: string; css: string; js: string;
  /** Language of the script editor. TypeScript is compiled to JavaScript before the preview runs. */
  lang?: 'js' | 'ts';
  /** External script URLs, loaded in order before the script editor's code. */
  scripts?: string[];
  /** External stylesheet URLs, loaded before the CSS editor's rules. */
  styles?: string[];
  /** Run the script as an ES module (allows import from URLs and top-level await). */
  module?: boolean;
}
export const SAMPLE_CODE: PlayCode = {
  html: `<main>
  <h1>Hello, playground</h1>
  <p>Edit the HTML, CSS and JavaScript. The preview updates as you type.</p>
  <button id="btn">Clicked 0 times</button>
</main>`,
  css: `body {
  font-family: system-ui, sans-serif;
  display: grid;
  place-items: center;
  min-height: 100vh;
  margin: 0;
  background: #f8fafc;
  color: #0f172a;
}
main { text-align: center; }
button {
  font: inherit;
  padding: 0.6rem 1.1rem;
  border: 0;
  border-radius: 0.5rem;
  background: #2563eb;
  color: white;
  cursor: pointer;
}
button:hover { background: #1d4ed8; }`,
  js: `const btn = document.getElementById('btn');
let count = 0;

btn.addEventListener('click', () => {
  count += 1;
  btn.textContent = \`Clicked \${count} times\`;
  console.log('count is now', count);
});

console.log('Ready', { time: new Date().toLocaleTimeString() });`,
};

/**
 * Source of the value serialiser that runs inside the preview frame (plain ES5 so it works in any page).
 * It turns any console argument into a small JSON tree the app can show as an expandable inspector.
 */
export const SERIALIZE_SRC = `function ser(v,d,seen){
  var MAXD=4,MAXE=100;
  try{
    if(v===null)return{t:'null'};
    if(v===undefined)return{t:'undef'};
    var ty=typeof v;
    if(ty==='string')return{t:'str',v:v.length>10000?v.slice(0,10000)+'...':v};
    if(ty==='number')return{t:'num',v:Object.is(v,-0)?'-0':String(v)};
    if(ty==='boolean')return{t:'bool',v:v};
    if(ty==='bigint')return{t:'big',v:String(v)};
    if(ty==='symbol')return{t:'sym',v:String(v)};
    if(ty==='function')return{t:'fn',v:v.name||''};
    if(v instanceof Error)return{t:'err',v:(v.stack&&String(v.stack).indexOf(v.message)>=0?String(v.stack):(v.name+': '+v.message))};
    if(v instanceof Date)return{t:'date',v:isNaN(v.getTime())?'Invalid Date':v.toISOString()};
    if(v instanceof RegExp)return{t:'re',v:String(v)};
    if(typeof Node!=='undefined'&&v instanceof Node){var h=v.outerHTML||v.textContent||String(v);return{t:'dom',v:h.length>400?h.slice(0,400)+'...':h};}
    if(seen.indexOf(v)>=0)return{t:'circ'};
    var isArr=Array.isArray(v)||(typeof ArrayBuffer!=='undefined'&&ArrayBuffer.isView(v)&&!(v instanceof DataView));
    var cls=isArr&&Array.isArray(v)?'Array':((v.constructor&&v.constructor.name)||Object.prototype.toString.call(v).slice(8,-1)||'Object');
    var e=[],n=0,i;
    if(d>=MAXD){
      if(isArr)n=v.length;else if(typeof Map!=='undefined'&&(v instanceof Map||v instanceof Set))n=v.size;else n=Object.keys(v).length;
      return{t:isArr?'arr':'obj',c:cls,n:n,e:[],x:1};
    }
    seen.push(v);
    if(isArr){n=v.length;for(i=0;i<n&&i<MAXE;i++)e.push([String(i),ser(v[i],d+1,seen)]);}
    else if(typeof Map!=='undefined'&&v instanceof Map){n=v.size;i=0;v.forEach(function(val,key){if(i++<MAXE)e.push([typeof key==='string'?key:tx(ser(key,MAXD,seen)),ser(val,d+1,seen)]);});}
    else if(typeof Set!=='undefined'&&v instanceof Set){n=v.size;i=0;v.forEach(function(val){if(i<MAXE)e.push([String(i),ser(val,d+1,seen)]);i++;});}
    else{var keys=Object.keys(v);n=keys.length;for(i=0;i<n&&i<MAXE;i++){var val;try{val=v[keys[i]];}catch(err){val='[getter threw]';}e.push([keys[i],ser(val,d+1,seen)]);}}
    seen.pop();
    return{t:isArr?'arr':'obj',c:cls,n:n,e:e};
  }catch(err){return{t:'str',v:String(v)};}
}
function tx(n,top){
  switch(n.t){
    case'str':return top?n.v:JSON.stringify(n.v);
    case'num':return n.v;case'bool':return String(n.v);case'null':return'null';case'undef':return'undefined';
    case'big':return n.v+'n';case'sym':return n.v;case'fn':return'ƒ '+(n.v||'anonymous')+'()';
    case'err':case'dom':case're':return n.v;case'date':return n.v;case'circ':return'[Circular]';
  }
  var parts=[],i;
  for(i=0;i<n.e.length&&i<8;i++)parts.push(n.t==='arr'?tx(n.e[i][1]):n.e[i][0]+': '+tx(n.e[i][1]));
  if(n.n>parts.length)parts.push(n.x&&!parts.length?'…':'… +'+(n.n-parts.length));
  var body=n.t==='arr'?'['+parts.join(', ')+']':'{'+parts.join(', ')+'}';
  if(n.t==='arr')return(n.c!=='Array'?n.c+' ':'')+'('+n.n+') '+body;
  return(n.c&&n.c!=='Object'?n.c+(n.c==='Map'||n.c==='Set'?'('+n.n+')':'')+' ':'')+body;
}`;

/** A console argument as sent from the preview frame. */
export type ConsoleNode =
  | { t: 'str'; v: string } | { t: 'num'; v: string } | { t: 'bool'; v: boolean } | { t: 'null' } | { t: 'undef' }
  | { t: 'big'; v: string } | { t: 'sym'; v: string } | { t: 'fn'; v: string } | { t: 'err'; v: string } | { t: 'dom'; v: string }
  | { t: 'date'; v: string } | { t: 're'; v: string } | { t: 'circ' }
  | { t: 'obj' | 'arr'; c: string; n: number; e: [string, ConsoleNode][]; x?: 1 };

const serFns = new Function(`${SERIALIZE_SRC}\nreturn {ser:ser,tx:tx};`)() as { ser(v: unknown, d: number, seen: unknown[]): ConsoleNode; tx(n: ConsoleNode, top?: boolean): string };
/** Serialise a value the way the preview frame does. */
export const serializeValue = (v: unknown): ConsoleNode => serFns.ser(v, 0, []);
/** One-line text for a serialised value, as a browser console would print it. */
export const nodeText = (n: ConsoleNode, top = false): string => serFns.tx(n, top);
export const isExpandable = (n: ConsoleNode): n is Extract<ConsoleNode, { t: 'obj' | 'arr' }> => (n.t === 'obj' || n.t === 'arr') && n.e.length > 0;

/** Runs inside the preview frame: forwards console calls, errors and console-input results to the parent window. */
const captureScript = (token: string) => `(function(){
  var T=${JSON.stringify(token)};
  ${SERIALIZE_SRC}
  function send(level,args,extra){try{var nodes=Array.prototype.map.call(args,function(a){return ser(a,0,[]);});var m={__devvyPlay:T,level:level,args:nodes,text:nodes.map(function(n){return tx(n,true);}).join(' ')};if(extra)for(var k in extra)m[k]=extra[k];parent.postMessage(m,'*');}catch(e){try{parent.postMessage({__devvyPlay:T,level:level,text:Array.prototype.map.call(args,String).join(' ')},'*');}catch(e2){}}}
  ['log','info','warn','error','debug'].forEach(function(l){var o=console[l];console[l]=function(){send(l,arguments);try{o.apply(console,arguments);}catch(e){}};});
  console.clear=function(){try{parent.postMessage({__devvyPlay:T,level:'clear',text:''},'*');}catch(e){}};
  console.dir=function(v){send('log',[v]);};
  console.trace=function(){var a=Array.prototype.slice.call(arguments);a.push('\\n'+String(new Error().stack||'').split('\\n').slice(2).join('\\n'));send('log',a);};
  console.table=function(d){
    try{
      if(d&&typeof d==='object'){
        var rows=[],cols=[],keys=Object.keys(d).slice(0,200);
        keys.forEach(function(k){var r=d[k],o={};if(r&&typeof r==='object'){Object.keys(r).forEach(function(c){if(cols.indexOf(c)<0)cols.push(c);o[c]=tx(ser(r[c],3,[]),true);});}else{if(cols.indexOf('Value')<0)cols.push('Value');o.Value=tx(ser(r,3,[]),true);}rows.push([k,o]);});
        cols=cols.slice(0,30);
        send('log',[d],{table:{columns:cols,rows:rows.map(function(r){return[r[0]].concat(cols.map(function(c){return r[1][c]===undefined?'':r[1][c];}));})}});
        return;
      }
    }catch(e){}
    send('log',[d]);
  };
  console.assert=function(c){if(!c)send('error',['Assertion failed:'].concat(Array.prototype.slice.call(arguments,1)));};
  var counts={},timers={},now=function(){return (typeof performance!=='undefined'?performance.now():Date.now());};
  console.count=function(l){l=l===undefined?'default':String(l);counts[l]=(counts[l]||0)+1;send('log',[l+': '+counts[l]]);};
  console.countReset=function(l){delete counts[l===undefined?'default':String(l)];};
  console.time=function(l){timers[l===undefined?'default':String(l)]=now();};
  console.timeLog=console.timeEnd=function(l){l=l===undefined?'default':String(l);if(timers[l]===undefined){send('warn',["Timer '"+l+"' does not exist"]);return;}send('log',[l+': '+(now()-timers[l]).toFixed(2)+' ms']);};
  console.group=console.groupCollapsed=function(){if(arguments.length)send('log',arguments);};
  console.groupEnd=function(){};
  window.addEventListener('error',function(e){if(e.target&&e.target!==window&&e.target.tagName){send('error',['Failed to load '+e.target.tagName.toLowerCase()+': '+(e.target.src||e.target.href||'')]);return;}send('error',[(e.message||'Error')+(e.lineno?' (line '+e.lineno+(e.colno?', column '+e.colno:'')+')':'')]);},true);
  window.addEventListener('unhandledrejection',function(e){send('error',['Unhandled promise rejection:',e.reason]);});
  window.addEventListener('message',function(e){var d=e.data;if(!d||d.__devvyEval!==T||e.source!==parent)return;try{var r=(0,eval)(String(d.code));if(r&&typeof r.then==='function'){r.then(function(x){send('result',[x]);},function(x){send('error',['Uncaught (in promise)',x]);});}else send('result',[r]);}catch(err){send('error',[err]);}});
})();`;

const safeScript = (js: string) => js.replace(/<\/(script)/gi, '<\\/$1');
const safeStyle = (css: string) => css.replace(/<\/(style)/gi, '<\\/$1');
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Clean a list of resource URLs: one per line, http(s), protocol-relative or data URLs only, no duplicates. */
export function cleanUrls(src: string | string[] | undefined): string[] {
  const list = Array.isArray(src) ? src : String(src ?? '').split(/[\n,]+/);
  const out: string[] = [];
  for (const raw of list) {
    let u = raw.trim();
    if (!u || u.startsWith('#')) continue;
    if (u.startsWith('//')) u = `https:${u}`;
    if (!/^(https?:\/\/|data:)/i.test(u)) continue;
    if (!out.includes(u)) out.push(u);
  }
  return out;
}

export interface BuildOptions {
  title?: string; captureToken?: string;
  /** JavaScript to run instead of `code.js` (the compiled output when the editor holds TypeScript). */
  compiledJs?: string;
}

/** One self-contained HTML document from the editors. With a token, console output is forwarded to the app. */
export function buildDocument(code: PlayCode, o: BuildOptions = {}): string {
  const title = (o.title ?? 'Playground').replace(/[<>&]/g, '');
  const js = o.compiledJs ?? code.js;
  const links = cleanUrls(code.styles).map((u) => `<link rel="stylesheet" href="${attr(u)}">\n`).join('');
  const scripts = cleanUrls(code.scripts).map((u) => `<script src="${attr(u)}"></script>\n`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${o.captureToken ? `<script>${captureScript(o.captureToken)}</script>\n` : ''}${links}<style>
${safeStyle(code.css)}
</style>
</head>
<body>
${code.html}
${scripts}${js.trim() ? `<script${code.module ? ' type="module"' : ''}>\n${safeScript(js)}\n</script>\n` : ''}</body>
</html>
`;
}

export interface LogLine { id: number; level: 'log' | 'info' | 'warn' | 'error' | 'debug' | 'result' | 'input'; text: string; count: number; args?: ConsoleNode[]; table?: { columns: string[]; rows: string[][] } }
/** Add a console line; an identical line directly after the previous one is counted instead of repeated. */
export function pushLog(list: LogLine[], level: LogLine['level'], textValue: string, max = 500, extra: Pick<LogLine, 'args' | 'table'> = {}): LogLine[] {
  const last = list[list.length - 1];
  if (last && last.level === level && last.text === textValue && level !== 'input' && level !== 'result') return [...list.slice(0, -1), { ...last, count: last.count + 1 }];
  const next = [...list, { id: (last?.id ?? 0) + 1, level, text: textValue, count: 1, ...(extra.args ? { args: extra.args } : {}), ...(extra.table ? { table: extra.table } : {}) }];
  return next.length > max ? next.slice(next.length - max) : next;
}

/** Keep only the fields a playground has, with safe types. Returns null when the value is not a playground. */
export function normalizeCode(j: any): PlayCode | null {
  if (!j || typeof j !== 'object' || typeof j.html !== 'string') return null;
  return {
    html: j.html, css: String(j.css ?? ''), js: String(j.js ?? ''), lang: j.lang === 'ts' ? 'ts' : 'js',
    scripts: cleanUrls(Array.isArray(j.scripts) ? j.scripts.map(String) : []), styles: cleanUrls(Array.isArray(j.styles) ? j.styles.map(String) : []),
    module: !!j.module,
  };
}

const b64url = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64url = (s: string) => { const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

/** Pack a playground into a compact URL-safe string (deflate + base64url). Nothing is uploaded; the string is the whole playground. */
export function encodeShare(code: PlayCode): string {
  const c = normalizeCode(code)!;
  const slim: Record<string, unknown> = { html: c.html, css: c.css, js: c.js };
  if (c.lang === 'ts') slim.lang = 'ts';
  if (c.scripts?.length) slim.scripts = c.scripts;
  if (c.styles?.length) slim.styles = c.styles;
  if (c.module) slim.module = true;
  return `v1.${b64url(deflateSync(strToU8(JSON.stringify(slim)), { level: 9 }))}`;
}

/** Read a share string, or a link that carries one after `#play=`. Throws a plain message when it is not valid. */
export function decodeShare(input: string): PlayCode {
  let s = input.trim();
  const m = /[#&?]play=([^&\s]+)/.exec(s);
  if (m) s = m[1];
  if (!s.startsWith('v1.')) throw new Error('This is not a playground share code.');
  let code: PlayCode | null = null;
  try { code = normalizeCode(JSON.parse(strFromU8(inflateSync(unb64url(s.slice(3)))))); } catch { code = null; }
  if (!code) throw new Error('The share code is damaged or incomplete.');
  return code;
}

/** Find the playground a downloaded file holds: files exported here embed their source, so they open again losslessly. */
export function readExported(html: string): PlayCode | null {
  const m = /<script type="application\/json" id="devvy-playground">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  try { return normalizeCode(JSON.parse(m[1].replace(/<\\\//g, '</'))); } catch { return null; }
}

/** The standalone file for download: the runnable page plus (optionally) its editable source so it can be imported again. */
export function exportDocument(code: PlayCode, o: BuildOptions & { embedSource?: boolean } = {}): string {
  const doc = buildDocument(code, { title: o.title, compiledJs: o.compiledJs });
  if (o.embedSource === false) return doc;
  const src = JSON.stringify(normalizeCode(code)).replace(/<\//g, '<\\/');
  return doc.replace('</body>', `<script type="application/json" id="devvy-playground">${src}</script>\n</body>`);
}

export type TsCompile = (source: string) => Promise<{ js: string; errors: string[] }>;
let tsSeq = 0;
/**
 * Compile TypeScript with the TypeScript compiler that ships inside the code editor (Monaco's language service worker).
 * Types are checked in the editor; here syntax errors are returned and the emitted JavaScript is what runs.
 */
export const compileTypeScript: TsCompile = async (source) => {
  const { monaco } = await import('~/workbench/monaco');
  const ts = (monaco as any).typescript ?? (monaco as any).languages.typescript;
  const uri = monaco.Uri.parse(`file:///devvy-playground/run-${++tsSeq}.ts`);
  const model = monaco.editor.createModel(source, 'typescript', uri);
  try {
    const worker = await (await ts.getTypeScriptWorker())(uri);
    const [emit, syntax] = await Promise.all([worker.getEmitOutput(uri.toString()), worker.getSyntacticDiagnostics(uri.toString())]);
    const errors = (syntax as any[]).map((d) => {
      const pos = typeof d.start === 'number' ? model.getPositionAt(d.start) : null;
      const msg = typeof d.messageText === 'string' ? d.messageText : String(d.messageText?.messageText ?? 'Syntax error');
      return `TS${d.code}: ${msg}${pos ? ` (line ${pos.lineNumber}, column ${pos.column})` : ''}`;
    });
    const file = (emit.outputFiles as { name: string; text: string }[]).find((f) => /\.js$/.test(f.name));
    if (!file) throw new Error('The TypeScript compiler produced no output.');
    return { js: file.text, errors };
  } finally { model.dispose(); }
};
