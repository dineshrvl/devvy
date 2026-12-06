import { all, create } from 'mathjs';

export interface CalcResult { text: string; assigned?: string }
export interface CalcVar { name: string; value: string }

const TO_RAD = Math.PI / 180;
const HIDDEN = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'asin', 'acos', 'atan', 'atan2', 'asec', 'acsc', 'acot']);

/** Typed symbols a keyboard or the button pad may produce, rewritten to what the parser reads. */
export function normalise(expr: string): string {
  return expr.replace(/[×⋅·]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/π/g, 'pi').replace(/√/g, 'sqrt')
    .replace(/²/g, '^2').replace(/³/g, '^3');
}

/**
 * A calculator session: an expression evaluator with its own variables.
 * The parser's own import and unit-definition functions are switched off so an expression can only compute.
 */
export function createEngine() {
  const math = create(all, { number: 'number', precision: 64 });
  const evaluate = math.evaluate.bind(math);
  const compile = math.compile.bind(math);
  const blocked = (name: string) => () => { throw new Error(`${name}() is not available in the calculator.`); };
  math.import({ import: blocked('import'), createUnit: blocked('createUnit'), evaluate: blocked('evaluate'), parse: blocked('parse'), reviver: blocked('reviver'), compile: blocked('compile'), parser: blocked('parser'), chain: blocked('chain'), simplify: blocked('simplify'), derivative: blocked('derivative'), resolve: blocked('resolve'), rationalize: blocked('rationalize') }, { override: true });

  const wrapIn = (fn: (x: any) => any) => (x: any) => fn(typeof x === 'number' ? x * TO_RAD : x);
  const wrapOut = (fn: (...a: any[]) => any) => (...a: any[]) => { const r = fn(...a); return typeof r === 'number' ? r / TO_RAD : r; };
  const degrees: Record<string, unknown> = {
    sin: wrapIn(math.sin), cos: wrapIn(math.cos), tan: wrapIn(math.tan), sec: wrapIn(math.sec), csc: wrapIn(math.csc), cot: wrapIn(math.cot),
    asin: wrapOut(math.asin), acos: wrapOut(math.acos), atan: wrapOut(math.atan), atan2: wrapOut(math.atan2), asec: wrapOut(math.asec), acsc: wrapOut(math.acsc), acot: wrapOut(math.acot),
  };
  let vars: Record<string, unknown> = {};

  const show = (v: unknown): string => {
    if (v === undefined || v === null) return '';
    if (typeof v === 'function') return 'function';
    if (typeof v === 'number') {
      if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v);
      // Twelve significant digits hides binary rounding noise such as 0.1 + 0.2.
      return math.format(v, { precision: 12, lowerExp: -9, upperExp: 15 });
    }
    const c = v as { isComplex?: boolean; re: number; im: number };
    if (c.isComplex) {
      // Drop rounding dust such as the 1.2e-16i left by e^(i pi).
      const m = Math.hypot(c.re, c.im), re = Math.abs(c.re) < m * 1e-14 ? 0 : c.re, im = Math.abs(c.im) < m * 1e-14 ? 0 : c.im;
      return im === 0 ? show(re) : math.format(math.complex(re, im), { precision: 12 });
    }
    return math.format(v, { precision: 12 });
  };

  return {
    /** Evaluate one expression. `ans` holds the previous result. Throws a plain message on bad input. */
    run(expr: string, useDegrees = false): CalcResult {
      const src = normalise(expr).trim();
      if (!src) throw new Error('Type an expression.');
      const scope: Record<string, unknown> = useDegrees ? { ...vars, ...degrees } : { ...vars };
      let value: any;
      try { value = evaluate(src, scope); }
      catch (e) {
        const m = String((e as Error)?.message ?? e);
        if (/Undefined symbol (\S+)/.test(m)) throw new Error(`"${m.match(/Undefined symbol (\S+)/)![1]}" is not a known name. Define it first, for example ${m.match(/Undefined symbol (\S+)/)![1]} = 5.`);
        if (/Undefined function (\S+)/.test(m)) throw new Error(`"${m.match(/Undefined function (\S+)/)![1]}" is not a known function.`);
        if (/Unexpected end of expression|Parenthesis \) expected/.test(m)) throw new Error('The expression is not finished. Check for a missing value or closing bracket.');
        if (/Unexpected type of argument/.test(m)) throw new Error('A function was given a kind of value it cannot work with.');
        throw new Error(m.replace(/\s*\(char \d+\)/, ''));
      }
      const next: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(scope)) if (!(useDegrees && HIDDEN.has(k) && v === degrees[k])) next[k] = v;
      vars = next;
      if (value && typeof value === 'object' && Array.isArray(value.entries)) value = value.entries[value.entries.length - 1]; // several lines: keep the last
      const fnDef = src.match(/^\s*([A-Za-z_]\w*)\s*\(([^()]*)\)\s*=(?!=)/);
      if (typeof value === 'function') return { text: fnDef ? `${fnDef[1]}(${fnDef[2].trim()}) defined` : 'function', assigned: fnDef?.[1] };
      if (typeof value === 'number' && isNaN(value)) throw new Error('The result is not a real number.');
      if (value !== undefined) vars.ans = value;
      const assign = src.match(/^\s*([A-Za-z_]\w*)\s*=(?!=)/);
      return { text: show(value), assigned: assign?.[1] };
    },
    /** A quiet evaluation for the live preview: never changes variables, returns '' on any error. */
    peek(expr: string, useDegrees = false): string {
      const src = normalise(expr).trim();
      if (!src || /^\s*[A-Za-z_]\w*\s*(\([^()]*\))?\s*=(?!=)/.test(src)) return '';
      try {
        const v = evaluate(src, useDegrees ? { ...vars, ...degrees } : { ...vars });
        return typeof v === 'function' || (typeof v === 'number' && isNaN(v)) || (v && typeof v === 'object' && Array.isArray((v as any).entries)) ? '' : show(v);
      } catch { return ''; }
    },
    /**
     * Compile an expression in x for plotting. Accepts "x^2", "y = x^2" or "f(x) = x^2".
     * The returned function gives NaN where the expression has no real value. Variables are read when it is compiled.
     */
    plot(expr: string, useDegrees = false): (x: number) => number {
      const src = normalise(expr).trim().replace(/^\s*(?:y|[A-Za-z_]\w*\s*\(\s*x\s*\))\s*=(?!=)\s*/, '');
      if (!src) throw new Error('Type an expression in x, for example sin(x).');
      let code: { evaluate(scope: Record<string, unknown>): unknown };
      try { code = compile(src); } catch (e) { throw new Error(String((e as Error)?.message ?? e).replace(/\s*\(char \d+\)/, '')); }
      const scope: Record<string, unknown> = useDegrees ? { ...vars, ...degrees } : { ...vars };
      const at = (x: number): number => {
        scope.x = x;
        const v: any = code.evaluate(scope);
        if (typeof v === 'number') return v;
        if (typeof v === 'boolean') return v ? 1 : 0;
        if (v && typeof v === 'object' && typeof v.re === 'number' && typeof v.im === 'number') return Math.abs(v.im) < 1e-12 ? v.re : NaN;
        if (v && typeof v.toNumber === 'function' && !v.units) return v.toNumber();
        throw new Error('The expression must give one number for each x.');
      };
      // Probe a few points now so a mistake (unknown name, wrong kind of value) is reported once, not per pixel.
      let lastError = '';
      let ok = false;
      for (const x of [0.37, 1.3, -2.1, 10.5]) { try { at(x); ok = true; break; } catch (e) { lastError = String((e as Error)?.message ?? e); } }
      if (!ok) {
        const u = lastError.match(/Undefined (?:symbol|function) (\S+)/);
        throw new Error(u ? `"${u[1]}" is not a known name. Use x as the variable.` : lastError.replace(/\s*\(char \d+\)/, ''));
      }
      return (x: number) => { try { return at(x); } catch { return NaN; } };
    },
    vars(): CalcVar[] {
      return Object.entries(vars).map(([name, v]) => ({ name, value: show(v) })).sort((a, b) => (a.name === 'ans' ? -1 : b.name === 'ans' ? 1 : a.name.localeCompare(b.name)));
    },
    get(name: string): unknown { return vars[name]; },
    set(name: string, value: unknown) { vars[name] = value; },
    remove(name: string) { delete vars[name]; },
    clear() { vars = {}; },
  };
}
export type Engine = ReturnType<typeof createEngine>;
