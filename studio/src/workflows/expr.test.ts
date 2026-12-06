import { describe, expect, it } from 'vitest';
import { evaluate, ExprError, references, resolveTemplate } from './expr';
import { makeTable } from './values';

const scope = {
  inputs: { city: 'Paris', n: 3, list: [1, 2, 3], empty: '' },
  steps: { fetch: { output: { status: 200, body: { items: [{ id: 'a1', tags: ['x'] }, { id: 'b2' }] } } } },
  env: { API_KEY: 'k-123' },
  now: 1000,
};

describe('templates', () => {
  it('reads paths, indexes and keys', () => {
    expect(resolveTemplate('{{steps.fetch.output.body.items[0].id}}', scope)).toBe('a1');
    expect(resolveTemplate('{{steps.fetch.output.body.items[-1].id}}', scope)).toBe('b2');
    expect(resolveTemplate('{{steps.fetch.output.body["items"].length}}', scope)).toBe(2);
    expect(resolveTemplate('Weather in {{inputs.city}} ({{env.API_KEY}})', scope)).toBe('Weather in Paris (k-123)');
  });
  it('keeps the type of a single expression and turns parts into text', () => {
    expect(resolveTemplate('{{steps.fetch.output.body}}', scope)).toEqual(scope.steps.fetch.output.body);
    expect(resolveTemplate('{{inputs.n}}', scope)).toBe(3);
    expect(resolveTemplate('n={{inputs.n}} list={{inputs.list | join:"-"}}', scope)).toBe('n=3 list=1-2-3');
    expect(resolveTemplate('missing: [{{inputs.nope}}]', scope)).toBe('missing: []');
  });
  it('applies filters', () => {
    expect(resolveTemplate('{{inputs.city | upper}}', scope)).toBe('PARIS');
    expect(resolveTemplate('{{inputs.list | length}}', scope)).toBe(3);
    expect(resolveTemplate('{{inputs.empty | default:"x"}}', scope)).toBe('x');
    expect(resolveTemplate('{{steps.fetch.output.body.items | map:"id" | json:0}}', scope)).toBe('["a1","b2"]');
    expect(resolveTemplate('{{"a,b , c" | split:"," | length}}', scope)).toBe(3);
    expect(resolveTemplate('{{inputs.city | slice:0,3 | lower}}', scope)).toBe('par');
    expect(resolveTemplate('{{"hi" | base64 | unbase64}}', scope)).toBe('hi');
    expect(resolveTemplate('{{0 | iso}}', scope)).toBe('1970-01-01T00:00:00.000Z');
    expect(resolveTemplate('{{x | length}}', { x: makeTable(['a'], [[1], [2]]) })).toBe(2);
  });
  it('evaluates conditions with operators', () => {
    expect(evaluate('steps.fetch.output.status == 200 && inputs.n > 2', scope)).toBe(true);
    expect(evaluate('inputs.n * 2 + 1', scope)).toBe(7);
    expect(evaluate('inputs.missing ?? "fallback"', scope)).toBe('fallback');
    expect(evaluate('!inputs.empty ? "empty" : "full"', scope)).toBe('empty');
    expect(evaluate('"200" == 200', scope)).toBe(true);
    expect(evaluate('(inputs.list | length) >= 3', scope)).toBe(true);
    expect(evaluate('{{ now > 10 }}', scope)).toBe(true);
    expect(evaluate('inputs.list | contains:2', scope)).toBe(true);
  });
  it('reports unknown names instead of failing', () => {
    const info = { missing: new Set<string>() };
    expect(resolveTemplate('{{nothing.here}}', scope, info)).toBeUndefined();
    expect([...info.missing]).toEqual(['nothing']);
  });
});

describe('safety', () => {
  it('refuses prototype access', () => {
    expect(() => evaluate('inputs.__proto__', scope)).toThrow(ExprError);
    expect(() => evaluate('inputs["constructor"]', scope)).toThrow(/cannot be read/);
    expect(() => evaluate('inputs.list.constructor', scope)).toThrow(/cannot be read/);
    expect(() => evaluate('inputs["__pro" + "to__"]', scope)).toThrow(/cannot be read/);
    expect(() => resolveTemplate('{{inputs.city.prototype}}', scope)).toThrow(/cannot be read/);
  });
  it('refuses function calls and reads no inherited members', () => {
    expect(() => evaluate('inputs.city.toUpperCase()', scope)).toThrow(/Function calls are not allowed/);
    expect(() => evaluate('alert(1)', scope)).toThrow(/Function calls/);
    expect(evaluate('inputs.city.toUpperCase', scope)).toBeUndefined();
    expect(evaluate('inputs.hasOwnProperty', scope)).toBeUndefined();
    expect(evaluate('inputs.list.map', scope)).toBeUndefined();
    expect(evaluate('x.size', { x: new Blob(['abc']) })).toBeUndefined();
  });
  it('has no assignment or unknown filters', () => {
    expect(() => evaluate('inputs.n = 4', scope)).toThrow(ExprError);
    expect(() => evaluate('inputs.n | eval', scope)).toThrow(/Unknown filter/);
    expect(() => evaluate('"unclosed', scope)).toThrow(/not closed/);
    expect(() => evaluate('`tpl`', scope)).toThrow(ExprError);
  });
  it('lists the steps, inputs and env names a template reads', () => {
    const r = references({ url: '{{env.BASE}}/x/{{steps.a.output.id}}', body: ['{{inputs.q | upper}}', '{{steps["b"].output}}'] });
    expect([...r.steps].sort()).toEqual(['a', 'b']);
    expect([...r.inputs]).toEqual(['q']);
    expect([...r.env]).toEqual(['BASE']);
    expect(references('{{ a. }}').error).toBeTruthy();
  });
});
