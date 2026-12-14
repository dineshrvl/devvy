/**
 * JMX import and export: realistic JMeter 5.6 files (written as JMeter saves them; JMeter 5.6.3 opens all
 * three) are read into the Test Plan tree, written back, and read again with nothing lost. Unsupported
 * elements survive verbatim, secrets leave the file, and (with JMETER_HOME set) JMeter itself opens the
 * files Dmeter writes.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TYPES } from '../src/core/plan/catalog';
import { extractSecrets, javaHash, jmxToPlan, planToJmx } from '../src/core/plan/jmx';
import { newNode, newPlan, walk, type PlanNode } from '../src/core/plan/model';
import { parseXml } from '../src/core/plan/xml';
import { loginPlan } from './helpers/plans';

const FIX = join(__dirname, 'fixtures', 'jmx');
const read = (f: string) => readFileSync(join(FIX, f), 'utf8');
const strip = (n: PlanNode): unknown => ({ ...n, id: undefined, children: n.children.map(strip) });
const find = (p: PlanNode, name: string) => { let out: PlanNode | undefined; walk(p, (n) => { if (!out && n.name === name) out = n; }); return out!; };

describe('JMX import', () => {
  it('reads the shop fixture: thread group, CSV, transaction, extractors, assertions, timers, listeners', () => {
    const { plan, report } = jmxToPlan(read('shop.jmx'));
    expect(plan).toMatchObject({ type: 'TestPlan', name: 'Shop checkout', comment: 'Browse, log in and check out.' });
    expect(plan.props.variables).toEqual([{ name: 'host', value: '${__P(host,127.0.0.1)}' }, { name: 'port', value: '${__P(port,8080)}' }]);
    expect(plan.children.map((c) => c.type)).toEqual(['HttpDefaults', 'HeaderManager', 'CookieManager', 'ThreadGroup', 'ViewResultsTree', 'AggregateReport', 'Unsupported']);
    const tg = find(plan, 'Shoppers');
    expect(tg.props).toMatchObject({ threads: '5', rampUp: '5', loops: '2', onError: 'continue', scheduler: false, sameUser: true });
    expect(find(plan, 'Users').props).toMatchObject({ filename: 'users.csv', variableNames: 'user,pw', ignoreFirstLine: true, recycle: true, shareMode: 'shareMode.all' });
    expect(find(plan, 'POST /login').props).toMatchObject({ method: 'POST', path: '/login', bodyMode: 'raw', body: '{"user":"${user}","pw":"${pw}"}', domain: '', protocol: '' });
    expect(find(plan, 'token').props).toMatchObject({ names: 'token;firstItem', paths: '$.token;$.items[0].id', matchNumbers: '1;1', defaults: 'NOT_FOUND;0' });
    expect(find(plan, '200 OK').props).toMatchObject({ field: 'Assertion.response_code', rule: 'equals', not: false, patterns: [{ value: '200' }] });
    expect(find(plan, 'ok true').props).toMatchObject({ rule: 'substring', message: 'checkout failed', patterns: [{ value: '"ok":true' }] });
    expect(find(plan, 'Think time').props).toMatchObject({ delay: '20', range: '30' });
    expect(find(plan, 'GET /item').props.params).toEqual([{ name: 'id', value: '${__Random(1,3)}', encode: false }]);
    expect(find(plan, 'Buy when logged in').props).toMatchObject({ useExpression: true });
    expect(find(plan, 'Backend Listener').enabled).toBe(false);
    // Unsupported elements: kept verbatim, disabled, listed.
    expect(report.unsupported.map((u) => u.element)).toEqual(['JDBCSampler', 'BackendListener']);
    expect(find(plan, 'Audit row (JDBC)')).toMatchObject({ type: 'Unsupported', enabled: false });
    expect(find(plan, 'Audit row (JDBC)').jmx?.raw).toContain('<stringProp name="query">SELECT 1</stringProp>');
    // The literal bearer token became a secret.
    expect(report.secrets).toEqual([{ name: 'DM_HEADER_AUTHORIZATION', value: 's3cr3t-static-token', where: 'Shop checkout › HTTP Header Manager: header Authorization' }]);
    expect(find(plan, 'HTTP Header Manager').props.headers).toContainEqual({ name: 'Authorization', value: 'Bearer ${__env(DM_HEADER_AUTHORIZATION)}' });
  });

  it('reads the SOAP fixture: setUp group, scheduler, throughput controller and timer, XPath 2, JSR223', () => {
    const { plan, report } = jmxToPlan(read('soap.jmx'));
    expect(find(plan, 'Warm up').type).toBe('SetupThreadGroup');
    expect(find(plan, 'Callers').props).toMatchObject({ threads: '4', rampUp: '2', loops: '-1', scheduler: true, duration: '6', onError: 'startnextloop' });
    expect(find(plan, '120 per minute').props).toMatchObject({ throughput: '120.0', calcMode: '1' });
    expect(find(plan, '80 percent').props).toMatchObject({ style: '1', percent: '80.0', perThread: false });
    expect(find(plan, 'sum')).toMatchObject({ type: 'XPathExtractor', props: { refname: 'sum', xpath: '//AddResult/text()', default: '-1' } });
    expect(find(plan, 'Has result').type).toBe('XPathAssertion');
    expect(find(plan, 'Not empty').props).toMatchObject({ field: 'SizeAssertion.response_data', operator: '3', size: '10' });
    expect(find(plan, 'Sum is right').props).toMatchObject({ language: 'javascript' });
    expect(find(plan, 'Remember warm-up').props).toMatchObject({ language: 'groovy' });
    expect(report.notes.join('\n')).toMatch(/groovy script is kept for JMeter/);
    expect(report.secrets.map((s) => s.name)).toEqual(['DM_AUTH_CALC_127_0_0_1']);
    expect(find(plan, 'HTTP Authorization Manager').props.auth).toEqual([expect.objectContaining({ username: 'calc', password: '${__env(DM_AUTH_CALC_127_0_0_1)}' })]);
  });

  it('reads the GraphQL fixture: open model, GraphQL, counter, random variable, module controller, fragment', () => {
    const { plan, report } = jmxToPlan(read('graphql.jmx'));
    expect(find(plan, 'Arrivals').props.schedule).toBe('rate(2/sec) random_arrivals(3 sec) rate(4/sec) random_arrivals(2 sec)');
    expect(find(plan, 'user query')).toMatchObject({ type: 'GraphQLRequest', props: { operationName: 'GetUser', variables: '{"id": "${qid}"}', path: '/graphql' } });
    expect(find(plan, 'Request counter').props).toMatchObject({ start: '1', end: '1000', name: 'reqNo', format: '0000', perUser: false });
    expect(find(plan, 'Random user id').props).toMatchObject({ variableName: 'uid', outputFormat: 'USER_00', minimumValue: '10', maximumValue: '99' });
    expect(find(plan, 'Health check').props.target).toBe('Test Plan/GraphQL arrivals/Common steps');
    expect(find(plan, 'Common steps')).toMatchObject({ type: 'TestFragment', enabled: false });
    expect(find(plan, 'Pause 5 ms').props).toMatchObject({ action: '1', duration: '5' });
    expect(report.unsupported.map((u) => u.element)).toEqual(['ResultSaver']);
  });

  it('keeps plugin elements it does not know, with their hashTree', () => {
    const src = read('graphql.jmx').replace('<ResultSaver guiclass="ResultSaverGui" testclass="ResultSaver" testname="Save Responses to a file">', '<kg.apc.jmeter.vizualizers.CorrectedResultCollector guiclass="kg.apc.jmeter.vizualizers.TransactionsPerSecondGui" testclass="kg.apc.jmeter.vizualizers.CorrectedResultCollector" testname="TPS">').replace('</ResultSaver>', '</kg.apc.jmeter.vizualizers.CorrectedResultCollector>');
    const { plan, report } = jmxToPlan(src);
    expect(report.unsupported[0]).toMatchObject({ name: 'TPS', element: 'kg.apc.jmeter.vizualizers.CorrectedResultCollector' });
    const out = planToJmx(plan);
    expect(out).toContain('<kg.apc.jmeter.vizualizers.CorrectedResultCollector guiclass="kg.apc.jmeter.vizualizers.TransactionsPerSecondGui"');
    expect(out).toContain('<stringProp name="FileSaver.filename">responses/r_</stringProp>');
  });

  it('rejects files that are not JMeter test plans', () => {
    expect(() => jmxToPlan('<html></html>')).toThrow();
    expect(() => jmxToPlan('<jmeterTestPlan><hashTree><TestPlan')).toThrow();
  });
});

describe('JMX round trip', () => {
  it.each(['shop.jmx', 'soap.jmx', 'graphql.jmx'])('%s: import → export → import gives the same plan, and export is stable', (f) => {
    const a = jmxToPlan(read(f));
    const x1 = planToJmx(a.plan);
    const b = jmxToPlan(x1);
    expect(strip(b.plan)).toEqual(strip(a.plan));
    expect(b.report.unsupported).toEqual(a.report.unsupported);
    expect(planToJmx(b.plan)).toBe(x1);
    expect(x1.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<jmeterTestPlan version="1.2" properties="5.0" jmeter="5.6.3">')).toBe(true);
    parseXml(x1);
  });

  it('keeps every property of the original elements (nothing dropped on export)', () => {
    for (const f of ['shop.jmx', 'soap.jmx', 'graphql.jmx']) {
      const src = read(f);
      const out = planToJmx(jmxToPlan(src).plan);
      const names = (s: string) => new Set([...s.matchAll(/<(?:stringProp|boolProp|intProp|longProp) name="([^"]+)"/g)].map((m) => m[1]));
      const lost = [...names(src)].filter((n) => !names(out).has(n));
      expect(lost, f).toEqual([]);
    }
  });

  it('writes every element type, and reads it back as the same type', () => {
    const plan = newPlan();
    const tg = plan.children[0];
    for (const t of TYPES) {
      if (['TestPlan', 'Unsupported'].includes(t.type)) continue;
      const n = newNode(t.type);
      if (t.category === 'threads' || t.category === 'fragment') plan.children.push(n);
      else if (t.category === 'listener') plan.children.push(n);
      else tg.children.push(n);
    }
    const back = jmxToPlan(planToJmx(plan)).plan;
    const types = (p: PlanNode) => { const out: string[] = []; walk(p, (n) => { out.push(n.type); }); return out; };
    expect(types(back)).toEqual(types(plan));
    expect(strip(jmxToPlan(planToJmx(back)).plan)).toEqual(strip(back));
  });

  it('round-trips a plan made in Dmeter (Dmeter-only settings travel as Dmeter.* properties)', () => {
    const plan = loginPlan(8080);
    find(plan, 'Users').props.executor = 'constant-arrival-rate';
    find(plan, 'Users').props.rate = '25';
    const x = planToJmx(plan);
    expect(x).toContain('<stringProp name="Dmeter.executor">constant-arrival-rate</stringProp>');
    expect(x).toContain('<stringProp name="Dmeter.maxSamples">200</stringProp>');
    expect(strip(jmxToPlan(x).plan)).toEqual(strip(jmxToPlan(planToJmx(jmxToPlan(x).plan)).plan));
    expect(find(jmxToPlan(x).plan, 'Users').props).toMatchObject({ executor: 'constant-arrival-rate', rate: '25', threads: '2' });
  });

  it('exports gRPC and WebSocket samplers as stock JSR223 carriers, or as the plugin samplers on request', () => {
    const plan = newPlan();
    plan.children[0].children.push(newNode('GrpcRequest', 'Hello', { host: 'grpcb.in', port: '9001', method: 'hello.HelloService/SayHello', request: '{"greeting":"x"}' }), newNode('WebSocketRequest', 'Echo', { url: 'wss://example.com/echo', messages: [{ send: 'hi', expect: 'hi' }] }));
    const stock = planToJmx(plan);
    expect(stock).toContain('<JSR223Sampler guiclass="TestBeanGUI" testclass="JSR223Sampler" testname="Hello" enabled="true">');
    expect(stock).toContain('<stringProp name="Dmeter.kind">grpc</stringProp>');
    const back = jmxToPlan(stock).plan;
    expect(find(back, 'Hello')).toMatchObject({ type: 'GrpcRequest', props: { host: 'grpcb.in', method: 'hello.HelloService/SayHello' } });
    expect(find(back, 'Echo')).toMatchObject({ type: 'WebSocketRequest', props: { url: 'wss://example.com/echo' } });
    const plugins = planToJmx(plan, { pluginClasses: true });
    expect(plugins).toContain('testclass="vn.zalopay.benchmark.GRPCSampler"');
    expect(plugins).toContain('testclass="eu.luminis.jmeter.wssampler.RequestResponseWebSocketSampler"');
    expect(find(jmxToPlan(plugins).plan, 'Hello').props).toMatchObject({ host: 'grpcb.in', port: '9001', method: 'hello.HelloService/SayHello' });
  });

  it('never writes secrets: literal passwords and tokens become ${__env(NAME)}', () => {
    const plan = newPlan();
    plan.children[0].children.unshift(newNode('AuthManager', 'Auth', { auth: [{ url: 'https://example.com', username: 'u', password: 'p@ss', mechanism: 'BASIC' }] }), newNode('HeaderManager', 'H', { headers: [{ name: 'X-API-Key', value: 'abc123' }] }));
    const secrets = extractSecrets(plan);
    expect(secrets.map((s) => [s.name, s.value])).toEqual([['DM_AUTH_U_EXAMPLE_COM', 'p@ss'], ['DM_HEADER_X_API_KEY', 'abc123']]);
    const x = planToJmx(plan);
    expect(x).not.toContain('p@ss');
    expect(x).not.toContain('abc123');
    expect(x).toContain('${__env(DM_AUTH_U_EXAMPLE_COM)}');
  });

  it('names collection entries the way JMeter does', () => {
    expect(javaHash('200')).toBe('49586');
    expect(javaHash('Test Plan')).toBe('764597751');
  });
});

describe.skipIf(!process.env.JMETER_HOME)('JMeter opens the files Dmeter writes', () => {
  it('loads every exported plan with JMeter\'s SaveService', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dmeter-jmx-'));
    const files: string[] = [];
    for (const f of ['shop.jmx', 'soap.jmx', 'graphql.jmx']) { const p = join(dir, `out-${f}`); writeFileSync(p, planToJmx(jmxToPlan(read(f)).plan)); files.push(p); }
    const all = newPlan();
    for (const t of TYPES) if (!['TestPlan', 'Unsupported'].includes(t.type)) (t.category === 'threads' || t.category === 'fragment' || t.category === 'listener' ? all.children : all.children[0].children).push(newNode(t.type));
    writeFileSync(join(dir, 'all.jmx'), planToJmx(all)); files.push(join(dir, 'all.jmx'));
    writeFileSync(join(dir, 'login.jmx'), planToJmx(loginPlan(8080))); files.push(join(dir, 'login.jmx'));
    const home = process.env.JMETER_HOME!;
    const script = join(dir, 'check.groovy');
    writeFileSync(script, `import org.apache.jmeter.util.JMeterUtils\nimport org.apache.jmeter.save.SaveService\nJMeterUtils.setJMeterHome(args[0])\nJMeterUtils.loadJMeterProperties(args[0] + "/bin/jmeter.properties")\nJMeterUtils.initLocale()\nSaveService.loadProperties()\nint bad = 0\nfor (int i = 1; i < args.length; i++) { try { SaveService.loadTree(new File(args[i])); println("OK " + args[i]) } catch (Throwable e) { bad++; println("FAIL " + args[i] + " " + e) } }\nSystem.exit(bad)\n`);
    const out = execFileSync('java', ['-cp', `${home}/lib/*:${home}/lib/ext/*`, 'groovy.ui.GroovyMain', script, home, ...files], { encoding: 'utf8', timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'] });
    expect(out.split('\n').filter((l) => l.startsWith('OK ')).length).toBe(files.length);
  }, 150_000);
});
