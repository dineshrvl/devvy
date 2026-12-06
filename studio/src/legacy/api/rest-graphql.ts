/**
 * REST API Tester: GraphQL. Schema introspection and cache, validation, completion, hover,
 * the schema explorer's model, the request body and subscriptions. No React in here.
 *
 * Lines and columns are 1-based everywhere, the same as Monaco.
 *
 * Templates: `{{name}}` inside a string literal is just text, so validation and completion ignore
 * it. `{{name}}` outside a string (for example `user(id: {{id}})`) is not GraphQL: validation
 * reports it as a syntax error, even though the request may be valid once the value is filled in.
 */
import {
  GraphQLError, Lexer, NoDeprecatedCustomRule, Source, TokenKind,
  buildClientSchema, getIntrospectionQuery, getLocation, getNamedType, getNullableType,
  isAbstractType, isCompositeType, isEnumType, isInputObjectType, isInputType, isInterfaceType, isListType,
  isObjectType, isScalarType, isUnionType, parse, parseType, print, printSchema, specifiedDirectives, typeFromAST,
  validate, valueToLiteral,
  type GraphQLArgument, type GraphQLDirective, type GraphQLField, type GraphQLInputField, type GraphQLInputType,
  type GraphQLNamedType, type GraphQLSchema, type GraphQLType, type Token,
} from 'graphql';
import { createClient } from 'graphql-ws';

/* ----------------------------------------------------------------------------------------- */
/* Introspection and the schema cache                                                         */
/* ----------------------------------------------------------------------------------------- */

/**
 * The JSON body of the introspection POST. The default asks only for what every server
 * supports; `full` also asks for deprecated arguments and input fields, `specifiedByURL` and
 * `@oneOf`, which older servers reject.
 */
export function introspectionRequestBody(options: { full?: boolean } = {}): string {
  const query = getIntrospectionQuery(options.full
    ? { descriptions: true, inputValueDeprecation: true, specifiedByUrl: true, directiveIsRepeatable: true, schemaDescription: true, oneOf: true }
    : { descriptions: true });
  return JSON.stringify({ query, operationName: 'IntrospectionQuery' });
}

/** Build a schema from an introspection response: `{ data: { __schema } }`, `{ __schema }` or its JSON text. */
export function schemaFromIntrospection(json: unknown): GraphQLSchema {
  let value: any = json;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { throw new Error('The server did not answer with JSON, so this is probably not a GraphQL endpoint.'); }
  }
  if (!value || typeof value !== 'object') throw new Error('The server sent no introspection result.');
  const data = value.data && typeof value.data === 'object' ? value.data : value;
  if (!data.__schema) {
    const first = Array.isArray(value.errors) && value.errors.length ? String(value.errors[0]?.message ?? value.errors[0]) : '';
    if (first) throw new Error(`The server refused the introspection query: ${first}. Introspection may be switched off on this server.`);
    throw new Error('The response has no "__schema", so it is not an introspection result. Check the endpoint URL; introspection may be switched off on this server.');
  }
  try { return buildClientSchema(data); }
  catch (e) { throw new Error(`The introspection result could not be read: ${(e as Error).message}`); }
}

export function schemaToSDL(schema: GraphQLSchema): string { return printSchema(schema); }

export interface CachedSchema { schema: GraphQLSchema; fetchedAt: number; typeCount: number }
const schemaCache = new Map<string, CachedSchema>();
const cacheListeners = new Set<() => void>();
const cacheChanged = () => cacheListeners.forEach((fn) => { try { fn(); } catch { /* a listener must not break the others */ } });

/** Types a user would count: everything except the introspection types (`__Type` and friends). */
export const countTypes = (schema: GraphQLSchema) => Object.keys(schema.getTypeMap()).filter((n) => !n.startsWith('__')).length;

/** Schemas are kept in memory only, one per resolved endpoint URL, until the app closes. */
export function getCachedSchema(endpoint: string): CachedSchema | null { return (endpoint && schemaCache.get(endpoint)) || null; }
export function setCachedSchema(endpoint: string, schema: GraphQLSchema, fetchedAt = Date.now()): CachedSchema {
  const entry = { schema, fetchedAt, typeCount: countTypes(schema) };
  schemaCache.set(endpoint, entry);
  cacheChanged();
  return entry;
}
/** Forget one endpoint's schema, or every schema when no endpoint is given. */
export function clearCachedSchema(endpoint?: string): void {
  if (endpoint === undefined) schemaCache.clear(); else schemaCache.delete(endpoint);
  cacheChanged();
}
/** Be told when any cached schema changes. Returns the function that stops it. */
export function onSchemaCacheChange(listener: () => void): () => void { cacheListeners.add(listener); return () => { cacheListeners.delete(listener); }; }

/* ----------------------------------------------------------------------------------------- */
/* Operations, body, prettify                                                                 */
/* ----------------------------------------------------------------------------------------- */

export type OperationType = 'query' | 'mutation' | 'subscription';
export interface OperationInfo { name: string; type: OperationType }

/** The operations in a document, in order. An anonymous operation has the name ''. A document that does not parse gives []. */
export function listOperations(query: string): OperationInfo[] {
  try {
    const out: OperationInfo[] = [];
    for (const d of parse(query, { noLocation: true }).definitions) if (d.kind === 'OperationDefinition') out.push({ name: d.name?.value ?? '', type: d.operation as OperationType });
    return out;
  } catch { return []; }
}

/** The type of the operation that would run: the named one, or the only one when no name is given. Otherwise null. */
export function operationType(query: string, operationName?: string): OperationType | null {
  const ops = listOperations(query);
  if (operationName) return ops.find((o) => o.name === operationName)?.type ?? null;
  return ops.length === 1 ? ops[0].type : null;
}

/** The JSON body of a GraphQL POST. Empty variables text means no variables. */
export function buildGraphqlBody(query: string, variablesText: string, operationName?: string): string {
  const body: { query: string; variables: unknown; operationName?: string } = { query, variables: parseVariables(variablesText) };
  if (operationName) body.operationName = operationName;
  return JSON.stringify(body);
}

/** Variables text to an object. Throws a plain message when it is not a JSON object. */
export function parseVariables(variablesText: string): Record<string, unknown> {
  const raw = (variablesText ?? '').trim();
  if (!raw) return {};
  let value: unknown;
  try { value = JSON.parse(raw); } catch (e) { throw new Error(`GraphQL variables are not valid JSON: ${(e as Error).message}`); }
  if (value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('GraphQL variables must be a JSON object, for example { "id": 1 }.');
  return value as Record<string, unknown>;
}

/** Reformat a document. Comments are not kept. Throws the syntax error's message when it does not parse. */
export function prettifyQuery(query: string): string {
  try { return print(parse(query)); }
  catch (e) { throw new Error(`The query has a syntax error, so it cannot be reformatted: ${(e as Error).message}`); }
}

/* ----------------------------------------------------------------------------------------- */
/* Validation                                                                                 */
/* ----------------------------------------------------------------------------------------- */

export interface QueryMarker { message: string; startLine: number; startColumn: number; endLine: number; endColumn: number; severity: 'error' | 'warning' }

function markerOf(error: GraphQLError, source: Source, severity: QueryMarker['severity'], message = error.message): QueryMarker {
  const loc = error.nodes?.[0]?.loc;
  if (loc) {
    const start = getLocation(source, loc.start);
    let end = getLocation(source, loc.end);
    // A node that spans lines (a whole operation, say) is marked at its first token only.
    if (end.line !== start.line) end = getLocation(source, loc.startToken.end);
    return { message, severity, startLine: start.line, startColumn: start.column, endLine: end.line, endColumn: Math.max(end.column, start.column + 1) };
  }
  const at = error.locations?.[0] ?? { line: 1, column: 1 };
  // A syntax error has a position only: mark the word (or the one character) that starts there.
  const lineText = source.body.split(/\r\n|\n|\r/)[at.line - 1] ?? '';
  const word = /^[_A-Za-z0-9$@]+/.exec(lineText.slice(at.column - 1))?.[0] ?? '';
  return { message, severity, startLine: at.line, startColumn: at.column, endLine: at.line, endColumn: at.column + Math.max(1, word.length) };
}

/**
 * Markers for the editor: the syntax error if the document does not parse; otherwise, with a
 * schema, every validation error plus a warning for each deprecated field, argument or enum
 * value used. Without a schema only syntax is checked. An empty document has no markers.
 */
export function validateQuery(schema: GraphQLSchema | null | undefined, query: string): QueryMarker[] {
  if (!query || !query.trim()) return [];
  const source = new Source(query);
  let doc;
  try { doc = parse(source); }
  catch (e) {
    if (!(e instanceof GraphQLError)) return [{ message: String((e as Error)?.message ?? e), severity: 'error', startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 }];
    const at = e.locations?.[0];
    const marker = markerOf(e, source, 'error');
    // The parser stops somewhere inside a {{variable}} that is not in a string: mark the whole of it and say why.
    const lineText = at ? query.split(/\r\n|\n|\r/)[at.line - 1] ?? '' : '';
    const template = /\{\{\s*[\w.$-]+\s*\}\}/g;
    for (let m = template.exec(lineText); at && m; m = template.exec(lineText)) {
      if (at.column - 1 < m.index || at.column - 1 > m.index + m[0].length) continue;
      marker.startColumn = m.index + 1; marker.endColumn = m.index + m[0].length + 1;
      marker.message += ' A {{variable}} can only be checked inside a string; use a GraphQL variable ($name) and put the {{variable}} in the Variables JSON.';
      break;
    }
    return [marker];
  }
  if (!schema) return [];
  const out: QueryMarker[] = [];
  try {
    for (const e of validate(schema, doc)) out.push(markerOf(e, source, 'error'));
    for (const e of validate(schema, doc, [NoDeprecatedCustomRule])) out.push(markerOf(e, source, 'warning'));
  } catch (e) {
    out.push({ message: `The schema could not be used to check this query: ${(e as Error).message}`, severity: 'warning', startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 });
  }
  return out;
}

/* ----------------------------------------------------------------------------------------- */
/* Where the cursor is                                                                        */
/* ----------------------------------------------------------------------------------------- */

type InputDef = GraphQLArgument | GraphQLInputField;
interface DeclaredVariable { name: string; type: string }

type Frame =
  | { k: 'doc'; state: 'idle' | 'op' | 'fragment'; stage: number; root: GraphQLNamedType | null; fragType: GraphQLNamedType | null }
  | { k: 'sel'; type: GraphQLNamedType | null; next: GraphQLNamedType | null; spread: 0 | 1 | 2 }
  | { k: 'args' | 'obj'; defs: readonly InputDef[]; used: string[]; pending: string | null; expect: boolean; vtype: GraphQLInputType | null }
  | { k: 'list'; vtype: GraphQLInputType | null }
  | { k: 'vars'; stage: 'name' | 'colon' | 'type' | 'default' | 'after'; typeText: string; current: DeclaredVariable | null };

type Context =
  | { kind: 'none' }
  | { kind: 'keyword'; only?: string[] }
  | { kind: 'field'; parent: GraphQLNamedType | null; isQueryRoot: boolean }
  | { kind: 'argument' | 'inputField'; defs: readonly InputDef[]; used: string[] }
  | { kind: 'value'; type: GraphQLInputType | null; allowVariables: boolean }
  | { kind: 'variable'; type: GraphQLInputType | null }
  | { kind: 'typeCondition'; parent: GraphQLNamedType | null }
  | { kind: 'inputTypeName' }
  | { kind: 'directive' }
  | { kind: 'spread'; parent: GraphQLNamedType | null };

interface Located { context: Context; variables: DeclaredVariable[]; sigil: '' | '$' | '@'; word: string }

const WORD_BEFORE = /([$@]?)([_A-Za-z][_0-9A-Za-z]*)?$/;

function offsetAt(text: string, line: number, column: number): number {
  let offset = 0;
  for (let l = 1; l < line; l++) {
    const nl = text.indexOf('\n', offset);
    if (nl < 0) return text.length;
    offset = nl + 1;
  }
  const lineEnd = text.indexOf('\n', offset);
  return Math.min(offset + Math.max(0, column - 1), lineEnd < 0 ? text.length : lineEnd);
}

const elementOf = (t: GraphQLInputType | null): GraphQLInputType | null => {
  const inner = t ? getNullableType(t) : null;
  return inner && isListType(inner) ? (inner.ofType as GraphQLInputType) : null;
};
const inputFieldsOf = (t: GraphQLInputType | null): readonly InputDef[] => {
  const named = t ? getNamedType(t) : null;
  return named && isInputObjectType(named) ? Object.values(named.getFields()) : [];
};
function fieldOf(schema: GraphQLSchema | null, parent: GraphQLNamedType | null, name: string): GraphQLField<any, any> | null {
  if (!schema || !parent) return null;
  if (isObjectType(parent) || isInterfaceType(parent)) {
    const own = parent.getFields()[name];
    if (own) return own;
  }
  // __typename on any composite type, __schema and __type on the query root.
  try { return (schema.getField(parent as any, name) as GraphQLField<any, any> | undefined) ?? null; } catch { return null; }
}
function typeFromText(schema: GraphQLSchema | null, text: string): GraphQLInputType | null {
  if (!schema || !text) return null;
  try { const t = typeFromAST(schema, parseType(text)); return t && isInputType(t) ? t : null; } catch { return null; }
}

/** Walk the tokens before the cursor and say what kind of thing belongs at the cursor. */
function locate(schema: GraphQLSchema | null, before: string): Located {
  const m = WORD_BEFORE.exec(before)!;
  const sigil = (m[1] ?? '') as Located['sigil'];
  const word = m[2] ?? '';
  const text = before.slice(0, before.length - m[0].length);
  const none: Located = { context: { kind: 'none' }, variables: [], sigil, word };

  const tokens: Token[] = [];
  try {
    const lexer = new Lexer(new Source(text));
    for (;;) {
      const t = lexer.advance();
      if (t.kind === TokenKind.EOF) {
        // Inside a comment that runs up to the cursor: nothing to offer.
        if (t.prev?.kind === TokenKind.COMMENT && t.prev.end >= text.length) return none;
        break;
      }
      tokens.push(t);
    }
  } catch { return none; } // an unfinished string (the cursor is inside it) or a character GraphQL does not have

  const doc: Frame = { k: 'doc', state: 'idle', stage: 0, root: null, fragType: null };
  const stack: Frame[] = [doc];
  let variables: DeclaredVariable[] = [];
  let callable: readonly GraphQLArgument[] | null = null;
  let afterAt = false;
  let afterDollar = false;
  const queryType = schema?.getQueryType() ?? null;
  const valueFrame = (type: GraphQLInputType | null, defs: readonly InputDef[] = inputFieldsOf(type)): Frame => ({ k: 'obj', defs, used: [], pending: null, expect: false, vtype: null });

  for (const tok of tokens) {
    const top = stack[stack.length - 1];
    const prevCallable = callable; callable = null;
    const wasAt = afterAt; afterAt = false;
    const wasDollar = afterDollar; afterDollar = false;
    const kind = tok.kind;
    const name = kind === TokenKind.NAME ? tok.value : '';

    if (kind === TokenKind.AT && (top.k === 'doc' || top.k === 'sel' || top.k === 'vars')) { afterAt = true; continue; }
    if (wasAt && kind === TokenKind.NAME) { callable = schema?.getDirective(name)?.args ?? []; continue; }
    if (prevCallable && kind === TokenKind.PAREN_L && top.k !== 'args' && top.k !== 'obj' && top.k !== 'list') {
      stack.push({ k: 'args', defs: prevCallable, used: [], pending: null, expect: false, vtype: null });
      continue;
    }

    switch (top.k) {
      case 'doc': {
        if (top.state === 'idle') {
          if (kind === TokenKind.BRACE_L) { variables = []; stack.push({ k: 'sel', type: queryType, next: null, spread: 0 }); }
          else if (name === 'query' || name === 'mutation' || name === 'subscription') {
            top.state = 'op'; variables = [];
            top.root = (name === 'query' ? queryType : name === 'mutation' ? schema?.getMutationType() : schema?.getSubscriptionType()) ?? null;
          } else if (name === 'fragment') { top.state = 'fragment'; top.stage = 0; top.fragType = null; }
        } else if (top.state === 'op') {
          if (kind === TokenKind.PAREN_L) stack.push({ k: 'vars', stage: 'name', typeText: '', current: null });
          else if (kind === TokenKind.BRACE_L) { top.state = 'idle'; stack.push({ k: 'sel', type: top.root, next: null, spread: 0 }); }
        } else {
          if (kind === TokenKind.BRACE_L) { top.state = 'idle'; stack.push({ k: 'sel', type: top.fragType, next: null, spread: 0 }); }
          else if (kind === TokenKind.NAME) {
            if (top.stage === 0) top.stage = 1;
            else if (top.stage === 1 && name === 'on') top.stage = 2;
            else if (top.stage === 2) { top.fragType = schema?.getType(name) ?? null; top.stage = 3; }
          }
        }
        break;
      }
      case 'sel': {
        if (kind === TokenKind.BRACE_R) stack.pop();
        else if (kind === TokenKind.BRACE_L) { const type = top.next; top.next = null; top.spread = 0; stack.push({ k: 'sel', type, next: null, spread: 0 }); }
        else if (kind === TokenKind.SPREAD) { top.spread = 1; top.next = top.type; }
        else if (kind === TokenKind.PAREN_L) stack.push({ k: 'args', defs: [], used: [], pending: null, expect: false, vtype: null });
        else if (kind === TokenKind.NAME) {
          if (top.spread === 1) { if (name === 'on') top.spread = 2; else { top.spread = 0; top.next = null; } }
          else if (top.spread === 2) { top.next = schema?.getType(name) ?? null; top.spread = 0; }
          else {
            const field = fieldOf(schema, top.type, name);
            top.next = field ? getNamedType(field.type) : null;
            callable = field?.args ?? [];
          }
        }
        break;
      }
      case 'args':
      case 'obj': {
        const closer = top.k === 'args' ? TokenKind.PAREN_R : TokenKind.BRACE_R;
        if (kind === closer) { stack.pop(); break; }
        if (!top.expect) {
          if (kind === TokenKind.NAME) top.pending = name;
          else if (kind === TokenKind.COLON && top.pending) {
            top.vtype = top.defs.find((d) => d.name === top.pending)?.type ?? null;
            top.used.push(top.pending); top.pending = null; top.expect = true;
          }
          break;
        }
        if (kind === TokenKind.DOLLAR) { afterDollar = true; break; }
        const vtype = top.vtype;
        top.expect = false; top.vtype = null;
        if (kind === TokenKind.BRACKET_L) stack.push({ k: 'list', vtype: elementOf(vtype) });
        else if (kind === TokenKind.BRACE_L) stack.push(valueFrame(vtype));
        else if (wasDollar) { /* the variable's name: the value is complete */ }
        break;
      }
      case 'list': {
        if (kind === TokenKind.BRACKET_R) stack.pop();
        else if (kind === TokenKind.BRACKET_L) stack.push({ k: 'list', vtype: elementOf(top.vtype) });
        else if (kind === TokenKind.BRACE_L) stack.push(valueFrame(top.vtype));
        else if (kind === TokenKind.DOLLAR) afterDollar = true;
        break;
      }
      case 'vars': {
        if (kind === TokenKind.PAREN_R) { stack.pop(); break; }
        if (kind === TokenKind.DOLLAR) { top.stage = 'name'; afterDollar = true; break; }
        if (wasDollar && kind === TokenKind.NAME) { top.current = { name, type: '' }; variables.push(top.current); top.typeText = ''; top.stage = 'colon'; break; }
        if (top.stage === 'colon' && kind === TokenKind.COLON) { top.stage = 'type'; break; }
        if (top.stage === 'type' || top.stage === 'after') {
          if (kind === TokenKind.EQUALS) { top.stage = 'default'; break; }
          const piece = kind === TokenKind.NAME ? name : kind === TokenKind.BRACKET_L ? '[' : kind === TokenKind.BRACKET_R ? ']' : kind === TokenKind.BANG ? '!' : '';
          if (piece) { top.typeText += piece; if (top.current) top.current.type = top.typeText; if (kind === TokenKind.NAME) top.stage = 'after'; }
          break;
        }
        if (top.stage === 'default') {
          const vtype = typeFromText(schema, top.typeText);
          top.stage = 'after';
          if (kind === TokenKind.BRACKET_L) stack.push({ k: 'list', vtype: elementOf(vtype) });
          else if (kind === TokenKind.BRACE_L) stack.push(valueFrame(vtype));
        }
        break;
      }
    }
  }

  const top = stack[stack.length - 1];
  const done = (context: Context): Located => ({ context, variables, sigil, word });
  const wantsValue = (top.k === 'args' || top.k === 'obj') ? top.expect : top.k === 'list';
  const valueType = top.k === 'args' || top.k === 'obj' || top.k === 'list' ? top.vtype : null;

  if (sigil === '@') return done(top.k === 'doc' || top.k === 'sel' || top.k === 'vars' ? { kind: 'directive' } : { kind: 'none' });
  if (sigil === '$') return done(wantsValue ? { kind: 'variable', type: valueType } : { kind: 'none' });
  // Straight after "@name" or "$name" with a space typed: the walk is mid-token, so offer what the frame offers.
  switch (top.k) {
    case 'doc':
      if (top.state === 'idle') return done({ kind: 'keyword' });
      if (top.state === 'fragment' && top.stage === 1) return done({ kind: 'keyword', only: ['on'] });
      if (top.state === 'fragment' && top.stage === 2) return done({ kind: 'typeCondition', parent: null });
      return done({ kind: 'none' });
    case 'sel':
      if (top.spread === 1) return done({ kind: 'spread', parent: top.type });
      if (top.spread === 2) return done({ kind: 'typeCondition', parent: top.type });
      return done({ kind: 'field', parent: top.type, isQueryRoot: !!top.type && top.type === queryType });
    case 'args':
    case 'obj':
      if (top.expect) return done({ kind: 'value', type: top.vtype, allowVariables: true });
      if (top.pending) return done({ kind: 'none' }); // a name is typed and its colon is not: nothing sensible to add
      return done({ kind: top.k === 'args' ? 'argument' : 'inputField', defs: top.defs, used: top.used });
    case 'list':
      return done({ kind: 'value', type: top.vtype, allowVariables: true });
    case 'vars':
      if (top.stage === 'type') return done({ kind: 'inputTypeName' });
      if (top.stage === 'default') return done({ kind: 'value', type: typeFromText(schema, top.typeText), allowVariables: false });
      return done({ kind: 'none' });
  }
}

/* ----------------------------------------------------------------------------------------- */
/* Completion                                                                                 */
/* ----------------------------------------------------------------------------------------- */

export type CompletionKind = 'field' | 'argument' | 'type' | 'enum' | 'directive' | 'variable' | 'keyword' | 'fragment';
export interface Completion { label: string; kind: CompletionKind; detail: string; documentation: string; deprecated: boolean; insertText: string }

const item = (label: string, kind: CompletionKind, detail = '', documentation = '', deprecated = false, insertText = label): Completion =>
  ({ label, kind, detail, documentation: documentation ?? '', deprecated, insertText });
const describe = (description?: string | null, deprecationReason?: string | null) =>
  [description ?? '', deprecationReason != null ? `Deprecated: ${deprecationReason}` : ''].filter(Boolean).join('\n\n');
const KIND_WORD = (t: GraphQLNamedType) => (isObjectType(t) ? 'type' : isInterfaceType(t) ? 'interface' : isUnionType(t) ? 'union' : isEnumType(t) ? 'enum' : isInputObjectType(t) ? 'input' : 'scalar');
const visibleTypes = (schema: GraphQLSchema) => Object.values(schema.getTypeMap()).filter((t) => !t.name.startsWith('__'));
const EXECUTABLE = new Set(['QUERY', 'MUTATION', 'SUBSCRIPTION', 'FIELD', 'FRAGMENT_DEFINITION', 'FRAGMENT_SPREAD', 'INLINE_FRAGMENT', 'VARIABLE_DEFINITION']);
const executableDirectives = (schema: GraphQLSchema | null): readonly GraphQLDirective[] =>
  (schema ? schema.getDirectives() : specifiedDirectives).filter((d) => d.locations.some((l) => EXECUTABLE.has(String(l))));

function defaultText(def: InputDef): string | null {
  try {
    const d = (def as any).default as { value?: unknown; literal?: any } | undefined;
    if (d?.literal) return print(d.literal);
    const value = d && 'value' in d ? d.value : (def as any).defaultValue;
    if (value === undefined) return null;
    const literal = valueToLiteral(value, def.type);
    return literal ? print(literal) : JSON.stringify(value);
  } catch { return null; }
}
const inputSignature = (d: InputDef) => { const dv = defaultText(d); return `${d.name}: ${String(d.type)}${dv != null ? ` = ${dv}` : ''}`; };
const argsSignature = (args: readonly GraphQLArgument[]) => (args.length ? `(${args.map(inputSignature).join(', ')})` : '');

/** Names of the fragments a document defines, with the type each is on. Works on a document that does not parse. */
export function listFragments(query: string): { name: string; on: string }[] {
  const out: { name: string; on: string }[] = [];
  const re = /(?:^|[\s}])fragment\s+([_A-Za-z][_0-9A-Za-z]*)\s+on\s+([_A-Za-z][_0-9A-Za-z]*)/g;
  for (let m = re.exec(query); m; m = re.exec(query)) if (m[1] !== 'on' && !out.some((f) => f.name === m![1])) out.push({ name: m[1], on: m[2] });
  return out;
}

function typeConditions(schema: GraphQLSchema | null, parent: GraphQLNamedType | null): GraphQLNamedType[] {
  if (!schema) return [];
  if (!parent || !isCompositeType(parent)) return visibleTypes(schema).filter(isCompositeType);
  const out = new Map<string, GraphQLNamedType>();
  if (isAbstractType(parent)) {
    for (const t of schema.getPossibleTypes(parent)) { out.set(t.name, t); for (const i of t.getInterfaces()) out.set(i.name, i); }
    out.set(parent.name, parent);
  } else {
    out.set(parent.name, parent);
    for (const i of parent.getInterfaces()) out.set(i.name, i);
  }
  return [...out.values()];
}

function valueCompletions(type: GraphQLInputType | null, variables: DeclaredVariable[], allowVariables: boolean): Completion[] {
  const out: Completion[] = [];
  const named = type ? getNamedType(type) : null;
  if (named && isEnumType(named)) for (const v of named.getValues()) out.push(item(v.name, 'enum', named.name, describe(v.description, v.deprecationReason), v.deprecationReason != null));
  if (named?.name === 'Boolean') out.push(item('true', 'keyword', 'Boolean'), item('false', 'keyword', 'Boolean'));
  if (allowVariables) {
    const wanted = type ? String(getNullableType(type)) : '';
    const fits = (v: DeclaredVariable) => !!wanted && v.type.replace(/!$/, '') === wanted;
    for (const v of [...variables.filter(fits), ...variables.filter((x) => !fits(x))]) out.push(item(`$${v.name}`, 'variable', v.type));
  }
  return out;
}

/**
 * What can be typed at a position (1-based line and column). The document does not have to
 * parse: only the text before the cursor is read. `insertText` is the whole token, including
 * the `$` of a variable and the `@` of a directive, so replace the word before the cursor
 * together with that character. Nothing is filtered by what is already typed.
 */
export function completionsAt(schema: GraphQLSchema | null | undefined, query: string, line: number, column: number): Completion[] {
  const s = schema ?? null;
  const { context: c, variables } = locate(s, query.slice(0, offsetAt(query, line, column)));
  switch (c.kind) {
    case 'none': return [];
    case 'keyword': {
      if (c.only) return c.only.map((k) => item(k, 'keyword'));
      const out = [item('query', 'keyword', s?.getQueryType()?.name ?? '')];
      if (!s || s.getMutationType()) out.push(item('mutation', 'keyword', s?.getMutationType()?.name ?? ''));
      if (!s || s.getSubscriptionType()) out.push(item('subscription', 'keyword', s?.getSubscriptionType()?.name ?? ''));
      out.push(item('fragment', 'keyword'));
      return out;
    }
    case 'field': {
      const out: Completion[] = [];
      const parent = c.parent;
      if (parent && (isObjectType(parent) || isInterfaceType(parent))) {
        for (const f of Object.values(parent.getFields())) out.push(item(f.name, 'field', `${argsSignature(f.args)}: ${String(f.type)}`.replace(/^: /, ''), describe(f.description, f.deprecationReason), f.deprecationReason != null));
      }
      out.push(item('__typename', 'field', 'String!', 'The name of the object type at this point of the result.'));
      if (c.isQueryRoot) out.push(item('__schema', 'field', '__Schema!', 'Introspection: the whole schema.'), item('__type', 'field', '(name: String!): __Type', 'Introspection: one type by name.'));
      if (s && parent && isAbstractType(parent)) for (const t of s.getPossibleTypes(parent)) out.push(item(`... on ${t.name}`, 'type', KIND_WORD(t), t.description ?? ''));
      return out;
    }
    case 'argument':
    case 'inputField':
      return c.defs.filter((d) => !c.used.includes(d.name)).map((d) => {
        const dv = defaultText(d);
        return item(d.name, 'argument', `${String(d.type)}${dv != null ? ` = ${dv}` : ''}`, describe(d.description, d.deprecationReason), d.deprecationReason != null, `${d.name}: `);
      });
    case 'value': return valueCompletions(c.type, variables, c.allowVariables);
    case 'variable': return valueCompletions(c.type, variables, true).filter((v) => v.kind === 'variable');
    case 'typeCondition': return typeConditions(s, c.parent).map((t) => item(t.name, 'type', KIND_WORD(t), t.description ?? ''));
    case 'inputTypeName': return s ? visibleTypes(s).filter((t) => isScalarType(t) || isEnumType(t) || isInputObjectType(t)).map((t) => item(t.name, 'type', KIND_WORD(t), t.description ?? ''))
      : ['Int', 'Float', 'String', 'Boolean', 'ID'].map((n) => item(n, 'type', 'scalar'));
    case 'directive': return executableDirectives(s).map((d) => item(`@${d.name}`, 'directive', argsSignature(d.args), d.description ?? ''));
    case 'spread': return [item('on', 'keyword', 'inline fragment'), ...listFragments(query).map((f) => item(f.name, 'fragment', `on ${f.on}`))];
  }
}

/* ----------------------------------------------------------------------------------------- */
/* Hover                                                                                      */
/* ----------------------------------------------------------------------------------------- */

export interface HoverInfo { signature: string; description: string; startColumn: number; endColumn: number }

/** The signature and description of the name under a position, or null when there is nothing to say. */
export function hoverAt(schema: GraphQLSchema | null | undefined, query: string, line: number, column: number): HoverInfo | null {
  if (!schema) return null;
  const lineStart = offsetAt(query, line, 1);
  const lineEnd = query.indexOf('\n', lineStart) < 0 ? query.length : query.indexOf('\n', lineStart);
  const text = query.slice(lineStart, lineEnd);
  let start = Math.min(Math.max(0, column - 1), text.length);
  let end = start;
  while (start > 0 && /[_0-9A-Za-z]/.test(text[start - 1])) start--;
  while (end < text.length && /[_0-9A-Za-z]/.test(text[end])) end++;
  if (start === end) return null;
  const { context: c, variables, word, sigil } = locate(schema, query.slice(0, lineStart + end));
  if (!word) return null;
  const hit = (signature: string, description?: string | null, reason?: string | null): HoverInfo =>
    ({ signature, description: describe(description, reason), startColumn: start + 1 - sigil.length, endColumn: end + 1 });
  const typeHit = (t?: GraphQLNamedType | null) => (t ? hit(`${KIND_WORD(t)} ${t.name}`, t.description) : null);
  switch (c.kind) {
    case 'field': {
      const f = fieldOf(schema, c.parent, word);
      return f && c.parent ? hit(`${c.parent.name}.${f.name}${argsSignature(f.args)}: ${String(f.type)}`, f.description, f.deprecationReason) : null;
    }
    case 'argument':
    case 'inputField': {
      const d = c.defs.find((x) => x.name === word);
      return d ? hit(inputSignature(d), d.description, d.deprecationReason) : null;
    }
    case 'value': {
      const named = c.type ? getNamedType(c.type) : null;
      const v = named && isEnumType(named) ? named.getValue(word) : null;
      return v && named ? hit(`${named.name}.${v.name}`, v.description, v.deprecationReason) : null;
    }
    case 'variable': {
      const v = variables.find((x) => x.name === word);
      return v ? hit(`$${v.name}: ${v.type}`) : null;
    }
    case 'typeCondition':
    case 'inputTypeName': return typeHit(schema.getType(word));
    case 'directive': {
      const d = schema.getDirective(word);
      return d ? hit(`@${d.name}${argsSignature(d.args)}`, d.description) : null;
    }
    default: return null;
  }
}

/* ----------------------------------------------------------------------------------------- */
/* Schema explorer                                                                            */
/* ----------------------------------------------------------------------------------------- */

export interface ExplorerArg { name: string; type: string; namedType: string; defaultValue: string | null; description: string; deprecationReason: string | null }
export interface ExplorerField { name: string; type: string; namedType: string; args: ExplorerArg[]; description: string; deprecationReason: string | null }
export interface ExplorerEnumValue { name: string; description: string; deprecationReason: string | null }
export interface ExplorerType {
  name: string; kind: 'object' | 'interface' | 'union' | 'enum' | 'input' | 'scalar'; description: string;
  fields: ExplorerField[]; inputFields: ExplorerArg[]; enumValues: ExplorerEnumValue[]; possibleTypes: string[]; interfaces: string[];
}
export interface ExplorerDirective { name: string; description: string; args: ExplorerArg[]; locations: string[] }
export interface ExplorerModel {
  roots: { query: string | null; mutation: string | null; subscription: string | null };
  types: ExplorerType[]; byName: Record<string, ExplorerType>; directives: ExplorerDirective[]; typeCount: number;
}

const argModel = (d: InputDef): ExplorerArg => ({
  name: d.name, type: String(d.type), namedType: getNamedType(d.type as GraphQLType).name, defaultValue: defaultText(d),
  description: d.description ?? '', deprecationReason: d.deprecationReason ?? null,
});

/** A plain-data view of a schema for the explorer: no functions, safe to keep in React state or to serialise. */
export function explorerModel(schema: GraphQLSchema): ExplorerModel {
  const types: ExplorerType[] = visibleTypes(schema).map((t) => {
    const out: ExplorerType = { name: t.name, kind: KIND_WORD(t) === 'type' ? 'object' : (KIND_WORD(t) as ExplorerType['kind']), description: t.description ?? '', fields: [], inputFields: [], enumValues: [], possibleTypes: [], interfaces: [] };
    if (isObjectType(t) || isInterfaceType(t)) {
      out.fields = Object.values(t.getFields()).map((f) => ({
        name: f.name, type: String(f.type), namedType: getNamedType(f.type).name, args: f.args.map(argModel),
        description: f.description ?? '', deprecationReason: f.deprecationReason ?? null,
      }));
      out.interfaces = t.getInterfaces().map((i) => i.name);
    }
    if (isAbstractType(t)) out.possibleTypes = schema.getPossibleTypes(t).map((p) => p.name);
    if (isEnumType(t)) out.enumValues = t.getValues().map((v) => ({ name: v.name, description: v.description ?? '', deprecationReason: v.deprecationReason ?? null }));
    if (isInputObjectType(t)) out.inputFields = Object.values(t.getFields()).map(argModel);
    return out;
  }).sort((a, b) => a.name.localeCompare(b.name));
  return {
    roots: { query: schema.getQueryType()?.name ?? null, mutation: schema.getMutationType()?.name ?? null, subscription: schema.getSubscriptionType()?.name ?? null },
    types, byName: Object.fromEntries(types.map((t) => [t.name, t])),
    directives: schema.getDirectives().map((d) => ({ name: d.name, description: d.description ?? '', args: d.args.map(argModel), locations: d.locations.map(String) })),
    typeCount: types.length,
  };
}

export interface SchemaHit { kind: 'type' | 'field' | 'argument' | 'inputField' | 'enumValue'; type: string; name: string; field?: string; detail: string; deprecated: boolean }

/** Find types, fields, arguments, input fields and enum values whose name contains the text (any case). Best matches first, at most `limit`. */
export function searchSchema(model: ExplorerModel, text: string, limit = 100): SchemaHit[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const hits: (SchemaHit & { rank: number })[] = [];
  const rank = (name: string, base: number) => { const n = name.toLowerCase(); return !n.includes(q) ? -1 : base + (n === q ? 0 : n.startsWith(q) ? 10 : 20); };
  const add = (r: number, hit: SchemaHit) => { if (r >= 0) hits.push({ ...hit, rank: r }); };
  for (const t of model.types) {
    add(rank(t.name, 0), { kind: 'type', type: t.name, name: t.name, detail: t.kind, deprecated: false });
    for (const f of t.fields) {
      add(rank(f.name, 1), { kind: 'field', type: t.name, name: f.name, detail: f.type, deprecated: f.deprecationReason != null });
      for (const a of f.args) add(rank(a.name, 3), { kind: 'argument', type: t.name, field: f.name, name: a.name, detail: a.type, deprecated: a.deprecationReason != null });
    }
    for (const f of t.inputFields) add(rank(f.name, 2), { kind: 'inputField', type: t.name, name: f.name, detail: f.type, deprecated: f.deprecationReason != null });
    for (const v of t.enumValues) add(rank(v.name, 2), { kind: 'enumValue', type: t.name, name: v.name, detail: t.name, deprecated: v.deprecationReason != null });
  }
  hits.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name) || a.type.localeCompare(b.type));
  return hits.slice(0, limit).map(({ rank: _rank, ...hit }) => hit);
}

/* ----------------------------------------------------------------------------------------- */
/* Subscriptions                                                                              */
/* ----------------------------------------------------------------------------------------- */

export interface SubscriptionEvent { type: 'connecting' | 'connected' | 'next' | 'error' | 'complete' | 'closed'; at: number; data?: unknown }
export interface SubscribeOptions {
  /** The GraphQL endpoint. http:// and https:// are turned into ws:// and wss://. */
  url: string;
  query: string;
  variables?: Record<string, unknown>;
  operationName?: string;
  /** Sent in the connection_init message. A browser WebSocket cannot send headers, so auth goes here. */
  connectionParams?: Record<string, unknown> | (() => Record<string, unknown> | Promise<Record<string, unknown>>);
  onEvent: (event: SubscriptionEvent) => void;
  /** A WebSocket class to use instead of the browser's (tests). */
  webSocketImpl?: unknown;
}

/** ws(s):// for an http(s):// endpoint. Throws a plain message for anything else. */
export function toWsUrl(url: string): string {
  const u = (url ?? '').trim();
  if (/^wss?:\/\//i.test(u)) return u;
  if (/^https:\/\//i.test(u)) return `wss://${u.slice(8)}`;
  if (/^http:\/\//i.test(u)) return `ws://${u.slice(7)}`;
  throw new Error('A subscription needs an endpoint that starts with http://, https://, ws:// or wss://.');
}

function errorData(e: unknown, wsUrl: string): unknown {
  if (Array.isArray(e)) return { message: e.map((x) => x?.message ?? String(x)).join('; '), errors: e };
  if (e instanceof Error) return { message: e.message };
  const ev = e as { code?: number; reason?: string; type?: string; message?: string } | null;
  if (ev && typeof ev.code === 'number') return { message: `The server closed the connection (${ev.code}${ev.reason ? `: ${ev.reason}` : ''}).`, code: ev.code, reason: ev.reason ?? '' };
  if (ev?.message) return { message: String(ev.message) };
  return { message: `Could not connect to ${wsUrl}. Check that the server accepts WebSocket connections with the graphql-transport-ws protocol at this address.` };
}

/**
 * Run a subscription over a WebSocket with the graphql-transport-ws protocol (the graphql-ws
 * library). It connects once and does not retry. Every step is reported through `onEvent`;
 * `stop()` ends the subscription and closes the socket.
 */
export function subscribe(options: SubscribeOptions): { stop(): void } {
  const wsUrl = toWsUrl(options.url);
  const emit = (type: SubscriptionEvent['type'], data?: unknown) => {
    try { options.onEvent(data === undefined ? { type, at: Date.now() } : { type, at: Date.now(), data }); } catch { /* the caller's handler must not break the socket */ }
  };
  const client = createClient({
    url: wsUrl, lazy: true, retryAttempts: 0, lazyCloseTimeout: 0,
    webSocketImpl: options.webSocketImpl, connectionParams: options.connectionParams,
    on: {
      connecting: () => emit('connecting', { url: wsUrl }),
      connected: () => emit('connected'),
      closed: (e) => { const ev = e as { code?: number; reason?: string } | null; emit('closed', { code: ev?.code ?? null, reason: ev?.reason ?? '' }); },
    },
  });
  let finished = false;
  const finish = () => { if (!finished) { finished = true; void client.dispose(); } };
  const payload: { query: string; variables?: Record<string, unknown>; operationName?: string } = { query: options.query };
  if (options.variables && Object.keys(options.variables).length) payload.variables = options.variables;
  if (options.operationName) payload.operationName = options.operationName;
  const unsubscribe = client.subscribe(payload, {
    next: (value) => emit('next', value),
    error: (e) => { emit('error', errorData(e, wsUrl)); finish(); },
    complete: () => { emit('complete'); finish(); },
  });
  return { stop() { try { unsubscribe(); } finally { finish(); } } };
}
