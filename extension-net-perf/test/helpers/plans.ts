/** Test plans built in code: a realistic login flow against the local test server. */
import { newNode, type PlanNode } from '../../src/core/plan/model';
import type { PropValue } from '../../src/core/plan/catalog';

export const node = (type: string, name: string, props: Record<string, PropValue> = {}, children: PlanNode[] = []): PlanNode => {
  const n = newNode(type, name, props);
  n.children = children;
  return n;
};

/** Login (JSON extractor → token), a CSV of users, a transaction, a loop with a counter, regex/boundary/XPath extractors, assertions, timers. */
export function loginPlan(port: number, o: { threads?: number; loops?: number; csv?: string; debug?: boolean } = {}): PlanNode {
  const http = (name: string, props: Record<string, PropValue>, children: PlanNode[] = []) => node('HttpRequest', name, { method: 'GET', ...props }, children);
  return node('TestPlan', 'Login flow', { variables: [{ name: 'host', value: '127.0.0.1' }], properties: [{ name: 'greeting', value: 'hi' }] }, [
    node('HttpDefaults', 'Defaults', { protocol: 'http', domain: '${host}', port: String(port) }),
    node('HeaderManager', 'Common headers', { headers: [{ name: 'X-Test', value: 'dmeter' }] }),
    node('ThreadGroup', 'Users', { threads: String(o.threads ?? 2), rampUp: '0', loops: String(o.loops ?? 3), onError: 'continue' }, [
      node('CsvDataSet', 'Users CSV', { filename: o.csv ?? 'users.csv', variableNames: '', recycle: true, shareMode: 'shareMode.all' }),
      node('CookieManager', 'Cookies'),
      node('Counter', 'Counter', { start: '1', incr: '1', name: 'n', perUser: true, format: '000' }),
      node('TransactionController', 'Log in and read', {}, [
        http('Login', { method: 'POST', path: '/login', bodyMode: 'raw', body: '{"user":"${user}","pw":"${__env(DM_TEST_PW,none)}"}' }, [
          node('HeaderManager', 'JSON', { headers: [{ name: 'Content-Type', value: 'application/json' }] }),
          node('JsonExtractor', 'Token', { names: 'token;firstId', paths: '$.token;$.items[0].id', matchNumbers: '1;1', defaults: 'NONE;0' }),
          node('JsonExtractor', 'All ids', { names: 'ids', paths: '$.items[*].id', matchNumbers: '-1', defaults: '' }),
          node('ResponseAssertion', 'Code 200', { field: 'Assertion.response_code', rule: 'equals', patterns: [{ value: '200' }] }),
          node('JsonAssertion', 'Has token', { path: '$.token', validate: true, regex: true, expected: 'tok-.*' }),
        ]),
        http('Me', { path: '/me' }, [
          node('HeaderManager', 'Auth', { headers: [{ name: 'Authorization', value: 'Bearer ${token}' }] }),
          node('JsonAssertion', 'Right user', { path: '$.user', validate: true, expected: '${user}' }),
          node('DurationAssertion', 'Fast', { duration: '2000' }),
        ]),
      ]),
      node('ForEachController', 'Each id', { input: 'ids', output: 'id', separator: true }, [
        http('Item ${id}', { path: '/item', params: [{ name: 'id', value: '${id}', encode: false }, { name: 'q', value: 'a b&c', encode: true }] }, [
          node('JsonAssertion', 'Id echoed', { path: '$.id', validate: true, expected: '${id}' }),
        ]),
      ]),
      node('IfController', 'Only user a', { condition: '"${user}" == "alice"' }, [http('Alice only', { path: '/alice' })]),
      node('LoopController', 'Twice', { loops: '2' }, [
        http('Html', { path: '/html' }, [
          node('RegexExtractor', 'csrf', { refname: 'csrf', regex: 'name="csrf" value="(\\w+)"', template: '$1$', matchNumber: '1', default: 'NONE' }),
          node('BoundaryExtractor', 'title', { refname: 'title', left: '<title>', right: '</title>', matchNumber: '1', default: 'NONE' }),
          node('ResponseAssertion', 'Has Hello', { field: 'Assertion.response_data', rule: 'substring', patterns: [{ value: 'Hello' }] }),
        ]),
        node('ConstantTimer', 'Think', { delay: '10' }),
      ]),
      http('Xml', { path: '/xml' }, [
        node('XPathExtractor', 'names', { refname: 'name', xpath: '//user/name', matchNumber: '-1', default: 'NONE' }),
        node('XPathAssertion', 'Has users', { xpath: '/root/user' }),
      ]),
      node('JsSampler', 'Check vars', { language: 'javascript', script: "if (vars.get('csrf') !== 'abc123' || vars.get('title') !== 'Hello page' || vars.get('name_2') !== 'Bob' || vars.get('ids_matchNr') !== '3' || vars.get('n').length !== 3) { SampleResult.setSuccessful(false); SampleResult.setResponseMessage('vars: ' + JSON.stringify(vars.entries())); } else SampleResult.setResponseData('ok ' + vars.get('n'));" }),
      http('Echo ${__P(greeting)} ${__threadNum}', { method: 'POST', path: '/echo', params: [{ name: 'u', value: '${__UUID}', encode: false }, { name: 'r', value: '${__Random(1,9)}', encode: false }] }),
      http('Failing', { path: '/fail' }),
    ]),
    node('ViewResultsTree', 'View Results Tree', { errorsOnly: false, maxSamples: '200', debug: o.debug ?? false }),
    node('SummaryReport', 'Summary Report'),
  ]);
}
