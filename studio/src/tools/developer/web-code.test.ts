import { describe, expect, it } from 'vitest';
import { minifyCss, minifyHtml, minifyJs, parseTag } from './web-code';
import { prettierFormat, sizeRows } from './_prettier';
import tool from './web-code';

const run = (id: string, src: string, opt: Record<string, unknown> = {}) =>
  tool.modes!.find((m) => m.id === id)!.run({ input: { src }, opt, files: {}, api: {} as any, signal: new AbortController().signal }) as any;
const html = async (src: string, o: Parameters<typeof minifyHtml>[1] = {}) => (await minifyHtml(src, o)).html;

describe('minifyCss (csso)', () => {
  it('removes whitespace and comments and shortens values', async () => {
    expect(await minifyCss('/* x */\n.a , .b {\n  color : #ff0000 ;\n  margin: 0px auto;\n}\n')).toBe('.a,.b{color:red;margin:0 auto}');
  });
  it('does not join a descendant pseudo-class to its ancestor', async () => {
    expect(await minifyCss('.card > h1 :hover { color: red }')).toBe('.card>h1 :hover{color:red}');
  });
  it('leaves strings, url() and calc() meaning alone', async () => {
    expect(await minifyCss('a::after { content: " ;  } " ; width: calc(100% - 2 * 4px) }')).toBe('a::after{content:" ;  } ";width:calc(100% - 2*4px)}');
    expect(await minifyCss('a{background:url(data:image/png;base64,AAA=)}')).toBe('a{background:url(data:image/png;base64,AAA=)}');
  });
  it('merges rules unless told not to, and keeps licence comments', async () => {
    expect(await minifyCss('.a{color:red}.a{margin:0}')).toBe('.a{color:red;margin:0}');
    expect(await minifyCss('.a{color:red}.b{x:y}.a{margin:0}', { restructure: false })).toBe('.a{color:red}.b{x:y}.a{margin:0}');
    expect(await minifyCss('/*! MIT */ a { b: c }')).toBe('/*! MIT */\na{b:c}');
    expect(await minifyCss('/*! MIT */ a { b: c }', { keepImportant: false })).toBe('a{b:c}');
    expect(await minifyCss('@media (min-width: 600px) { .a { color: red !important ; } }')).toBe('@media (min-width:600px){.a{color:red!important}}');
  });
});

describe('minifyJs (terser)', () => {
  it('compresses and renames locals but keeps top-level names', async () => {
    const r = await minifyJs('function add(first, second) {\n  const total = first + second;\n  return total;\n}\nconsole.log(add(1, 2));');
    expect(r.code).toMatch(/^function add\(\w,\w\)\{return \w\+\w\}console\.log\(add\(1,2\)\);?$/);
    expect(r.module).toBe(false);
  });
  it('detects modules, keeps licence comments and can drop console', async () => {
    const r = await minifyJs('/*! (c) me */\nimport { a } from "./a.js";\nexport const b = a + 1;\nconsole.log(b);', { dropConsole: true });
    expect(r.module).toBe(true);
    expect(r.code).toContain('/*! (c) me */');
    expect(r.code).not.toContain('console');
    expect((await minifyJs('/*! x */ var a = 1;', { keepLicence: false })).code).toBe('var a=1;');
  });
  it('can leave names alone and emit a source map', async () => {
    const r = await minifyJs('function f(longName) { return longName * 2 }', { mangle: false, compress: false, sourceMap: true });
    expect(r.code).toContain('longName');
    expect(JSON.parse(r.map!).version).toBe(3);
  });
  it('explains a syntax error', async () => {
    await expect(minifyJs('const = ;')).rejects.toThrow(/could not be parsed/);
  });
});

describe('parseTag', () => {
  it('reads names, quoted and bare attributes', () => {
    const t = parseTag('<a title="x > y"  href=/p data-x=\'1\' hidden>', 0)!;
    expect(t.attrs).toEqual([{ name: 'title', value: 'x > y', quote: '"' }, { name: 'href', value: '/p', quote: '' }, { name: 'data-x', value: '1', quote: "'" }, { name: 'hidden', value: null, quote: '' }]);
    expect(parseTag('<br />', 0)).toMatchObject({ name: 'br', selfClose: true, end: 6 });
    expect(parseTag('</div >', 0)).toMatchObject({ name: 'div', close: true });
    expect(parseTag('< b', 0)).toBeNull();
    expect(parseTag('<a href="x', 0)).toBeNull();
  });
});

describe('minifyHtml', () => {
  it('collapses whitespace according to the chosen level', async () => {
    const src = '<div   class="a   b"  >\n  <p> Hello,   <b>big</b> <i>world</i> </p>\n  <!-- note -->\n</div>';
    expect(await html(src, { whitespace: 'conservative' })).toBe('<div class="a b"> <p> Hello, <b>big</b> <i>world</i> </p> </div>');
    expect(await html(src)).toBe('<div class="a b"><p>Hello, <b>big</b> <i>world</i></p></div>');
    expect(await html(src, { whitespace: 'aggressive' })).toBe('<div class="a b"><p>Hello, <b>big</b><i>world</i></p></div>');
    expect(await html('<p>a</p><!-- c --><p>b</p>', { comments: false })).toBe('<p>a</p><!-- c --><p>b</p>');
    expect(await html('a&nbsp;  b <span> x </span> c')).toBe('a&nbsp;  b <span> x </span> c');
  });
  it('keeps pre and textarea bodies exactly', async () => {
    const pre = '<pre>\n  a   <b>b</b>\n</pre>';
    expect(await html(`<div>\n${pre}\n</div>`)).toBe(`<div>${pre}</div>`);
    expect(await html('<p><textarea>\n x  y </textarea> </p>')).toBe('<p><textarea>\n x  y </textarea></p>');
  });
  it('minifies style blocks and style attributes with csso', async () => {
    expect(await html('<style type="text/css">\n a { color : #ff0000; }\n</style>')).toBe('<style>a{color:red}</style>');
    expect(await html('<style> a { b : c } </style>', { css: false })).toBe('<style> a { b : c } </style>');
    expect(await html('<p style="margin: 0px; color: #ffffff">x</p>')).toBe('<p style="margin:0;color:#fff">x</p>');
    expect(await html('<p style="font-family: &quot;A B&quot;">x</p>')).toBe('<p style="font-family: &quot;A B&quot;">x</p>');
  });
  it('minifies scripts with terser, compacts JSON and leaves templates alone', async () => {
    expect(await html('<script type="text/javascript">\n  function hi(name) { var greeting = "Hi " + name; return greeting }\n  if (a <  b) {  hi("x")  }\n</script>'))
      .toMatch(/^<script>function hi\(\w\)\{return"Hi "\+\w\}a<b&&hi\("x"\);?<\/script>$/);
    expect(await html('<script type="application/ld+json">\n{ "@type": "Thing",\n "name": "x" }\n</script>')).toBe('<script type="application/ld+json">{"@type":"Thing","name":"x"}</script>');
    expect(await html('<script type="text/template">\n <b>  {{x}} </b>\n</script>')).toBe('<script type="text/template">\n <b>  {{x}} </b>\n</script>');
    expect(await html('<script>  var a  =  1 </script>', { js: false })).toBe('<script>  var a  =  1 </script>');
    expect(await html('<button onclick="  doIt( 1 , 2 ) ;  return false; ">k</button>')).toBe('<button onclick="doIt(1,2);return false">k</button>');
    expect(await html('<script src="a.js"></script>\n<script type="module">import {a} from "./a.js"; a( 1 );</script>')).toBe('<script src="a.js"></script><script type="module">import{a as m}from"./a.js";m(1);</script>');
  });
  it('reports a script it could not parse and leaves it as written', async () => {
    const r = await minifyHtml('<p> a </p><script> var = ; </script>');
    expect(r.html).toBe('<p>a</p><script> var = ; </script>');
    expect(r.notes[0]).toMatch(/Script block 1 was left as written/);
  });
  it('handles attributes, conditional comments and odd input', async () => {
    expect(await html('<!--[if IE]> <p>old</p> <![endif]-->  <p>x</p>')).toBe('<!--[if IE]> <p>old</p> <![endif]--><p>x</p>');
    expect(await html('<a title="x > y"   href="#">k</a>')).toBe('<a title="x > y" href="#">k</a>');
    expect(await html('<input disabled="disabled" checked="" value="" required>')).toBe('<input disabled checked value="" required>');
    expect(await html('<input disabled="disabled">', { booleans: false })).toBe('<input disabled="disabled">');
    expect(await html('<a href="/p" class="b" title="a b" data-x="">k</a><br />', { quotes: true })).toBe('<a href=/p class=b title="a b" data-x="">k</a><br/>');
    expect(await html('<img src="a.png" />', { quotes: true })).toBe('<img src=a.png />');
    expect(await html('<svg viewBox="0 0 1 1"><path d="M0 0" /></svg>')).toBe('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>');
    expect(await html('<!DOCTYPE   html>\n<html>\n<head>\n<title> T </title>\n</head>\n<body>\n 1 < 2 \n</body>\n</html>\n')).toBe('<!DOCTYPE html><html><head><title>T</title></head><body>1 < 2</body></html>');
  });
});

describe('formatters', () => {
  it('formats HTML with Prettier, including embedded CSS and JS', async () => {
    const out = await prettierFormat('<div><p>a</p><style>a{color:red}</style><script>let a={b:1}</script></div>', 'html');
    expect(out).toContain('    a {\n      color: red;\n    }');
    expect(out).toContain('    let a = { b: 1 };');
  });
  it('formats CSS, SCSS, JavaScript and TypeScript with options', async () => {
    expect((await run('css-formatter', 'a,b{color:red;margin:0}', { engine: 'prettier', syntax: 'css', printWidth: 80, tabWidth: 2, useTabs: true })).value).toBe('a,\nb {\n\tcolor: red;\n\tmargin: 0;\n}\n');
    expect((await run('css-formatter', '.a{.b{c:d}&:hover{e:f}}', { engine: 'prettier', syntax: 'scss', printWidth: 80, tabWidth: 4 })).value).toBe('.a {\n    .b {\n        c: d;\n    }\n    &:hover {\n        e: f;\n    }\n}\n');
    expect((await run('javascript-formatter', 'const a={b:"c",d:[1,2]};function f(x){return x=>x*2}', { engine: 'prettier', printWidth: 80, tabWidth: 2, singleQuote: true, semi: false, trailingComma: 'all', bracketSpacing: true, arrowParens: false, quoteProps: 'as-needed' })).value)
      .toBe("const a = { b: 'c', d: [1, 2] }\nfunction f(x) {\n  return x => x * 2\n}\n");
    expect((await run('typescript-formatter', 'interface A{b:string;c?:number}\nconst f=<T,>(x:T):T=>x', { printWidth: 80, tabWidth: 2, semi: true, trailingComma: 'all', bracketSpacing: true, arrowParens: true, quoteProps: 'as-needed' })).value)
      .toBe('interface A {\n  b: string;\n  c?: number;\n}\nconst f = <T,>(x: T): T => x;\n');
  });
  it('explains a parse error and offers the tolerant formatter', async () => {
    await expect(run('javascript-formatter', 'const = 1', { engine: 'prettier' })).rejects.toThrow(/could not be parsed[\s\S]*js-beautify/);
    expect((await run('html-formatter', '<div><p>a</div>', { engine: 'beautify', tabWidth: 2, printWidth: 0 })).value).toContain('<div>\n');
    expect((await run('javascript-formatter', 'if(a){b()}', { engine: 'beautify', tabWidth: 4, printWidth: 0 })).value).toBe('if (a) {\n    b()\n}\n');
  });
  it('reports sizes with gzip', async () => {
    const rows = await sizeRows('a'.repeat(1000), 'a'.repeat(500));
    expect(rows[0]).toMatchObject({ label: 'Saved', value: '50.0%' });
    expect(rows.map((r) => r.label)).toEqual(['Saved', 'Before', 'After', 'Before, gzipped', 'After, gzipped']);
    const out = await run('javascript-minifier', 'function f(abc) { return abc + 1 }', { compress: true, mangle: true, sourceType: 'auto', ecma: '2020', keepLicence: true, dropDebugger: true, sourceMap: true });
    expect(out.parts.map((p: any) => p.title)).toEqual(['Minified', 'Size', 'Source map']);
  });
});
