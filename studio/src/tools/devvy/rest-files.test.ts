// Collections as files (legacy/api/rest-files.ts): round trip, stable output, no secrets, clear problems.
import { describe, expect, it } from 'vitest';
import {
  carryIds, comparable, describeProblems, readFiles, slugify, writeFiles, FORMAT_VERSION, type FileCollection,
} from '@/api/rest-files';
import { defaultState, emptyRow, rid, type RequestState } from '@/api/rest-model';
import type { LocalCollection, SavedRequest } from '@/api/rest-io';
import { canonicalOrder } from '@/api/rest-files';

/** The whole model without ids and blank rows: what a lossless round trip must keep. */
const strip = (c: LocalCollection) => {
  const folders = new Map(c.folders.map((f, i) => [f.id, i]));
  const rows = (l: any[]) => l.filter((r) => r.key || r.value || r.kind === 'file').map(({ id: _id, ...r }) => r);
  return {
    folders: c.folders.map((f) => f.name),
    requests: canonicalOrder(c).requests.map(({ id: _id, folderId, request, ...rest }) => ({
      ...rest, folder: folderId ? folders.get(folderId) : null,
      request: { ...request, params: rows(request.params), headers: rows(request.headers), form: rows(request.form), multipart: rows(request.multipart),
        tests: request.tests.map(({ id: _t, ...t }) => t), extract: (request.extract ?? []).map(({ id: _x, ...x }) => x) },
    })),
  };
};

const req = (patch: Partial<RequestState>): RequestState => ({ ...defaultState(), ...patch });
const row = (key: string, value: string, extra: Record<string, unknown> = {}) => ({ id: rid(), key, value, enabled: true, ...extra });

function sample(): FileCollection {
  const users = { id: rid(), name: 'Users' };
  const admin = { id: rid(), name: 'Users / Admin' };
  const requests: SavedRequest[] = [
    { id: rid(), folderId: null, name: 'Ping', request: req({ name: 'Ping', method: 'GET', url: '{{baseUrl}}/ping', bodyType: 'none' }) },
    {
      id: rid(), folderId: users.id, name: 'Create user', authRefs: { token: '{{token}}' },
      request: req({
        name: 'Create user', method: 'POST', url: '{{baseUrl}}/users?verbose=1',
        params: [row('verbose', '1'), row('debug', 'yes', { enabled: false })],
        headers: [row('Accept', 'application/json'), row('X-Trace', '{{traceId}}'), emptyRow()],
        authType: 'bearer', bodyType: 'json', bodyContent: '{\n  "name": "{{name}}",\n  "role": "admin"\n}\n',
        tests: [{ id: rid(), type: 'status', target: '', expected: '201', enabled: true }, { id: rid(), type: 'jsonpath', target: '$.name', expected: 'Ada', enabled: false }],
        extract: [{ id: rid(), enabled: true, name: 'userId', from: 'json', expr: '$.id' }],
        preScript: "pm.variables.set('now', String(Date.now()));\n", postScript: "pm.test('created', () => pm.response.to.have.status(201));\n",
        options: { timeout: 10, follow: false, verifyTls: true, engine: 'auto', sendCookies: true, http2: false },
      }),
    },
    {
      id: rid(), folderId: users.id, name: 'Upload avatar',
      request: req({ name: 'Upload avatar', method: 'PUT', url: '{{baseUrl}}/users/{{userId}}/avatar', bodyType: 'multipart',
        multipart: [row('caption', 'me'), row('file', '', { kind: 'file', fileName: 'avatar.png', contentType: 'image/png' })] }),
    },
    { id: rid(), folderId: admin.id, name: 'Graph', request: req({ name: 'Graph', method: 'POST', url: 'https://api.example.com/graphql', bodyType: 'graphql', graphqlQuery: 'query { me { id } }', graphqlVariables: '{ "a": 1 }', graphqlOperation: 'Me', authType: 'oauth2', authMeta: { ...defaultState().authMeta, tokenUrl: 'https://auth.example.com/token', clientId: 'cli', scope: 'read' } }), authRefs: { clientSecret: '{{clientSecret}}' } },
    { id: rid(), folderId: users.id, name: 'Form login', request: req({ name: 'Form login', method: 'POST', url: 'https://x.test/login', bodyType: 'form', form: [row('user', 'ada'), row('remember', 'on', { enabled: false })], authType: 'basic', authMeta: { ...defaultState().authMeta, username: '{{user}}' } }), authRefs: { password: '{{password}}' } },
    { id: rid(), folderId: admin.id, name: 'Greeter', kind: 'grpc', payload: { serverUrl: 'localhost:50051', service: 'Greeter', method: 'SayHello', requestData: '{"name":"x"}', protoContent: 'syntax = "proto3";\nservice Greeter {}\n' }, request: req({ name: 'Greeter', method: 'GRPC', url: 'localhost:50051' }) },
  ];
  return {
    name: 'Payments API',
    collection: { folders: [users, admin], requests },
    variables: [{ key: 'baseUrl', value: 'http://localhost:3000' }, { key: 'apiToken', value: 'collection-secret-value' }],
    environments: [
      { name: 'Local', vars: [{ key: 'baseUrl', value: 'http://localhost:3000' }, { key: 'token', value: 'env-secret-value', secret: true }] },
      { name: 'Staging EU', vars: [{ key: 'baseUrl', value: 'https://staging.example.com' }] },
    ],
  };
}

describe('collection files', () => {
  it('writes the layout described in the guide', () => {
    const files = writeFiles(sample());
    expect(Object.keys(files).sort()).toEqual([
      'devvy.yaml', 'environments/local.yaml', 'environments/staging-eu.yaml', 'ping.yaml',
      'users-admin/_folder.yaml', 'users-admin/graph.yaml', 'users-admin/greeter.yaml',
      'users/_folder.yaml', 'users/create-user.yaml', 'users/form-login.yaml', 'users/upload-avatar.yaml',
    ]);
    expect(files['devvy.yaml']).toContain(`version: ${FORMAT_VERSION}`);
    expect(files['users/create-user.yaml']).toMatchInlineSnapshot(`
      "name: Create user
      method: POST
      url: '{{baseUrl}}/users?verbose=1'
      params:
        - key: verbose
          value: '1'
        - key: debug
          value: yes
          enabled: false
      headers:
        - key: Accept
          value: application/json
        - key: X-Trace
          value: '{{traceId}}'
      auth:
        type: bearer
        token: '{{token}}'
      body:
        type: json
        content: |
          {
            "name": "{{name}}",
            "role": "admin"
          }
      options:
        timeout: 10
        follow: false
      tests:
        - type: status
          expected: '201'
        - type: jsonpath
          target: $.name
          expected: Ada
          enabled: false
      extract:
        - name: userId
          from: json
          expr: $.id
      scripts:
        pre: |
          pm.variables.set('now', String(Date.now()));
        post: |
          pm.test('created', () => pm.response.to.have.status(201));
      "
    `);
    // Multi-line text is written as block text, so a change to one line of a body is a one-line diff.
    expect(files['users/create-user.yaml']).toContain('  content: |\n    {\n      "name": "{{name}}",');
  });

  it('round trips: reading what was written gives the same collection, and writing it again the same files', () => {
    const fc = sample();
    const files = writeFiles(fc);
    const { collection: back, problems } = readFiles(files);
    expect(problems).toEqual([]);
    expect(comparable(back.collection)).toEqual(comparable(fc.collection));
    expect(strip(back.collection)).toEqual(strip(fc.collection));
    expect(back.name).toBe('Payments API');
    expect(back.environments.map((e) => e.name)).toEqual(['Local', 'Staging EU']);
    expect(back.environments[0].vars).toEqual([{ key: 'baseUrl', value: 'http://localhost:3000' }, { key: 'token', value: '', secret: true }]);
    expect(back.variables).toEqual([{ key: 'baseUrl', value: 'http://localhost:3000' }, { key: 'apiToken', value: '', secret: true }]);
    const again = writeFiles(back);
    expect(again).toEqual(files);
    // The parts the model keeps, field by field.
    const created = back.collection.requests.find((r) => r.name === 'Create user')!;
    expect(created.authRefs).toEqual({ token: '{{token}}' });
    expect(created.request.params.map((r) => [r.key, r.enabled])).toEqual([['verbose', true], ['debug', false]]);
    expect(created.request.options.timeout).toBe(10);
    expect(created.request.options.follow).toBe(false);
    expect(created.request.tests[1]).toMatchObject({ type: 'jsonpath', target: '$.name', expected: 'Ada', enabled: false });
    const grpc = back.collection.requests.find((r) => r.name === 'Greeter')!;
    expect(grpc.kind).toBe('grpc');
    expect(grpc.payload).toMatchObject({ service: 'Greeter', protoContent: 'syntax = "proto3";\nservice Greeter {}\n' });
    const upload = back.collection.requests.find((r) => r.name === 'Upload avatar')!;
    expect(upload.request.multipart[1]).toMatchObject({ key: 'file', kind: 'file', fileName: 'avatar.png', contentType: 'image/png' });
  });

  it('reads the same files to the same ids, so a reload changes nothing', () => {
    const files = writeFiles(sample());
    expect(readFiles(files).collection).toEqual(readFiles(files).collection);
  });

  it('never writes secret values', () => {
    const fc = sample();
    const create = fc.collection.requests[1];
    create.request.headers.push(row('Authorization', 'Bearer header-secret-value'));
    create.request.params.push(row('api_key', 'query-secret-value'));
    create.request.url = 'https://user:url-secret-value@api.example.com/users?api_key=query-secret-value';
    create.authRefs = { token: 'literal-secret-value', password: '{{password}}' };
    const all = Object.values(writeFiles(fc)).join('\n');
    for (const s of ['header-secret-value', 'query-secret-value', 'url-secret-value', 'literal-secret-value', 'env-secret-value', 'collection-secret-value']) expect(all).not.toContain(s);
    expect(all).toContain('{{password}}');
    expect(all).toMatch(/- key: token\n\s+secret: true/);
  });

  it('ignores secret values found in hand-edited files, with a warning', () => {
    const files = writeFiles(sample());
    files['environments/local.yaml'] = 'name: Local\nvariables:\n  - key: token\n    secret: true\n    value: oops\n';
    files['ping.yaml'] = 'name: Ping\nmethod: GET\nurl: https://x.test\nauth:\n  type: bearer\n  token: plain-token\n';
    const { collection, problems } = readFiles(files);
    expect(collection.environments[0].vars).toEqual([{ key: 'token', value: '', secret: true }]);
    expect(collection.collection.requests.find((r) => r.name === 'Ping')!.authRefs).toBeUndefined();
    expect(problems.filter((x) => x.level === 'warning').map((x) => x.file)).toEqual(expect.arrayContaining(['environments/local.yaml', 'ping.yaml']));
  });

  it('reports malformed files clearly and still loads the rest', () => {
    const files = writeFiles(sample());
    files['users/broken.yaml'] = 'name: Broken\nmethod: GET\n  url: : x\n';
    files['users/list.yaml'] = '- a\n- b\n';
    files['users/bad-test.yaml'] = 'name: Bad\nurl: https://x.test\ntests:\n  - type: nonsense\n    expected: 1\nwhat: 1\n';
    const { collection, problems } = readFiles(files);
    const lines = describeProblems(problems);
    expect(lines.some((l) => /^error: users\/broken\.yaml: line \d+, column \d+: /.test(l))).toBe(true);
    expect(lines).toContain('error: users/list.yaml: expected a mapping (key: value lines) at the top of the file.');
    expect(lines.some((l) => l.startsWith('error: users/bad-test.yaml: test 1: type "nonsense"'))).toBe(true);
    expect(lines).toContain('warning: users/bad-test.yaml: unknown field "what" was ignored.');
    expect(collection.collection.requests.some((r) => r.name === 'Create user')).toBe(true);
    expect(collection.collection.requests.some((r) => r.name === 'Bad')).toBe(true);
  });

  it('refuses folders without a manifest and newer format versions', () => {
    expect(describeProblems(readFiles({ 'a.yaml': 'name: a' }).problems)[0]).toMatch(/devvy\.yaml is missing/);
    expect(describeProblems(readFiles({ 'devvy.yaml': 'devvy: collection\nversion: 99\n' }).problems)[0]).toMatch(/format version 99, newer/);
  });

  it('keeps hand-written order and appends unlisted files by name', () => {
    const files = {
      'devvy.yaml': 'devvy: collection\nversion: 1\nname: Hand\norder: [zeta.yaml, things]\n',
      'alpha.yaml': 'name: Alpha\nurl: https://x.test/a\n',
      'zeta.yaml': 'name: Zeta\nurl: https://x.test/z\n',
      'things/b.yaml': 'name: B\nurl: https://x.test/b\n',
      'things/a.yaml': 'name: A\nurl: https://x.test/a\n',
      'uploads/avatar.png': 'binary',
    };
    const { collection, problems } = readFiles(files);
    expect(problems).toEqual([]);
    expect(collection.collection.folders.map((f) => f.name)).toEqual(['things']);
    expect(collection.collection.requests.map((r) => r.name)).toEqual(['A', 'B', 'Zeta', 'Alpha']);
  });

  it('names files from request names, without clashes', () => {
    expect(slugify('Get user / by id?', 'request')).toBe('get-user-by-id');
    expect(slugify('Ünïcode Café', 'request')).toBe('unicode-cafe');
    expect(slugify('***', 'request')).toBe('request');
    expect(slugify('devvy', 'request')).toBe('devvy-1');
    const fc = sample();
    fc.collection.requests.push({ ...fc.collection.requests[0], id: rid(), name: 'PING' });
    expect(Object.keys(writeFiles(fc))).toEqual(expect.arrayContaining(['ping.yaml', 'ping-2.yaml']));
  });

  it('keeps the app\'s ids when a reload replaces its collection', () => {
    const fc = sample();
    const back = readFiles(writeFiles(fc)).collection.collection;
    const kept = carryIds(fc.collection, back);
    expect(kept.folders.map((f) => f.id)).toEqual(fc.collection.folders.map((f) => f.id));
    const before = fc.collection.requests.find((r) => r.name === 'Create user')!;
    const after = kept.requests.find((r) => r.name === 'Create user')!;
    expect(after.id).toBe(before.id);
    expect(after.folderId).toBe(before.folderId);
    expect(after.request.headers[0].id).toBe(before.request.headers[0].id);
  });
});

describe('path hints', () => {
  it('writes hand-named files back to the same paths', () => {
    const files = {
      'devvy.yaml': 'devvy: collection\nversion: 1\nname: Hand\n',
      'My Calls/_folder.yaml': 'name: Calls\n',
      'My Calls/01 first.yml': 'name: First\nurl: https://x.test/1\n',
      'environments/PROD.yml': 'name: Production\nvariables:\n  - key: a\n    value: b\n',
    };
    const { collection, paths } = readFiles(files);
    const out = writeFiles(collection, paths);
    expect(Object.keys(out).sort()).toEqual(['My Calls/01 first.yml', 'My Calls/_folder.yaml', 'devvy.yaml', 'environments/PROD.yml']);
    // Without hints the names come from the names inside.
    expect(Object.keys(writeFiles(collection)).sort()).toEqual(['calls/_folder.yaml', 'calls/first.yaml', 'devvy.yaml', 'environments/production.yaml']);
  });
});
