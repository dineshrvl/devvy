/** REST API Tester, GraphQL: the pure logic in src/legacy/api/rest-graphql.ts. */
import { afterEach, describe, expect, it } from 'vitest';
import { buildSchema, introspectionFromSchema, parse } from 'graphql';
import {
  buildGraphqlBody, clearCachedSchema, completionsAt, explorerModel, getCachedSchema, hoverAt, introspectionRequestBody, listFragments, listOperations,
  onSchemaCacheChange, operationType, parseVariables, prettifyQuery, schemaFromIntrospection, schemaToSDL, searchSchema, setCachedSchema, subscribe,
  toWsUrl, validateQuery, type SubscriptionEvent,
} from '@/api/rest-graphql';

const schema = buildSchema(`
  """A person with an account."""
  type User implements Node { id: ID! name: String! email: String @deprecated(reason: "Use contact.") role: Role! posts(first: Int = 10, order: Order): [Post!]! }
  type Post implements Node { id: ID! title: String! author: User! }
  interface Node { id: ID! }
  union SearchResult = User | Post
  enum Role { ADMIN USER GUEST @deprecated(reason: "No guests.") }
  enum Order { ASC DESC }
  input UserFilter { role: Role nameContains: String active: Boolean = true tags: [String!] nested: UserFilter }
  type Query {
    "One user by id."
    user(id: ID!, withPosts: Boolean): User
    users(filter: UserFilter, roles: [Role!], first: Int): [User!]!
    node(id: ID!): Node
    search(text: String!): [SearchResult!]!
  }
  type Mutation { createUser(name: String!, role: Role = USER): User! }
  type Subscription { userCreated(role: Role): User! }
`);

/** Completion labels at the `|` in a document. */
function at(doc: string) {
  const offset = doc.indexOf('|');
  const before = doc.slice(0, offset).split('\n');
  return { query: doc.replace('|', ''), line: before.length, column: before[before.length - 1].length + 1 };
}
const complete = (doc: string, s: typeof schema | null = schema) => { const p = at(doc); return completionsAt(s, p.query, p.line, p.column); };
const labels = (doc: string, s: typeof schema | null = schema) => complete(doc, s).map((c) => c.label);

afterEach(() => clearCachedSchema());

describe('introspection and the schema cache', () => {
  it('builds the introspection body and a schema from its result', () => {
    const body = JSON.parse(introspectionRequestBody());
    expect(body.operationName).toBe('IntrospectionQuery');
    expect(() => parse(body.query)).not.toThrow();
    expect(body.query).not.toContain('includeDeprecated: true) {\n            ...InputValue');
    expect(JSON.parse(introspectionRequestBody({ full: true })).query).toContain('specifiedByURL');
    const result = introspectionFromSchema(schema);
    for (const input of [{ data: result }, result, JSON.stringify({ data: result })]) {
      const built = schemaFromIntrospection(input);
      expect(built.getQueryType()?.name).toBe('Query');
      expect(schemaToSDL(built)).toContain('union SearchResult = User | Post');
    }
  });
  it('explains a refused or wrong response in plain words', () => {
    expect(() => schemaFromIntrospection({ errors: [{ message: 'Introspection is disabled' }] })).toThrow(/refused the introspection query: Introspection is disabled.*switched off/);
    expect(() => schemaFromIntrospection({ data: { hello: 1 } })).toThrow(/no "__schema"/);
    expect(() => schemaFromIntrospection('<html>')).toThrow(/did not answer with JSON/);
    expect(() => schemaFromIntrospection(null)).toThrow(/no introspection result/);
    expect(() => schemaFromIntrospection({ data: { __schema: { types: 1 } } })).toThrow(/could not be read/);
  });
  it('keeps one schema per endpoint in memory and tells listeners', () => {
    let calls = 0;
    const off = onSchemaCacheChange(() => { calls++; });
    expect(getCachedSchema('https://a.test/graphql')).toBeNull();
    const entry = setCachedSchema('https://a.test/graphql', schema, 1000);
    expect(entry.typeCount).toBe(Object.keys(schema.getTypeMap()).filter((n) => !n.startsWith('__')).length);
    expect(getCachedSchema('https://a.test/graphql')).toMatchObject({ fetchedAt: 1000, schema });
    expect(getCachedSchema('https://b.test/graphql')).toBeNull();
    expect(getCachedSchema('')).toBeNull();
    clearCachedSchema('https://a.test/graphql');
    expect(getCachedSchema('https://a.test/graphql')).toBeNull();
    expect(calls).toBe(2);
    off();
    setCachedSchema('x', schema);
    expect(calls).toBe(2);
  });
});

describe('operations and the request body', () => {
  const doc = 'query A { user(id: 1) { id } }\nmutation B { createUser(name: "x") { id } }\nsubscription C { userCreated { id } }';
  it('lists operations and finds the type of the one that runs', () => {
    expect(listOperations(doc)).toEqual([{ name: 'A', type: 'query' }, { name: 'B', type: 'mutation' }, { name: 'C', type: 'subscription' }]);
    expect(listOperations('{ user { id } }')).toEqual([{ name: '', type: 'query' }]);
    expect(listOperations('query {')).toEqual([]);
    expect(operationType(doc, 'C')).toBe('subscription');
    expect(operationType(doc, '')).toBeNull();
    expect(operationType(doc, 'Missing')).toBeNull();
    expect(operationType('subscription { userCreated { id } }')).toBe('subscription');
  });
  it('builds the JSON body', () => {
    expect(JSON.parse(buildGraphqlBody('{ a }', '{"id": 1}', 'A'))).toEqual({ query: '{ a }', variables: { id: 1 }, operationName: 'A' });
    expect(JSON.parse(buildGraphqlBody('{ a }', '  ', ''))).toEqual({ query: '{ a }', variables: {} });
    expect(() => buildGraphqlBody('{ a }', '{id: 1}')).toThrow(/GraphQL variables are not valid JSON/);
    expect(() => parseVariables('[1]')).toThrow(/must be a JSON object/);
  });
  it('prettifies, and says why it cannot', () => {
    expect(prettifyQuery('query A{user(id:1){id name}}')).toBe('query A {\n  user(id: 1) {\n    id\n    name\n  }\n}');
    expect(() => prettifyQuery('query {')).toThrow(/syntax error/);
  });
});

describe('validateQuery', () => {
  it('marks a syntax error where it is, with or without a schema', () => {
    for (const s of [schema, null]) {
      const [m, ...rest] = validateQuery(s, 'query {\n  user(id: 1) {\n    id\n  \n');
      expect(rest).toEqual([]);
      expect(m).toMatchObject({ severity: 'error', startLine: 5, startColumn: 1 });
      expect(m.message).toMatch(/Syntax Error/);
    }
    expect(validateQuery(schema, '   ')).toEqual([]);
  });
  it('marks unknown fields and wrong arguments at their position', () => {
    const markers = validateQuery(schema, '{\n  user(id: 1) {\n    nope\n  }\n  users(first: "x") { id }\n}');
    expect(markers).toHaveLength(2);
    expect(markers[0]).toMatchObject({ severity: 'error', startLine: 3, startColumn: 5, endLine: 3, endColumn: 9 });
    expect(markers[0].message).toMatch(/Cannot query field "nope" on type "User"/);
    expect(markers[1]).toMatchObject({ severity: 'error', startLine: 5, startColumn: 16, endColumn: 19 });
    expect(validateQuery(null, '{ anything { at all } }')).toEqual([]);
  });
  it('warns about deprecated fields and enum values', () => {
    const markers = validateQuery(schema, '{\n  user(id: 1) { email }\n  users(roles: [GUEST]) { id }\n}');
    expect(markers.map((m) => m.severity)).toEqual(['warning', 'warning']);
    expect(markers[0]).toMatchObject({ startLine: 2, startColumn: 17, endColumn: 22 });
    expect(markers[0].message).toMatch(/User.email is deprecated. Use contact./);
    expect(markers[1]).toMatchObject({ startLine: 3, startColumn: 17, endColumn: 22 });
  });
  it('marks a node that spans lines at its first token only', () => {
    const [m] = validateQuery(schema, 'query Q($unused: Int) {\n  user(id: 1) {\n    id\n  }\n}').filter((x) => /never used/.test(x.message));
    expect(m.startLine).toBe(1);
    expect(m.endLine).toBe(1);
  });
  it('accepts {{variables}} inside strings and explains them outside', () => {
    expect(validateQuery(schema, '{ user(id: "{{userId}}") { id } search(text: "{{a}} and {{b}}") { __typename } }')).toEqual([]);
    const [m] = validateQuery(schema, '{ user(id: {{userId}}) { id } }');
    expect(m.severity).toBe('error');
    expect(m).toMatchObject({ startLine: 1, startColumn: 12, endColumn: 22 });
    expect(m.message).toMatch(/Syntax Error.*\{\{variable\}\} can only be checked inside a string/);
  });
});

describe('completionsAt', () => {
  it('offers root keywords at the top level', () => {
    expect(labels('|')).toEqual(['query', 'mutation', 'subscription', 'fragment']);
    expect(labels('query A { user(id: 1) { id } }\nmu|')).toEqual(['query', 'mutation', 'subscription', 'fragment']);
    expect(labels('|', null)).toEqual(['query', 'mutation', 'subscription', 'fragment']);
    expect(labels('|', buildSchema('type Query { a: Int }'))).toEqual(['query', 'fragment']);
    expect(labels('query Na|')).toEqual([]);
  });
  it('offers the fields of the selection set, with detail and deprecation', () => {
    expect(labels('{ | }')).toEqual(['user', 'users', 'node', 'search', '__typename', '__schema', '__type']);
    expect(labels('query Q {\n  user(id: 1) {\n    na|\n')).toEqual(['id', 'name', 'email', 'role', 'posts', '__typename']);
    const items = complete('{ user(id: 1) { | } }');
    expect(items.find((c) => c.label === 'email')).toMatchObject({ kind: 'field', detail: 'String', deprecated: true, documentation: 'Deprecated: Use contact.', insertText: 'email' });
    expect(items.find((c) => c.label === 'posts')!.detail).toBe('(first: Int = 10, order: Order): [Post!]!');
    expect(complete('{ | }').find((c) => c.label === 'user')!.documentation).toBe('One user by id.');
    expect(labels('mutation { | }')).toEqual(['createUser', '__typename']);
    expect(labels('subscription S { | }')).toEqual(['userCreated', '__typename']);
    expect(labels('{ user(id: 1) { posts(first: 2) { author { | ')).toContain('email');
    expect(labels('{ alias: user(id: 1) { | ')).toContain('role');
    expect(labels('{ user(id: 1) @include(if: true) { | ')).toContain('role');
    expect(labels('fragment F on Post { | }')).toEqual(['id', 'title', 'author', '__typename']);
    expect(labels('{ user(id: 1) { id } | }')).toContain('users');
    expect(labels('{ | }', null)).toEqual(['__typename']);
  });
  it('offers inline fragments on interfaces and unions', () => {
    expect(labels('{ node(id: 1) { | } }')).toEqual(['id', '__typename', '... on User', '... on Post']);
    expect(labels('{ search(text: "a") { | } }')).toEqual(['__typename', '... on User', '... on Post']);
    expect(labels('{ search(text: "a") { ... on | } }')).toEqual(['User', 'Node', 'Post', 'SearchResult']);
    expect(labels('{ node(id: 1) { ... on Us| } }')).toEqual(['User', 'Node', 'Post']);
    expect(labels('{ search(text: "a") { ... on Post { | } } }')).toEqual(['id', 'title', 'author', '__typename']);
    expect(labels('{ node(id: 1) { ... { | } } }')).toEqual(['id', '__typename', '... on User', '... on Post']);
    expect(labels('fragment F on |')).toEqual(expect.arrayContaining(['User', 'Post', 'Node', 'SearchResult', 'Query']));
    expect(labels('fragment F on |')).not.toContain('Role');
    expect(labels('fragment F |')).toEqual(['on']);
  });
  it('offers fragment names after a spread', () => {
    const doc = '{ user(id: 1) { ...| } }\nfragment UserBits on User { id }\nfragment More on User { name }';
    expect(complete(doc)).toEqual([
      expect.objectContaining({ label: 'on', kind: 'keyword' }),
      expect.objectContaining({ label: 'UserBits', kind: 'fragment', detail: 'on User' }),
      expect.objectContaining({ label: 'More', kind: 'fragment', detail: 'on User' }),
    ]);
    expect(labels('{ user(id: 1) { ...Us| } }\nfragment UserBits on User { id }')).toEqual(['on', 'UserBits']);
    expect(listFragments('fragment A on User { id } fragment B on Post { id }')).toEqual([{ name: 'A', on: 'User' }, { name: 'B', on: 'Post' }]);
  });
  it('offers arguments inside the brackets, without the ones already given', () => {
    const items = complete('{ users(|');
    expect(items.map((c) => c.label)).toEqual(['filter', 'roles', 'first']);
    expect(items[0]).toMatchObject({ kind: 'argument', detail: 'UserFilter', insertText: 'filter: ' });
    expect(labels('{ users(first: 1, |')).toEqual(['filter', 'roles']);
    expect(labels('{ users(first: 1 fi|')).toEqual(['filter', 'roles']);
    expect(complete('{ user(id: 1) { posts(|').map((c) => `${c.label} ${c.detail}`)).toEqual(['first Int = 10', 'order Order']);
    expect(labels('mutation { createUser(|')).toEqual(['name', 'role']);
    expect(labels('{ user(id: 1) @include(|')).toEqual(['if']);
  });
  it('offers enum values, booleans and variables for argument values', () => {
    expect(labels('{ user(id: 1) { posts(order: |')).toEqual(['ASC', 'DESC']);
    const roles = complete('subscription { userCreated(role: |');
    expect(roles.map((c) => c.label)).toEqual(['ADMIN', 'USER', 'GUEST']);
    expect(roles[2]).toMatchObject({ kind: 'enum', deprecated: true, detail: 'Role' });
    expect(labels('{ user(id: 1, withPosts: |')).toEqual(['true', 'false']);
    expect(labels('{ users(roles: [|')).toEqual(['ADMIN', 'USER', 'GUEST']);
    expect(labels('{ users(roles: [ADMIN, U|')).toEqual(['ADMIN', 'USER', 'GUEST']);
    const withVars = complete('query Q($flag: Boolean, $id: ID!, $n: Int = 3) { user(id: $id, withPosts: |');
    expect(withVars.map((c) => c.label)).toEqual(['true', 'false', '$flag', '$id', '$n']);
    expect(withVars[2]).toMatchObject({ kind: 'variable', detail: 'Boolean', insertText: '$flag' });
    expect(labels('query Q($flag: Boolean, $id: ID!) { user(id: $|')).toEqual(['$id', '$flag']);
    expect(labels('query Q($flag: Boolean, $id: ID!) { user(id: $i|')).toEqual(['$id', '$flag']);
    expect(labels('query Q($roles: [Role!]) { users(roles: |')).toEqual(['ADMIN', 'USER', 'GUEST', '$roles']);
    expect(labels('query A($a: Int) { user(id: 1) { id } }\nquery B($b: Int) { users(first: |')).toEqual(['$b']);
  });
  it('offers input object fields inside the braces of an argument', () => {
    const items = complete('{ users(filter: { |');
    expect(items.map((c) => c.label)).toEqual(['role', 'nameContains', 'active', 'tags', 'nested']);
    expect(items[2]).toMatchObject({ kind: 'argument', detail: 'Boolean = true', insertText: 'active: ' });
    expect(labels('{ users(filter: { role: ADMIN, |')).toEqual(['nameContains', 'active', 'tags', 'nested']);
    expect(labels('{ users(filter: { role: |')).toEqual(['ADMIN', 'USER', 'GUEST']);
    expect(labels('{ users(filter: { active: |')).toEqual(['true', 'false']);
    expect(labels('{ users(filter: { nested: { nested: { role: |')).toEqual(['ADMIN', 'USER', 'GUEST']);
    expect(labels('{ users(filter: { tags: ["a"], nested: { | } }, first: 1')).toEqual(['role', 'nameContains', 'active', 'tags', 'nested']);
    expect(labels('{ users(filter: { role: ADMIN }, |')).toEqual(['roles', 'first']);
  });
  it('offers type names after "$var:" and values after its default', () => {
    const types = labels('query Q($role: |');
    expect(types).toEqual(expect.arrayContaining(['Role', 'Order', 'UserFilter', 'ID', 'String', 'Int', 'Boolean']));
    expect(types).not.toContain('User');
    expect(types).not.toContain('__Type');
    expect(labels('query Q($ids: [|')).toContain('ID');
    expect(labels('query Q($role: Ro|')).toContain('Role');
    expect(labels('query Q($role: Role = |')).toEqual(['ADMIN', 'USER', 'GUEST']);
    expect(labels('query Q($role: Role |')).toEqual([]);
    expect(labels('query Q($|')).toEqual([]);
    expect(labels('query Q($x: |', null)).toEqual(['Int', 'Float', 'String', 'Boolean', 'ID']);
  });
  it('offers directives after @', () => {
    const items = complete('{ user(id: 1) { name @| } }');
    expect(items.map((c) => c.label)).toEqual(['@include', '@skip']);
    expect(items[0]).toMatchObject({ kind: 'directive', detail: '(if: Boolean!)', insertText: '@include' });
    expect(labels('{ user(id: 1) @sk|')).toEqual(['@include', '@skip']);
    expect(labels('query Q @|')).toEqual(['@include', '@skip']);
    expect(labels('{ a @|', null)).toEqual(['@include', '@skip']);
  });
  it('offers nothing inside strings and comments, and survives broken text', () => {
    expect(labels('{ user(id: "ab|')).toEqual([]);
    expect(labels('{ search(text: "{{te|')).toEqual([]);
    expect(labels('{ user(id: 1) { id # a comment na|')).toEqual([]);
    expect(labels('{ user(id: 1) { id # a comment\n na|')).toContain('name');
    expect(labels('{ user(id: {{userId}}) { |')).toContain('name');
    expect(labels('}}}) ? |')).toEqual([]);
    expect(labels('{ nope { deeper { | } } }')).toEqual(['__typename']);
    expect(completionsAt(schema, '{ user(id: 1) { id } }', 99, 99)).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'query' })]));
  });
});

describe('hoverAt', () => {
  const doc = 'query Q($id: ID!, $r: Role) {\n  user(id: $id) @include(if: true) {\n    email\n    posts(order: DESC) { title }\n    ... on User { role }\n  }\n}';
  const hover = (needle: string, inside = 1) => {
    const offset = doc.indexOf(needle) + inside;
    const before = doc.slice(0, offset).split('\n');
    return hoverAt(schema, doc, before.length, before[before.length - 1].length + 1);
  };
  it('gives the signature and description of what is under the cursor', () => {
    expect(hover('user(')).toEqual({ signature: 'Query.user(id: ID!, withPosts: Boolean): User', description: 'One user by id.', startColumn: 3, endColumn: 7 });
    expect(hover('email')).toMatchObject({ signature: 'User.email: String', description: 'Deprecated: Use contact.' });
    expect(hover('id: $id')).toMatchObject({ signature: 'id: ID!' });
    expect(hover('$id)', 2)).toMatchObject({ signature: '$id: ID!', startColumn: 12, endColumn: 15 });
    expect(hover('DESC')).toMatchObject({ signature: 'Order.DESC' });
    expect(hover('order')).toMatchObject({ signature: 'order: Order' });
    expect(hover('User {')).toMatchObject({ signature: 'type User', description: 'A person with an account.' });
    expect(hover('Role)')).toMatchObject({ signature: 'enum Role' });
    expect(hover('include')).toMatchObject({ signature: '@include(if: Boolean!)' });
    expect(hover('title')).toMatchObject({ signature: 'Post.title: String!' });
    expect(hover('Q(', 0)).toBeNull();
    expect(hoverAt(null, doc, 2, 4)).toBeNull();
    expect(hoverAt(schema, doc, 1, 29)).toBeNull();
  });
});

describe('explorerModel and searchSchema', () => {
  const model = explorerModel(schema);
  it('describes every type as plain data', () => {
    expect(model.roots).toEqual({ query: 'Query', mutation: 'Mutation', subscription: 'Subscription' });
    expect(model.typeCount).toBe(model.types.length);
    expect(model.types.some((t) => t.name.startsWith('__'))).toBe(false);
    expect(JSON.parse(JSON.stringify(model))).toEqual(model);
    const user = model.byName.User;
    expect(user).toMatchObject({ kind: 'object', description: 'A person with an account.', interfaces: ['Node'] });
    expect(user.fields.find((f) => f.name === 'email')).toMatchObject({ type: 'String', namedType: 'String', deprecationReason: 'Use contact.', args: [] });
    expect(user.fields.find((f) => f.name === 'posts')).toMatchObject({
      type: '[Post!]!', namedType: 'Post',
      args: [{ name: 'first', type: 'Int', namedType: 'Int', defaultValue: '10', description: '', deprecationReason: null }, expect.objectContaining({ name: 'order', defaultValue: null })],
    });
    expect(model.byName.Query.fields[0]).toMatchObject({ name: 'user', description: 'One user by id.' });
    expect(model.byName.Node).toMatchObject({ kind: 'interface', possibleTypes: ['User', 'Post'] });
    expect(model.byName.SearchResult).toMatchObject({ kind: 'union', possibleTypes: ['User', 'Post'], fields: [] });
    expect(model.byName.Role).toMatchObject({ kind: 'enum', enumValues: [expect.objectContaining({ name: 'ADMIN' }), expect.objectContaining({ name: 'USER' }), { name: 'GUEST', description: '', deprecationReason: 'No guests.' }] });
    expect(model.byName.UserFilter.kind).toBe('input');
    expect(model.byName.UserFilter.inputFields.find((f) => f.name === 'active')).toMatchObject({ type: 'Boolean', defaultValue: 'true' });
    expect(model.byName.Mutation.fields[0].args[1]).toMatchObject({ name: 'role', defaultValue: 'USER' });
    expect(model.byName.ID.kind).toBe('scalar');
    expect(model.directives.map((d) => d.name)).toEqual(expect.arrayContaining(['include', 'skip', 'deprecated']));
  });
  it('searches types, fields, arguments, input fields and enum values', () => {
    const hits = searchSchema(model, 'role');
    expect(hits[0]).toEqual({ kind: 'type', type: 'Role', name: 'Role', detail: 'enum', deprecated: false });
    expect(hits).toEqual(expect.arrayContaining([
      { kind: 'field', type: 'User', name: 'role', detail: 'Role!', deprecated: false },
      { kind: 'inputField', type: 'UserFilter', name: 'role', detail: 'Role', deprecated: false },
      { kind: 'argument', type: 'Query', field: 'users', name: 'roles', detail: '[Role!]', deprecated: false },
    ]));
    expect(searchSchema(model, 'GUEST')).toEqual([{ kind: 'enumValue', type: 'Role', name: 'GUEST', detail: 'Role', deprecated: true }]);
    expect(searchSchema(model, 'EMAIL')[0]).toMatchObject({ kind: 'field', type: 'User', deprecated: true });
    expect(searchSchema(model, '  ')).toEqual([]);
    expect(searchSchema(model, 'zzz')).toEqual([]);
    expect(searchSchema(model, 'e', 3)).toHaveLength(3);
  });
});

/* A WebSocket that speaks the server side of graphql-transport-ws. */
function fakeSocket(script: { ack?: boolean; onSubscribe?: (socket: any, message: any) => void }) {
  const log = { urls: [] as string[], protocols: [] as unknown[], received: [] as any[], sockets: [] as any[] };
  class FakeSocket {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
    readyState = 0;
    onopen: ((e: unknown) => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;
    onclose: ((e: unknown) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    constructor(public url: string, public protocol: unknown) {
      log.urls.push(url); log.protocols.push(protocol); log.sockets.push(this);
      setTimeout(() => { this.readyState = 1; this.onopen?.({}); }, 0);
    }
    reply(message: unknown) { setTimeout(() => { if (this.readyState === 1) this.onmessage?.({ data: JSON.stringify(message) }); }, 0); }
    send(data: string) {
      const message = JSON.parse(data);
      log.received.push(message);
      if (message.type === 'connection_init') { if (script.ack === false) this.close(4401, 'Unauthorized'); else this.reply({ type: 'connection_ack' }); }
      if (message.type === 'subscribe') script.onSubscribe?.(this, message);
    }
    close(code = 1000, reason = '') {
      if (this.readyState === 3) return;
      this.readyState = 3;
      setTimeout(() => this.onclose?.({ code, reason, wasClean: true }), 0);
    }
  }
  return { FakeSocket, log };
}
const until = async (test: () => boolean, ms = 2000) => { const end = Date.now() + ms; while (!test()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 5)); } };

describe('subscribe', () => {
  it('derives the WebSocket address', () => {
    expect(toWsUrl('http://localhost:4000/graphql')).toBe('ws://localhost:4000/graphql');
    expect(toWsUrl('https://api.test/graphql?x=1')).toBe('wss://api.test/graphql?x=1');
    expect(toWsUrl('wss://api.test/graphql')).toBe('wss://api.test/graphql');
    expect(() => toWsUrl('api.test/graphql')).toThrow(/needs an endpoint that starts with/);
  });
  it('connects with connection parameters, reports each message and completes', async () => {
    const { FakeSocket, log } = fakeSocket({
      onSubscribe: (socket, m) => {
        socket.reply({ id: m.id, type: 'next', payload: { data: { userCreated: { id: '1' } } } });
        socket.reply({ id: m.id, type: 'next', payload: { data: { userCreated: { id: '2' } } } });
        socket.reply({ id: m.id, type: 'complete' });
      },
    });
    const events: SubscriptionEvent[] = [];
    subscribe({
      url: 'https://api.test/graphql', query: 'subscription S($role: Role) { userCreated(role: $role) { id } }', variables: { role: 'ADMIN' }, operationName: 'S',
      connectionParams: { Authorization: 'Bearer abc' }, onEvent: (e) => events.push(e), webSocketImpl: FakeSocket,
    });
    await until(() => events.some((e) => e.type === 'closed'));
    expect(log.urls).toEqual(['wss://api.test/graphql']);
    expect(log.protocols).toEqual(['graphql-transport-ws']);
    expect(log.received[0]).toEqual({ type: 'connection_init', payload: { Authorization: 'Bearer abc' } });
    expect(log.received[1]).toMatchObject({ type: 'subscribe', payload: { query: expect.stringContaining('userCreated'), variables: { role: 'ADMIN' }, operationName: 'S' } });
    expect(events.map((e) => e.type)).toEqual(['connecting', 'connected', 'next', 'next', 'complete', 'closed']);
    expect(events[0].data).toEqual({ url: 'wss://api.test/graphql' });
    expect(events[2].data).toEqual({ data: { userCreated: { id: '1' } } });
    expect(events.every((e) => typeof e.at === 'number' && e.at > 0)).toBe(true);
  });
  it('stops on request: tells the server and closes the socket', async () => {
    const { FakeSocket, log } = fakeSocket({ onSubscribe: (socket, m) => socket.reply({ id: m.id, type: 'next', payload: { data: { userCreated: { id: '1' } } } }) });
    const events: SubscriptionEvent[] = [];
    const run = subscribe({ url: 'ws://localhost:4000/graphql', query: 'subscription { userCreated { id } }', onEvent: (e) => events.push(e), webSocketImpl: FakeSocket, connectionParams: async () => ({ token: 't' }) });
    await until(() => events.some((e) => e.type === 'next'));
    run.stop();
    await until(() => events.some((e) => e.type === 'closed'));
    expect(log.received[0]).toEqual({ type: 'connection_init', payload: { token: 't' } });
    expect(log.received[1].payload).toEqual({ query: 'subscription { userCreated { id } }' });
    expect(log.received.at(-1)).toMatchObject({ type: 'complete' });
    expect(events.map((e) => e.type)).toEqual(['connecting', 'connected', 'next', 'complete', 'closed']);
    expect(log.sockets[0].readyState).toBe(3);
    run.stop();
  });
  it('reports a refused connection and GraphQL errors as error events', async () => {
    const refused = fakeSocket({ ack: false });
    const events: SubscriptionEvent[] = [];
    subscribe({ url: 'http://localhost:4000/graphql', query: 'subscription { userCreated { id } }', onEvent: (e) => events.push(e), webSocketImpl: refused.FakeSocket });
    await until(() => events.some((e) => e.type === 'error'));
    const error = events.find((e) => e.type === 'error')!;
    expect(error.data).toMatchObject({ code: 4401, reason: 'Unauthorized', message: 'The server closed the connection (4401: Unauthorized).' });
    expect(events.some((e) => e.type === 'connected')).toBe(false);
    expect(refused.log.sockets).toHaveLength(1);

    const failing = fakeSocket({ onSubscribe: (socket, m) => socket.reply({ id: m.id, type: 'error', payload: [{ message: 'Not allowed' }] }) });
    const more: SubscriptionEvent[] = [];
    subscribe({ url: 'http://localhost:4000/graphql', query: 'subscription { userCreated { id } }', onEvent: (e) => more.push(e), webSocketImpl: failing.FakeSocket });
    await until(() => more.some((e) => e.type === 'closed'));
    expect(more.find((e) => e.type === 'error')!.data).toEqual({ message: 'Not allowed', errors: [{ message: 'Not allowed' }] });
  });
});
