import { describe, expect, it } from 'vitest';
import { buildRequest, deref, exampleFor, listOperations, mergeAllOf, parseSpec, resolvedCurl, serverUrl, toCurl, toJsonSchema, typeLabel, validateAgainst } from '@/apitools/openapi';
import { TARGETS, boundaryValues, buildCases, errorExpectation, generateTests } from '@/apitools/testgen';
import { SAMPLE_SPEC } from '@/apitools/sample';
import { agentSnippet, foldSteps, generateRecording, playwrightLocator, recorderAgent, stepLabel, type Step } from '@/apitools/recorder';

const { spec } = parseSpec(SAMPLE_SPEC);
const ops = listOperations(spec);
const op = (id: string) => ops.find((o) => o.id === id)!;

describe('OpenAPI reading', () => {
  it('parses YAML and JSON and rejects what is not a spec', () => {
    expect(parseSpec(SAMPLE_SPEC)).toMatchObject({ format: 'yaml', version: '3.0', title: 'Bookshop API', apiVersion: '1.2.0' });
    expect(parseSpec('{"swagger":"2.0","info":{"title":"T"},"paths":{}}')).toMatchObject({ format: 'json', version: '2.0' });
    expect(parseSpec('openapi: 3.1.0\ninfo: {title: x}\npaths: {}').version).toBe('3.1');
    expect(() => parseSpec('')).toThrow(/empty/);
    expect(() => parseSpec('{"a":')).toThrow(/JSON does not parse/);
    expect(() => parseSpec('a: 1')).toThrow(/version field/);
    expect(() => parseSpec('openapi: 3.0.0')).toThrow(/paths/);
  });

  it('lists operations with merged parameters, bodies and security', () => {
    expect(ops.map((o) => `${o.method} ${o.path}`)).toEqual(['GET /books', 'POST /books', 'GET /books/{bookId}', 'DELETE /books/{bookId}']);
    expect(op('getBook').parameters).toMatchObject([{ name: 'bookId', in: 'path', required: true }]);
    expect(op('listBooks').security).toEqual([]);
    expect(op('createBook').security).toEqual([{ scheme: 'bearerAuth', kind: 'bearer', name: 'Authorization' }]);
    expect(op('createBook').bodies[0]).toMatchObject({ contentType: 'application/json', required: true });
    expect(serverUrl(spec)).toBe('https://api.bookshop.example/v1');
    expect(typeLabel(spec, op('listBooks').parameters[1].schema)).toBe('Genre: "fiction" | "history" | "science" | "poetry"');
  });

  it('resolves references, allOf and circular schemas when building examples', () => {
    expect(deref(spec, { $ref: '#/components/schemas/Genre' }).enum).toHaveLength(4);
    expect(mergeAllOf(spec, { $ref: '#/components/schemas/Book' }).required.sort()).toEqual(['author', 'id', 'price', 'title']);
    const full = exampleFor(spec, { $ref: '#/components/schemas/Book' });
    expect(full).toMatchObject({ title: 'string', price: 12.5, isbn: '9780140449136', genre: 'fiction', publishedOn: '2024-01-15', id: '3fa85f64-5717-4562-b3fc-2c963f66afa6' });
    expect(full.author).toEqual({ name: 'Example name', email: 'user@example.com', coAuthors: [] }); // Author refers to itself: the cycle ends
    expect(exampleFor(spec, { $ref: '#/components/schemas/NewBook' }, { requiredOnly: true })).toEqual({ title: 'string', author: { name: 'Example name' }, price: 12.5 });
    expect(exampleFor(spec, { $ref: '#/components/schemas/NewBook' }, { useExamples: false }).price).toBe(0);
    expect(exampleFor(spec, { $ref: '#/components/schemas/Book' }, { direction: 'request' })).not.toHaveProperty('id');
    expect(exampleFor({}, { type: ['string', 'null'], format: 'email' })).toBe('user@example.com');
    expect(exampleFor({}, { oneOf: [{ type: 'null' }, { type: 'integer', minimum: 5 }] })).toBe(5);
    expect(exampleFor({}, { type: 'string', minLength: 10 })).toHaveLength(10);
    expect(exampleFor({}, { type: 'array', minItems: 2, items: { type: 'integer', exclusiveMinimum: 3 } })).toEqual([4, 4]);
  });

  it('reads Swagger 2.0 body and form parameters', () => {
    const s2 = parseSpec(JSON.stringify({ swagger: '2.0', host: 'h.example', basePath: '/v2', schemes: ['https'], info: { title: 'P' }, consumes: ['application/json'],
      securityDefinitions: { key: { type: 'apiKey', in: 'header', name: 'X-Key' } }, security: [{ key: [] }],
      definitions: { Pet: { type: 'object', required: ['name'], properties: { name: { type: 'string', example: 'Rex' }, age: { type: 'integer' } } } },
      paths: { '/pets': { post: { parameters: [{ in: 'body', name: 'body', required: true, schema: { $ref: '#/definitions/Pet' } }], responses: { 200: { description: 'ok', schema: { $ref: '#/definitions/Pet' } } } } },
        '/upload': { post: { consumes: ['multipart/form-data'], parameters: [{ in: 'formData', name: 'note', type: 'string', required: true }, { in: 'query', name: 'n', type: 'integer', minimum: 2 }], responses: {} } } } })).spec;
    const [pets, upload] = listOperations(s2);
    expect(serverUrl(s2)).toBe('https://h.example/v2');
    expect(pets.security[0]).toEqual({ scheme: 'key', kind: 'apiKeyHeader', name: 'X-Key' });
    expect(buildRequest(s2, pets).body).toEqual({ name: 'Rex', age: 1 });
    expect(pets.responses[0]).toMatchObject({ status: '200', contentType: 'application/json' });
    expect(upload.bodies[0]).toMatchObject({ contentType: 'multipart/form-data', required: true });
    expect(buildRequest(s2, upload).query).toEqual([['n', '2']]);
  });

  it('builds requests and cURL', () => {
    const r = buildRequest(spec, op('getBook'));
    expect(r.path).toBe('/books/3fa85f64-5717-4562-b3fc-2c963f66afa6');
    expect(buildRequest(spec, op('listBooks')).query).toEqual([['limit', '20'], ['genre', 'fiction']]);
    expect(buildRequest(spec, op('listBooks'), { requiredOnly: true }).query).toEqual([]);
    const c = toCurl(buildRequest(spec, op('createBook'), { requiredOnly: true }), '{{baseUrl}}', op('createBook').security);
    expect(c).toContain("curl -X POST '{{baseUrl}}/books'");
    expect(c).toContain("-H 'Authorization: Bearer {{token}}'");
    expect(c).toContain(`--data-raw '{"title":"string","author":{"name":"Example name"},"price":12.5}'`);
  });

  it('checks a body against the schema', async () => {
    const schema = op('createBook').bodies[0].schema;
    expect(toJsonSchema(spec, schema).properties.author.properties.email.type).toEqual(['string', 'null']);
    expect(await validateAgainst(spec, schema, buildRequest(spec, op('createBook')).body)).toEqual({ valid: true, errors: [] });
    const bad = await validateAgainst(spec, schema, { title: '', author: { name: 'A', email: null }, price: -1, genre: 'x', isbn: '12' });
    expect(bad.valid).toBe(false);
    expect(bad.errors.map((e) => e.path).sort()).toEqual(['/genre', '/isbn', '/price', '/title']);
  });
});

describe('test generation', () => {
  it('derives cases from the schemas', () => {
    expect(boundaryValues({ type: 'integer', minimum: 1, maximum: 100 }).map((b) => b.value)).toEqual([0, 101]);
    const cases = buildCases(spec);
    const names = cases.map((c) => c.name);
    expect(names).toContain('POST /books succeeds');
    expect(names).toContain('POST /books rejects a body without title');
    expect(names).toContain('POST /books rejects the wrong type for title');
    expect(names).toContain('POST /books rejects price below minimum 0');
    expect(names).toContain('POST /books rejects genre not in enum');
    expect(names).toContain('GET /books rejects limit above maximum 100' ) ;
    expect(names).toContain('DELETE /books/{bookId} refuses a request without credentials');
    expect(cases.find((c) => c.name === 'POST /books succeeds')!.expect).toEqual([201]);
    expect(cases.find((c) => c.kind === 'no-auth')!).toMatchObject({ auth: false, expect: [401, 403] });
    expect(names.filter((n) => n.startsWith('GET /books/{bookId}'))).toEqual(['GET /books/{bookId} succeeds']);
    expect(buildCases(spec, { negative: false, auth: false })).toHaveLength(4);
  });

  it('writes every target', () => {
    const py = generateTests(spec, { target: 'pytest' });
    expect(py).toMatchObject({ filename: 'test_api.py', operations: 4 });
    expect(py.code).toContain('BASE_URL = os.environ.get("API_BASE_URL", "https://api.bookshop.example/v1")');
    expect(py.code).toContain('def test_post_books_succeeds():');
    expect(py.code).toContain('headers["Authorization"] = f"Bearer {TOKEN}"');
    expect(py.code).toContain('assert response.status_code in [201], response.text');
    expect(py.code).toContain('for field in ["title","author","price","id"]:');
    expect(py.code).toContain('"coAuthors": []');
    expect(py.code).not.toMatch(/\b(true|false|null)\b/);

    const jest = generateTests(spec, { target: 'jest', baseUrl: 'http://localhost:9/' }).code;
    expect(jest).toContain("const BASE_URL = process.env.API_BASE_URL || \"http://localhost:9\";");
    expect(jest).toContain('describe("POST /books", () => {');
    expect(jest).toContain('expect([422]).toContain(response.status);'); // POST /books declares 422, so that is what is expected
    expect(jest).not.toContain('[400,422]');
    expect(() => new Function(jest.replace(/^const BASE_URL.*$/m, 'const BASE_URL = "";').replace(/process\.env/g, '({})'))).not.toThrow();

    const pm = JSON.parse(generateTests(spec, { target: 'postman' }).code);
    expect(pm.info.schema).toContain('v2.1.0');
    expect(pm.item[0].name).toBe('books');
    const create = pm.item[0].item.find((i: any) => i.name === 'POST /books succeeds');
    expect(create.request.auth.type).toBe('bearer');
    expect(create.request.url.raw).toBe('{{baseUrl}}/books');
    expect(JSON.parse(create.request.body.raw).price).toBe(12.5);

    expect(generateTests(spec, { target: 'k6' }).code).toContain("http.request(\"DELETE\", `${BASE_URL}/books/3fa85f64-5717-4562-b3fc-2c963f66afa6`, null, { headers });");
    const java = generateTests(spec, { target: 'restassured' }).code;
    expect(java).toContain('void postBooksSucceeds() {');
    expect(java).toContain('.then().statusCode(anyOf(is(201)));');
    const sh = generateTests(spec, { target: 'curl' }).code;
    expect(sh).toContain(`check 'GET /books succeeds' '200' -X GET -H 'Accept: application/json' "$BASE_URL"'/books?limit=20&genre=fiction'`);
    expect(sh).toContain('-H "Authorization: Bearer ${API_TOKEN:-}"');
    expect(TARGETS).toHaveLength(6);
    expect(() => generateTests({ openapi: '3.0.0', paths: {} }, { target: 'pytest' })).toThrow(/no operations/);
  });
});

describe('UI recorder', () => {
  function page(html: string) { document.body.innerHTML = html; const steps: any[] = []; const stop = recorderAgent(window, (s) => steps.push(s)); return { steps, stop }; }
  const click = (sel: string) => document.querySelector(sel)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  it('describes elements by test id, id, role and name, label and placeholder', () => {
    const { steps, stop } = page(`
      <button data-testid="save">Save</button><button id="go">Sign in</button>
      <label for="em">Email</label><input id="em" type="email"><input placeholder="Search books" name="q">
      <label>Agree <input type="checkbox" id="agree"></label>
      <select id="genre" aria-label="Genre"><option>Fiction</option><option>History</option></select>
      <input type="password" id="pw" aria-label="Password"><div class="card"><span>Plain text</span></div>`);
    click('[data-testid=save]'); click('#go'); click('.card span');
    const em = document.querySelector('#em') as HTMLInputElement; em.value = 'a@b.c'; em.dispatchEvent(new Event('input', { bubbles: true }));
    const q = document.querySelector('[name=q]') as HTMLInputElement; q.value = 'dune'; q.dispatchEvent(new Event('input', { bubbles: true }));
    const agree = document.querySelector('#agree') as HTMLInputElement; agree.checked = true; agree.dispatchEvent(new Event('change', { bubbles: true }));
    const genre = document.querySelector('#genre') as HTMLSelectElement; genre.selectedIndex = 1; genre.dispatchEvent(new Event('change', { bubbles: true }));
    const pw = document.querySelector('#pw') as HTMLInputElement; pw.value = 'hunter2'; pw.dispatchEvent(new Event('input', { bubbles: true }));
    pw.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    stop();
    click('#go');
    const s = steps.filter((x) => x.type !== 'url');
    expect(s.map((x) => x.type)).toEqual(['click', 'click', 'click', 'fill', 'fill', 'check', 'select', 'fill', 'press']);
    expect(s.map((x) => playwrightLocator(x.locator))).toEqual([
      "page.getByTestId('save')", "page.locator('#go')", "page.getByText('Plain text', { exact: true })",
      "page.locator('#em')", "page.getByRole('textbox', { name: 'Search books' })", "page.locator('#agree')",
      "page.locator('#genre')", "page.locator('#pw')", "page.locator('#pw')"]);
    // Without its id, an element falls back to its role and name.
    expect(playwrightLocator({ ...s[1].locator, id: undefined })).toBe("page.getByRole('button', { name: 'Sign in' })");
    expect(playwrightLocator({ ...s[3].locator, id: undefined })).toBe("page.getByRole('textbox', { name: 'Email' })");
    expect(s[6].value).toBe('History');
    expect(s[7].value).toBe('<password>');
    expect(JSON.stringify(steps)).not.toContain('hunter2');
    expect(s[1].locator.css).toBe('#go');
    expect(playwrightLocator(s[3].locator, true)).toBe('page.locator("#em")');
    expect(playwrightLocator({ ...s[3].locator, id: undefined }, true)).toBe('page.get_by_role("textbox", name="Email")');
    expect(stepLabel(s[3])).toBe('Type "a@b.c" into textbox "Email"');
  });

  it('folds typing and page changes, and writes each framework', () => {
    const loc = (css: string, extra = {}) => ({ tag: 'input', css, ...extra });
    const raw: Step[] = [
      { type: 'url', url: 'http://app/login', at: 0 },
      { type: 'click', locator: loc('#u', { label: 'User' }), at: 10 }, { type: 'fill', locator: loc('#u', { label: 'User' }), value: 'a', at: 20 }, { type: 'fill', locator: loc('#u', { label: 'User' }), value: 'ada', at: 30 },
      { type: 'fill', locator: loc('#p'), value: '<password>', at: 40 },
      { type: 'click', locator: { tag: 'button', css: 'form > button', role: 'button', name: 'Sign in' }, at: 50 }, { type: 'url', url: 'http://app/home', at: 900 },
      { type: 'select', locator: loc('#lang', { testId: 'lang', testIdAttr: 'data-cy' }), value: 'English', at: 1000 },
      { type: 'url', url: 'http://app/other', at: 60_000 },
    ];
    const steps = foldSteps(raw);
    expect(steps.map((s) => s.type)).toEqual(['navigate', 'fill', 'fill', 'click', 'url', 'select', 'navigate']);
    const ts = generateRecording(steps, 'playwright-ts');
    expect(ts).toContain("await page.goto('http://app/login');");
    expect(ts).toContain("await page.getByLabel('User').fill('ada');");
    expect(ts).toContain("fill(process.env.TEST_PASSWORD ?? '');");
    expect(ts).toContain("await page.getByRole('button', { name: 'Sign in' }).click();\n  await expect(page).toHaveURL('http://app/home');");
    expect(ts).toContain(`await page.locator('[data-cy="lang"]').selectOption({ label: 'English' });`);
    const py = generateRecording(steps, 'playwright-python');
    expect(py).toContain('    page.get_by_role("button", name="Sign in").click()\n    expect(page).to_have_url("http://app/home")');
    const cy = generateRecording(steps, 'cypress');
    expect(cy).toContain("cy.contains('button', 'Sign in').click();");
    expect(cy).toContain(`cy.get('[data-cy="lang"]').select('English');`);
    const se = generateRecording(steps, 'selenium-python');
    expect(se).toContain('Select(find("[data-cy=\\"lang\\"]")).select_by_visible_text("English")');
    expect(se).toContain('wait.until(EC.url_to_be("http://app/home"))');
  });

  it('offers the agent as a self-contained snippet', () => {
    const snippet = agentSnippet();
    expect(snippet).toContain('devvyRecorder');
    expect(() => new Function(snippet)).not.toThrow();
  });
});

describe('expected statuses of invalid-input cases', () => {
  const doc = (responses: Record<string, unknown>) => parseSpec(JSON.stringify({
    openapi: '3.0.3', info: { title: 'T', version: '1' },
    paths: { '/things': { post: { operationId: 'createThing', responses,
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string', minLength: 2 } } } } } } } } },
  })).spec;
  const negative = (s: any) => buildCases(s).filter((c) => c.kind !== 'happy' && c.kind !== 'no-auth');

  it('takes them from the responses the operation declares', () => {
    const s = doc({ 201: { description: 'ok' }, 409: { description: 'exists' }, 400: { description: 'bad' }, 401: { description: 'who' }, 404: { description: 'gone' } });
    expect(errorExpectation(listOperations(s)[0])).toMatchObject({ expect: [400, 409], any4xx: false });
    const cases = negative(s);
    expect(cases.length).toBeGreaterThan(1);
    for (const c of cases) { expect(c.expect).toEqual([400, 409]); expect(c.any4xx).toBe(false); expect(c.note).toMatch(/specification declares/); expect(c.note).not.toMatch(/FALLBACK/); }
    // 422 was never declared, so it is no longer assumed
    expect(generateTests(s, { target: 'pytest' }).code).not.toContain('422');
  });

  it('falls back to any 4xx when none is declared, and says so in every generated file', () => {
    for (const responses of [{ 201: { description: 'ok' } }, { 201: { description: 'ok' }, 401: { description: 'who' }, default: { description: 'error' } }]) {
      const s = doc(responses);
      const e = errorExpectation(listOperations(s)[0]);
      expect(e).toMatchObject({ expect: [], any4xx: true });
      expect(e.note).toMatch(/^FALLBACK: the specification declares no 4xx response for POST \/things/);
      for (const c of negative(s)) expect(c).toMatchObject({ expect: [], any4xx: true });
      const code = (t: any) => generateTests(s, { target: t }).code;
      expect(code('pytest')).toContain('    # FALLBACK: the specification declares no 4xx response for POST /things');
      expect(code('pytest')).toContain('assert 400 <= response.status_code < 500, response.text');
      expect(code('jest')).toContain('    // FALLBACK: the specification declares no 4xx');
      expect(code('jest')).toContain('expect(response.status).toBeGreaterThanOrEqual(400);');
      expect(code('jest')).toContain('expect(response.status).toBeLessThan(500);');
      expect(code('k6')).toContain('// FALLBACK:');
      expect(code('k6')).toContain('"status is any 4xx": (r) => r.status >= 400 && r.status < 500');
      expect(code('restassured')).toContain('// FALLBACK:');
      expect(code('restassured')).toContain('.then().statusCode(allOf(greaterThanOrEqualTo(400), lessThan(500)));');
      expect(code('restassured')).toContain('import static org.hamcrest.Matchers.greaterThanOrEqualTo;');
      expect(code('curl')).toContain('# FALLBACK:');
      expect(code('curl')).toMatch(/check 'POST \/things rejects a body without name' '4xx' /);
      const pm = JSON.parse(code('postman'));
      const item = pm.item[0].item.find((i: any) => i.name === 'POST /things rejects a body without name');
      expect(item.description).toMatch(/^FALLBACK/);
      expect(item.event[0].script.exec.join('\n')).toContain('pm.expect(pm.response.code).to.be.within(400, 499);');
      expect(item.event[0].script.exec[0]).toMatch(/^\/\/ FALLBACK/);
      // no hard-coded 400 / 422 anywhere
      for (const t of TARGETS) expect(code(t.id)).not.toMatch(/\[400, ?422\]|400 422|is\(422\)/);
      for (const t of ['jest', 'k6'] as const) expect(() => new Function(code(t).replace(/^import .*$/gm, '').replace(/^export (const|default)/gm, '$1').replace('default function', 'function main').replace(/process\.env|__ENV/g, '({})'))).not.toThrow();
    }
  });

  it('treats a declared 4XX range as any 4xx without calling it a fallback', () => {
    const e = errorExpectation(listOperations(doc({ 201: { description: 'ok' }, '4XX': { description: 'client error' } }))[0]);
    expect(e).toMatchObject({ expect: [], any4xx: true });
    expect(e.note).toMatch(/declares the range 4XX/);
    expect(e.note).not.toMatch(/FALLBACK/);
  });

  it('the shell check function accepts any 4xx only for the 4xx marker', () => {
    const sh = generateTests(doc({ 201: { description: 'ok' } }), { target: 'curl' }).code;
    expect(sh).toContain('[[ "$allowed" == "4xx" ]] && [[ "$status" == 4[0-9][0-9] ]]');
  });
});

describe('cURL with the app\'s variables', () => {
  const o = () => listOperations(spec).find((x) => x.id === 'createBook')!;
  const req = () => buildRequest(spec, o(), { requiredOnly: true });

  it('fills in the placeholders from the active environment', () => {
    const r = resolvedCurl(req(), o().security, [{ key: 'baseUrl', value: 'https://api.test/v1' }, { key: 'token', value: 'abc123' }]);
    expect(r.text).toContain("curl -X POST 'https://api.test/v1/books'");
    expect(r.text).toContain("-H 'Authorization: Bearer abc123'");
    expect(r.text).not.toContain('{{');
    expect(r).toMatchObject({ missing: [], hidden: [] });
    expect(r.filled.sort()).toEqual(['baseUrl', 'token']);
  });

  it('reports the names that are not defined and leaves them as written', () => {
    const none = resolvedCurl(req(), o().security, []);
    expect(none.text).toBe(toCurl(req(), '{{baseUrl}}', o().security));
    expect(none.missing.sort()).toEqual(['baseUrl', 'token']);
    const some = resolvedCurl(req(), o().security, [{ key: 'baseUrl', value: 'http://localhost:8000' }]);
    expect(some.missing).toEqual(['token']);
    expect(some.text).toContain("'http://localhost:8000/books'");
    expect(some.text).toContain('Bearer {{token}}');
  });

  it('keeps secret variables out unless asked, and does not call them undefined', () => {
    const vars = [{ key: 'baseUrl', value: 'https://api.test' }, { key: 'token', value: 's3cr3t', secret: true }];
    const shut = resolvedCurl(req(), o().security, vars);
    expect(shut.text).not.toContain('s3cr3t');
    expect(shut.text).toContain('Bearer {{token}}');
    expect(shut).toMatchObject({ hidden: ['token'], missing: [], filled: ['baseUrl'] });
    const open = resolvedCurl(req(), o().security, vars, { includeSecrets: true });
    expect(open.text).toContain("-H 'Authorization: Bearer s3cr3t'");
    expect(open).toMatchObject({ hidden: [], missing: [] });
  });

  it('quotes a filled-in value for the shell and leaves the body alone', () => {
    const r = resolvedCurl({ ...req(), body: { note: '{{token}}' }, bodyText: '{"note":"{{token}}"}' }, o().security, [{ key: 'baseUrl', value: 'https://api.test' }, { key: 'token', value: "it's" }]);
    expect(r.text).toContain(`-H 'Authorization: Bearer it'\\''s'`);
    expect(r.text).toContain(`--data-raw '{"note":"{{token}}"}'`);
  });
});
