/**
 * The Test Plan's building blocks, JMeter's mental model: a Test Plan holds Thread Groups; they hold
 * Samplers, Logic Controllers, Config Elements, Pre/Post-processors, Assertions, Timers and Listeners.
 * Each element type lists its fields once: the property editor draws them, new elements start from their
 * defaults, and simple fields map one-to-one to a JMX property (`jmx`, `jtype`). Pure data, shared by the
 * extension host and the Hub page.
 */

export type Category = 'plan' | 'threads' | 'sampler' | 'controller' | 'config' | 'pre' | 'post' | 'assertion' | 'timer' | 'listener' | 'fragment' | 'unsupported';

export type Row = Record<string, string | boolean>;
export type PropValue = string | boolean | Row[];

export interface Field {
  key: string;
  label: string;
  kind: 'text' | 'textarea' | 'code' | 'bool' | 'select' | 'table';
  def?: string | boolean;
  /** A JMX property this field maps to directly. */
  jmx?: string;
  jtype?: 'string' | 'bool' | 'int' | 'long';
  options?: [string, string][];
  /** Columns of a table field. */
  cols?: { key: string; label: string; bool?: boolean; options?: [string, string][] }[];
  hint?: string;
  /** Shown only when this returns true. */
  show?: (p: Record<string, PropValue>) => boolean;
}

export interface ElementType {
  type: string;
  label: string;
  category: Category;
  /** The JMX element written by default. */
  jmx: { tag: string; guiclass: string; testclass: string };
  fields: Field[];
  /** One line about what it does here (k6 mapping). */
  help: string;
  /** Not offered in the Add menu (reached through import only). */
  hidden?: boolean;
}

const t = (key: string, label: string, jmx?: string, def = '', hint?: string, jtype: Field['jtype'] = 'string'): Field => ({ key, label, kind: 'text', jmx, jtype, def, hint });
const b = (key: string, label: string, jmx?: string, def = false, hint?: string): Field => ({ key, label, kind: 'bool', jmx, jtype: 'bool', def, hint });
const sel = (key: string, label: string, options: [string, string][], jmx?: string, def = options[0][0], jtype: Field['jtype'] = 'string'): Field => ({ key, label, kind: 'select', options, jmx, jtype, def });
const kv = (key: string, label: string, cols: Field['cols'] = [{ key: 'name', label: 'Name' }, { key: 'value', label: 'Value' }], hint?: string): Field => ({ key, label, kind: 'table', cols, hint });
const code = (key: string, label: string, jmx?: string, hint?: string): Field => ({ key, label, kind: 'code', jmx, jtype: 'string', def: '', hint });

const JS_LANGS: [string, string][] = [['javascript', 'JavaScript (runs in k6)'], ['groovy', 'Groovy (JMeter only: kept, not run)'], ['beanshell', 'BeanShell (JMeter only: kept, not run)']];
const jsFields = (what: string): Field[] => [
  sel('language', 'Language', JS_LANGS, 'scriptLanguage', 'javascript'),
  t('parameters', 'Parameters', 'parameters', '', 'Available as Parameters (a string) and args (split on spaces).'),
  { ...code('script', 'Script', 'script', `${what} The JMeter-style objects vars (get, put, remove), props, log, prev (the last sample: getResponseDataAsString, getResponseCode, getTime, isSuccessful, setSuccessful, getResponseHeaders) and ctx are available.`) },
];

const onError: Field = sel('onError', 'Action after a sampler error', [['continue', 'Continue'], ['startnextloop', 'Start next thread loop'], ['stopthread', 'Stop thread'], ['stoptest', 'Stop test'], ['stoptestnow', 'Stop test now']], 'ThreadGroup.on_sample_error');
const threadFields: Field[] = [
  onError,
  t('threads', 'Number of threads (users)', undefined, '1'),
  t('rampUp', 'Ramp-up period (seconds)', undefined, '1'),
  t('loops', 'Loop count (-1 = infinite)', undefined, '1'),
  b('sameUser', 'Same user on each iteration', 'ThreadGroup.same_user_on_next_iteration', true),
  b('delayedStart', 'Delay thread creation until needed', 'ThreadGroup.delayedStart', false),
  b('scheduler', 'Specify thread lifetime', 'ThreadGroup.scheduler', false),
  { ...t('duration', 'Duration (seconds)', 'ThreadGroup.duration', ''), show: (p) => p.scheduler === true },
  { ...t('delay', 'Startup delay (seconds)', 'ThreadGroup.delay', ''), show: (p) => p.scheduler === true },
  sel('executor', 'k6 executor', [['auto', 'Automatic (JMeter semantics)'], ['constant-arrival-rate', 'Constant throughput (arrival rate)'], ['ramping-arrival-rate', 'Ramping arrival rate'], ['shared-iterations', 'Shared iterations']], undefined, 'auto'),
  { ...t('rate', 'Iterations per second', undefined, '10', 'Arrival-rate executors: the iterations started per second (open model).'), show: (p) => String(p.executor).includes('arrival') },
  { ...t('maxVUs', 'Max VUs for arrivals', undefined, '', 'Arrival-rate executors: VUs k6 may add when the system slows down (empty: 2 × threads).'), show: (p) => String(p.executor).includes('arrival') },
];

export const TYPES: ElementType[] = [
  /* ---------- plan and thread groups ---------- */
  {
    type: 'TestPlan', label: 'Test Plan', category: 'plan', jmx: { tag: 'TestPlan', guiclass: 'TestPlanGui', testclass: 'TestPlan' },
    help: 'The root. Its variables are set before every thread group; thread groups run in parallel unless "run consecutively".',
    fields: [
      kv('variables', 'User Defined Variables'),
      b('serialize', 'Run Thread Groups consecutively', 'TestPlan.serialize_threadgroups', false),
      b('tearDownOnShutdown', 'Run tearDown Thread Groups after shutdown of main threads', 'TestPlan.tearDown_on_shutdown', true),
      b('functionalMode', 'Functional test mode (record every sample in the results tree)', 'TestPlan.functional_mode', false),
      kv('properties', 'Properties (like -J name=value: read with ${__P(name)})'),
      kv('thresholds', 'Pass/fail criteria (k6 thresholds)', [{ key: 'metric', label: 'Metric (dmeter_sample, dmeter_errors, dmeter_sample{name:Login}, …)' }, { key: 'expr', label: 'Condition (p(95)<500, rate<0.01, …)' }, { key: 'abort', label: 'Stop the test when it fails', bool: true }]),
    ],
  },
  { type: 'ThreadGroup', label: 'Thread Group', category: 'threads', jmx: { tag: 'ThreadGroup', guiclass: 'ThreadGroupGui', testclass: 'ThreadGroup' }, help: 'Virtual users running the children in a loop. Ramp-up staggers the start of each thread; a lifetime becomes a k6 duration.', fields: threadFields },
  { type: 'SetupThreadGroup', label: 'setUp Thread Group', category: 'threads', jmx: { tag: 'SetupThreadGroup', guiclass: 'SetupThreadGroupGui', testclass: 'SetupThreadGroup' }, help: 'Runs before the other thread groups (a k6 scenario that the others start after).', fields: threadFields.filter((f) => f.key !== 'executor' && f.key !== 'rate' && f.key !== 'maxVUs') },
  { type: 'PostThreadGroup', label: 'tearDown Thread Group', category: 'threads', jmx: { tag: 'PostThreadGroup', guiclass: 'PostThreadGroupGui', testclass: 'PostThreadGroup' }, help: 'Runs after the other thread groups have finished.', fields: threadFields.filter((f) => f.key !== 'executor' && f.key !== 'rate' && f.key !== 'maxVUs') },
  {
    type: 'OpenModelThreadGroup', label: 'Arrivals Thread Group (open model)', category: 'threads', jmx: { tag: 'OpenModelThreadGroup', guiclass: 'OpenModelThreadGroupGui', testclass: 'OpenModelThreadGroup' },
    help: 'Starts iterations at a rate whatever the response times (k6 ramping-arrival-rate). Schedule as in JMeter: rate(10/sec) random_arrivals(1 min) rate(50/sec) random_arrivals(5 min) pause(30 s).',
    fields: [onError, t('schedule', 'Schedule', 'OpenModelThreadGroup.schedule', 'rate(0/sec) random_arrivals(30 sec) rate(10/sec) random_arrivals(1 min) rate(10/sec)'), t('maxVUs', 'Max VUs (k6 grows the pool up to this)', undefined, '100'), t('preAllocatedVUs', 'Pre-allocated VUs', undefined, '10'), t('randomSeed', 'Random seed', 'OpenModelThreadGroup.random_seed', '')],
  },

  /* ---------- samplers ---------- */
  {
    type: 'HttpRequest', label: 'HTTP Request', category: 'sampler', jmx: { tag: 'HTTPSamplerProxy', guiclass: 'HttpTestSampleGui', testclass: 'HTTPSamplerProxy' },
    help: 'An HTTP request (k6 http.request). Empty protocol, server, port or path take the HTTP Request Defaults in scope.',
    fields: [
      t('protocol', 'Protocol', 'HTTPSampler.protocol', '', 'http or https (empty: defaults, else http)'), t('domain', 'Server name or IP', 'HTTPSampler.domain'), t('port', 'Port', 'HTTPSampler.port'),
      sel('method', 'Method', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].map((m) => [m, m] as [string, string]), 'HTTPSampler.method', 'GET'),
      t('path', 'Path', 'HTTPSampler.path', '/'), t('contentEncoding', 'Content encoding', 'HTTPSampler.contentEncoding'),
      b('followRedirects', 'Follow redirects', 'HTTPSampler.follow_redirects', true), b('useKeepalive', 'Use KeepAlive', 'HTTPSampler.use_keepalive', true),
      b('multipart', 'Use multipart/form-data', 'HTTPSampler.DO_MULTIPART_POST', false),
      sel('bodyMode', 'Send', [['params', 'Parameters'], ['raw', 'Body data']], undefined, 'params'),
      { ...kv('params', 'Parameters', [{ key: 'name', label: 'Name' }, { key: 'value', label: 'Value' }, { key: 'encode', label: 'URL-encode?', bool: true }]), show: (p) => p.bodyMode !== 'raw' },
      { ...code('body', 'Body data'), show: (p) => p.bodyMode === 'raw' },
      kv('files', 'Files to upload', [{ key: 'path', label: 'File path' }, { key: 'param', label: 'Parameter name' }, { key: 'mime', label: 'MIME type' }]),
      t('connectTimeout', 'Connect timeout (ms)', 'HTTPSampler.connect_timeout'), t('responseTimeout', 'Response timeout (ms)', 'HTTPSampler.response_timeout'),
    ],
  },
  {
    type: 'GraphQLRequest', label: 'GraphQL HTTP Request', category: 'sampler', jmx: { tag: 'HTTPSamplerProxy', guiclass: 'GraphQLHTTPSamplerGui', testclass: 'HTTPSamplerProxy' },
    help: 'A GraphQL query or mutation POSTed as JSON; a "no errors" check is added.',
    fields: [
      t('protocol', 'Protocol', 'HTTPSampler.protocol', 'https'), t('domain', 'Server name or IP', 'HTTPSampler.domain', 'example.com'), t('port', 'Port', 'HTTPSampler.port'), t('path', 'Path', 'HTTPSampler.path', '/graphql'),
      sel('method', 'Method', [['POST', 'POST'], ['GET', 'GET']], 'HTTPSampler.method', 'POST'),
      t('operationName', 'Operation name', 'GraphQLHTTPSampler.operationName'), code('query', 'Query', 'GraphQLHTTPSampler.query'), code('variables', 'Variables (JSON)', 'GraphQLHTTPSampler.variables'),
      b('followRedirects', 'Follow redirects', 'HTTPSampler.follow_redirects', true), t('responseTimeout', 'Response timeout (ms)', 'HTTPSampler.response_timeout'),
    ],
  },
  {
    type: 'SoapRequest', label: 'SOAP/XML-RPC Request', category: 'sampler', jmx: { tag: 'HTTPSamplerProxy', guiclass: 'HttpTestSampleGui', testclass: 'HTTPSamplerProxy' },
    help: 'A SOAP 1.1 / 1.2 envelope (or an XML-RPC call) POSTed with the right Content-Type and SOAPAction. In JMX: an HTTP Request with a body and a header manager.',
    fields: [
      t('url', 'URL', undefined, 'https://example.com/soap'), sel('version', 'SOAP version', [['1.1', '1.1 (text/xml + SOAPAction)'], ['1.2', '1.2 (application/soap+xml; action)'], ['xmlrpc', 'XML-RPC (text/xml)']], undefined, '1.1'),
      t('action', 'SOAPAction'), code('envelope', 'Envelope / XML body'), t('responseTimeout', 'Response timeout (ms)', 'HTTPSampler.response_timeout'),
    ],
  },
  {
    type: 'GrpcRequest', label: 'gRPC Request', category: 'sampler', jmx: { tag: 'JSR223Sampler', guiclass: 'TestBeanGUI', testclass: 'JSR223Sampler' },
    help: 'A unary gRPC call (k6/net/grpc) with .proto files or server reflection. In JMX: the jmeter-grpc-request plugin\'s sampler when imported from it, else a stock JSR223 Sampler that carries the settings.',
    fields: [
      t('host', 'Host', undefined, 'grpcb.in'), t('port', 'Port', undefined, '9001'), t('method', 'Full method (package.Service/Method)'), code('request', 'Request (JSON)'),
      t('metadata', 'Metadata (key:value, comma separated)'), b('tls', 'TLS', undefined, true), b('reflect', 'Use server reflection', undefined, true),
      t('protoFolder', 'Proto files folder / files (comma separated)'), t('importPaths', 'Import paths (comma separated)'), t('deadline', 'Deadline (ms)', undefined, '10000'),
    ],
  },
  {
    type: 'WebSocketRequest', label: 'WebSocket Request-Response', category: 'sampler', jmx: { tag: 'JSR223Sampler', guiclass: 'TestBeanGUI', testclass: 'JSR223Sampler' },
    help: 'Opens a WebSocket, sends the messages in order and waits for the expected replies (k6/ws; round trips in ws_rtt). Expect * waits for any message.',
    fields: [t('url', 'URL', undefined, 'wss://example.com/socket'), kv('messages', 'Messages', [{ key: 'send', label: 'Send' }, { key: 'expect', label: 'Then wait for a message containing' }]), kv('headers', 'Headers'), t('sessionSeconds', 'Close after (seconds)', undefined, '5')],
  },
  { type: 'JsSampler', label: 'JSR223 Sampler (JavaScript)', category: 'sampler', jmx: { tag: 'JSR223Sampler', guiclass: 'TestBeanGUI', testclass: 'JSR223Sampler' }, help: 'Your JavaScript, timed as a sample. Set SampleResult.setSuccessful(false) to fail it.', fields: jsFields('Runs as a sample.') },
  { type: 'DebugSampler', label: 'Debug Sampler', category: 'sampler', jmx: { tag: 'DebugSampler', guiclass: 'TestBeanGUI', testclass: 'DebugSampler' }, help: 'Shows the thread\'s variables in View Results Tree.', fields: [b('displayVariables', 'JMeter variables', 'displayJMeterVariables', true), b('displayProperties', 'JMeter properties', 'displayJMeterProperties', false)] },
  {
    type: 'FlowControlAction', label: 'Flow Control Action', category: 'sampler', jmx: { tag: 'TestAction', guiclass: 'TestActionGui', testclass: 'TestAction' },
    help: 'Pause, or stop the thread / test, or go to the next loop.',
    fields: [sel('action', 'Action', [['1', 'Pause'], ['0', 'Stop'], ['2', 'Stop now'], ['3', 'Go to next iteration of thread loop'], ['5', 'Break current loop']], 'ActionProcessor.action', '1', 'int'), sel('target', 'Target', [['0', 'Current thread'], ['2', 'All threads']], 'ActionProcessor.target', '0', 'int'), t('duration', 'Pause (ms)', 'ActionProcessor.duration', '1000')],
  },

  /* ---------- logic controllers ---------- */
  { type: 'SimpleController', label: 'Simple Controller', category: 'controller', jmx: { tag: 'GenericController', guiclass: 'LogicControllerGui', testclass: 'GenericController' }, help: 'Groups elements.', fields: [] },
  { type: 'LoopController', label: 'Loop Controller', category: 'controller', jmx: { tag: 'LoopController', guiclass: 'LoopControlPanel', testclass: 'LoopController' }, help: 'Runs its children N times (-1: forever).', fields: [t('loops', 'Loop count', 'LoopController.loops', '1')] },
  {
    type: 'IfController', label: 'If Controller', category: 'controller', jmx: { tag: 'IfController', guiclass: 'IfControllerPanel', testclass: 'IfController' },
    help: 'Runs its children when the condition holds. Condition: JavaScript after ${var} substitution, e.g. "${status}" == "ok"; or, with "variable expression", a value that must be true (${__jexl3(...)}).',
    fields: [t('condition', 'Condition', 'IfController.condition', '"${var}" == "value"'), b('useExpression', 'Interpret condition as variable expression', 'IfController.useExpression', false), b('evaluateAll', 'Evaluate for all children', 'IfController.evaluateAll', false)],
  },
  { type: 'WhileController', label: 'While Controller', category: 'controller', jmx: { tag: 'WhileController', guiclass: 'WhileControllerGui', testclass: 'WhileController' }, help: 'Repeats its children until the condition is "false" (blank or LAST: until a sample fails).', fields: [t('condition', 'Condition', 'WhileController.condition', '')] },
  { type: 'TransactionController', label: 'Transaction Controller', category: 'controller', jmx: { tag: 'TransactionController', guiclass: 'TransactionControllerGui', testclass: 'TransactionController' }, help: 'Times its children as one transaction (dmeter_tx), failed when one of them fails.', fields: [b('includeTimers', 'Include duration of timers and pre/post processors', 'TransactionController.includeTimers', false), b('parent', 'Generate parent sample', 'TransactionController.parent', false)] },
  { type: 'RandomController', label: 'Random Controller', category: 'controller', jmx: { tag: 'RandomController', guiclass: 'RandomControlGui', testclass: 'RandomController' }, help: 'Runs one child, picked at random, each time.', fields: [] },
  { type: 'RandomOrderController', label: 'Random Order Controller', category: 'controller', jmx: { tag: 'RandomOrderController', guiclass: 'RandomOrderControllerGui', testclass: 'RandomOrderController' }, help: 'Runs all its children in a random order.', fields: [] },
  { type: 'InterleaveController', label: 'Interleave Controller', category: 'controller', jmx: { tag: 'InterleaveControl', guiclass: 'InterleaveControlGui', testclass: 'InterleaveControl' }, help: 'Runs one child per pass, in turn.', fields: [] },
  {
    type: 'ThroughputController', label: 'Throughput Controller', category: 'controller', jmx: { tag: 'ThroughputController', guiclass: 'ThroughputControllerGui', testclass: 'ThroughputController' },
    help: 'Runs its children a percentage of the time, or a total number of times.',
    fields: [sel('style', 'Based on', [['1', 'Percent executions'], ['0', 'Total executions']], 'ThroughputController.style', '1', 'int'), t('percent', 'Percent', undefined, '50'), t('max', 'Total executions', 'ThroughputController.maxThroughput', '1', undefined, 'int'), b('perThread', 'Per user', 'ThroughputController.perThread', true)],
  },
  { type: 'OnceOnlyController', label: 'Once Only Controller', category: 'controller', jmx: { tag: 'OnceOnlyController', guiclass: 'OnceOnlyControllerGui', testclass: 'OnceOnlyController' }, help: 'Runs its children on the first iteration of each thread only (e.g. a login).', fields: [] },
  { type: 'SwitchController', label: 'Switch Controller', category: 'controller', jmx: { tag: 'SwitchController', guiclass: 'SwitchControllerGui', testclass: 'SwitchController' }, help: 'Runs the child at the index (from 0) or with the name given.', fields: [t('value', 'Switch value', 'SwitchController.value', '0')] },
  { type: 'ForEachController', label: 'ForEach Controller', category: 'controller', jmx: { tag: 'ForeachController', guiclass: 'ForeachControlPanel', testclass: 'ForeachController' }, help: 'Loops over variables prefix_1, prefix_2… (e.g. from an extractor with match no. -1), each in turn as the output variable.', fields: [t('input', 'Input variable prefix', 'ForeachController.inputVal'), t('output', 'Output variable name', 'ForeachController.returnVal'), b('separator', 'Add "_" before number', 'ForeachController.useSeparator', true), t('start', 'Start index (exclusive)', 'ForeachController.startIndex', ''), t('end', 'End index (inclusive)', 'ForeachController.endIndex', '')] },
  { type: 'ModuleController', label: 'Module Controller', category: 'controller', jmx: { tag: 'ModuleController', guiclass: 'ModuleControllerGui', testclass: 'ModuleController' }, help: 'Runs another part of the plan (usually a Test Fragment) in its place.', fields: [t('target', 'Module (path: Test Plan/Fragment/…)', undefined, '')] },
  { type: 'IncludeController', label: 'Include Controller', category: 'controller', jmx: { tag: 'IncludeController', guiclass: 'IncludeControllerGui', testclass: 'IncludeController' }, help: 'Includes the test elements of another .jmx file (its Test Fragment or first controllers).', fields: [t('path', 'File (.jmx, relative to this plan)', 'IncludeController.includepath', '')] },
  { type: 'TestFragment', label: 'Test Fragment', category: 'fragment', jmx: { tag: 'TestFragmentController', guiclass: 'TestFragmentControllerGui', testclass: 'TestFragmentController' }, help: 'A reusable part run only through Module / Include Controllers.', fields: [] },

  /* ---------- config elements ---------- */
  {
    type: 'HttpDefaults', label: 'HTTP Request Defaults', category: 'config', jmx: { tag: 'ConfigTestElement', guiclass: 'HttpDefaultsGui', testclass: 'ConfigTestElement' },
    help: 'Protocol, server, port, path prefix, parameters and timeouts used by HTTP Requests in scope that leave them empty.',
    fields: [t('protocol', 'Protocol', 'HTTPSampler.protocol', 'https'), t('domain', 'Server name or IP', 'HTTPSampler.domain'), t('port', 'Port', 'HTTPSampler.port'), t('path', 'Path', 'HTTPSampler.path'), t('contentEncoding', 'Content encoding', 'HTTPSampler.contentEncoding'), kv('params', 'Parameters'), t('connectTimeout', 'Connect timeout (ms)', 'HTTPSampler.connect_timeout'), t('responseTimeout', 'Response timeout (ms)', 'HTTPSampler.response_timeout')],
  },
  { type: 'HeaderManager', label: 'HTTP Header Manager', category: 'config', jmx: { tag: 'HeaderManager', guiclass: 'HeaderPanel', testclass: 'HeaderManager' }, help: 'Headers added to the HTTP requests in scope (closer managers win).', fields: [kv('headers', 'Headers')] },
  { type: 'CookieManager', label: 'HTTP Cookie Manager', category: 'config', jmx: { tag: 'CookieManager', guiclass: 'CookiePanel', testclass: 'CookieManager' }, help: 'Cookies kept per user (k6 cookie jar); cleared each iteration when asked.', fields: [b('clearEachIteration', 'Clear cookies each iteration', 'CookieManager.clearEachIteration', false), kv('cookies', 'User-defined cookies', [{ key: 'name', label: 'Name' }, { key: 'value', label: 'Value' }, { key: 'domain', label: 'Domain' }, { key: 'path', label: 'Path' }, { key: 'secure', label: 'Secure', bool: true }])] },
  {
    type: 'CsvDataSet', label: 'CSV Data Set Config', category: 'config', jmx: { tag: 'CSVDataSet', guiclass: 'TestBeanGUI', testclass: 'CSVDataSet' },
    help: 'A new line each iteration into the variables (k6 SharedArray: loaded once, shared memory). All threads: lines in order across all users (and all nodes); per thread: each user reads its own way.',
    fields: [t('filename', 'Filename (relative to the plan)', 'filename'), t('fileEncoding', 'File encoding', 'fileEncoding', 'UTF-8'), t('variableNames', 'Variable names (comma-delimited; empty: first line)', 'variableNames'), b('ignoreFirstLine', 'Ignore first line', 'ignoreFirstLine', false), t('delimiter', 'Delimiter', 'delimiter', ','), b('quotedData', 'Allow quoted data', 'quotedData', false), b('recycle', 'Recycle on EOF', 'recycle', true), b('stopThread', 'Stop thread on EOF', 'stopThread', false), sel('shareMode', 'Sharing mode', [['shareMode.all', 'All threads'], ['shareMode.group', 'Current thread group'], ['shareMode.thread', 'Current thread']], 'shareMode', 'shareMode.all')],
  },
  { type: 'UserDefinedVariables', label: 'User Defined Variables', category: 'config', jmx: { tag: 'Arguments', guiclass: 'ArgumentsPanel', testclass: 'Arguments' }, help: 'Variables set at the start of each thread.', fields: [kv('variables', 'Variables')] },
  { type: 'Counter', label: 'Counter', category: 'config', jmx: { tag: 'CounterConfig', guiclass: 'CounterConfigGui', testclass: 'CounterConfig' }, help: 'A number that grows each iteration: per user, or across all users.', fields: [t('start', 'Starting value', 'CounterConfig.start', '1'), t('incr', 'Increment', 'CounterConfig.incr', '1'), t('end', 'Maximum value', 'CounterConfig.end'), t('format', 'Number format (e.g. 000)', 'CounterConfig.format'), t('name', 'Exported variable name', 'CounterConfig.name', 'counter'), b('perUser', 'Track counter independently for each user', 'CounterConfig.per_user', false), b('resetOnIteration', 'Reset counter on each thread group iteration', 'CounterConfig.reset_on_tg_iteration', false)] },
  { type: 'RandomVariable', label: 'Random Variable', category: 'config', jmx: { tag: 'RandomVariableConfig', guiclass: 'TestBeanGUI', testclass: 'RandomVariableConfig' }, help: 'A random number each iteration.', fields: [t('variableName', 'Variable name', 'variableName', 'rnd'), t('outputFormat', 'Output format (e.g. USER_000)', 'outputFormat'), t('minimumValue', 'Minimum', 'minimumValue', '1'), t('maximumValue', 'Maximum', 'maximumValue', '100'), t('randomSeed', 'Seed', 'randomSeed'), b('perThread', 'Per thread (user)', 'perThread', false)] },
  { type: 'AuthManager', label: 'HTTP Authorization Manager', category: 'config', jmx: { tag: 'AuthManager', guiclass: 'AuthPanel', testclass: 'AuthManager' }, help: 'Basic or Digest credentials for URLs starting with a prefix. Passwords never go into the files: use ${__env(NAME)} with a secret.', fields: [kv('auth', 'Credentials', [{ key: 'url', label: 'Base URL' }, { key: 'username', label: 'Username' }, { key: 'password', label: 'Password (${__env(SECRET)})' }, { key: 'mechanism', label: 'Mechanism', options: [['BASIC', 'BASIC'], ['DIGEST', 'DIGEST']] }])] },

  /* ---------- pre- and post-processors ---------- */
  { type: 'JsPreProcessor', label: 'JSR223 PreProcessor (JavaScript)', category: 'pre', jmx: { tag: 'JSR223PreProcessor', guiclass: 'TestBeanGUI', testclass: 'JSR223PreProcessor' }, help: 'JavaScript run before each sampler in scope.', fields: jsFields('Runs before each sampler in scope.') },
  {
    type: 'JsonExtractor', label: 'JSON Extractor', category: 'post', jmx: { tag: 'JSONPostProcessor', guiclass: 'JSONPostProcessorGui', testclass: 'JSONPostProcessor' },
    help: 'JSONPath into variables. Match no.: 0 random, n the nth, -1 all (name_1…, name_matchNr). Several names and paths separated by ;.',
    fields: [t('names', 'Names of created variables', 'JSONPostProcessor.referenceNames'), t('paths', 'JSON Path expressions', 'JSONPostProcessor.jsonPathExprs', '$.id'), t('matchNumbers', 'Match No.', 'JSONPostProcessor.match_numbers', '1'), t('defaults', 'Default values', 'JSONPostProcessor.defaultValues', 'NOT_FOUND'), b('concat', 'Compute concatenation var (name_ALL)', 'JSONPostProcessor.compute_concat', false)],
  },
  {
    type: 'RegexExtractor', label: 'Regular Expression Extractor', category: 'post', jmx: { tag: 'RegexExtractor', guiclass: 'RegexExtractorGui', testclass: 'RegexExtractor' },
    help: 'A regular expression into a variable; the template picks groups ($1$).',
    fields: [sel('field', 'Field to check', [['false', 'Body'], ['true', 'Response headers'], ['request_headers', 'Request headers'], ['URL', 'URL'], ['code', 'Response code'], ['message', 'Response message']], 'RegexExtractor.useHeaders', 'false'), t('refname', 'Name of created variable', 'RegexExtractor.refname'), t('regex', 'Regular expression', 'RegexExtractor.regex'), t('template', 'Template', 'RegexExtractor.template', '$1$'), t('matchNumber', 'Match No. (0 random, -1 all)', 'RegexExtractor.match_number', '1'), t('default', 'Default value', 'RegexExtractor.default'), b('defaultEmpty', 'Use empty default value', 'RegexExtractor.default_empty_value', false)],
  },
  {
    type: 'XPathExtractor', label: 'XPath Extractor', category: 'post', jmx: { tag: 'XPath2Extractor', guiclass: 'XPath2ExtractorGui', testclass: 'XPath2Extractor' },
    help: 'An XPath (//a/b, /a/b/@attr, * wildcard) into a variable, by local name.',
    fields: [t('refname', 'Name of created variable', 'XPathExtractor2.refname'), t('xpath', 'XPath query', 'XPathExtractor2.xpathQuery', '//'), t('matchNumber', 'Match No.', 'XPathExtractor2.matchNumber', '1'), t('default', 'Default value', 'XPathExtractor2.default')],
  },
  {
    type: 'BoundaryExtractor', label: 'Boundary Extractor', category: 'post', jmx: { tag: 'BoundaryExtractor', guiclass: 'BoundaryExtractorGui', testclass: 'BoundaryExtractor' },
    help: 'The text between a left and a right boundary.',
    fields: [sel('field', 'Field to check', [['false', 'Body'], ['true', 'Response headers'], ['URL', 'URL'], ['code', 'Response code'], ['message', 'Response message']], 'BoundaryExtractor.useHeaders', 'false'), t('refname', 'Name of created variable', 'BoundaryExtractor.refname'), t('left', 'Left boundary', 'BoundaryExtractor.lboundary'), t('right', 'Right boundary', 'BoundaryExtractor.rboundary'), t('matchNumber', 'Match No.', 'BoundaryExtractor.match_number', '1'), t('default', 'Default value', 'BoundaryExtractor.default'), b('defaultEmpty', 'Use empty default value', 'BoundaryExtractor.default_empty_value', false)],
  },
  { type: 'JsPostProcessor', label: 'JSR223 PostProcessor (JavaScript)', category: 'post', jmx: { tag: 'JSR223PostProcessor', guiclass: 'TestBeanGUI', testclass: 'JSR223PostProcessor' }, help: 'JavaScript run after each sampler in scope (prev is the sample).', fields: jsFields('Runs after each sampler in scope.') },

  /* ---------- assertions ---------- */
  {
    type: 'ResponseAssertion', label: 'Response Assertion', category: 'assertion', jmx: { tag: 'ResponseAssertion', guiclass: 'AssertionGui', testclass: 'ResponseAssertion' },
    help: 'The response (body, code, message, headers or URL) contains / matches / equals the patterns. A failed assertion fails the sample (a k6 check too).',
    fields: [
      sel('field', 'Field to test', [['Assertion.response_data', 'Text response'], ['Assertion.response_code', 'Response code'], ['Assertion.response_message', 'Response message'], ['Assertion.response_headers', 'Response headers'], ['Assertion.request_headers', 'Request headers'], ['Assertion.sample_label', 'URL sampled'], ['Assertion.request_data', 'Request data']], 'Assertion.test_field', 'Assertion.response_data'),
      sel('rule', 'Pattern matching rule', [['contains', 'Contains (regex)'], ['matches', 'Matches (regex)'], ['equals', 'Equals'], ['substring', 'Substring']], undefined, 'substring'),
      b('not', 'Not', undefined, false), b('or', 'Or (any pattern)', undefined, false), b('assumeSuccess', 'Ignore status (assume success)', 'Assertion.assume_success', false),
      kv('patterns', 'Patterns to test', [{ key: 'value', label: 'Pattern' }]), t('message', 'Custom failure message', 'Assertion.custom_message'),
    ],
  },
  { type: 'JsonAssertion', label: 'JSON Assertion', category: 'assertion', jmx: { tag: 'JSONPathAssertion', guiclass: 'JSONPathAssertionGui', testclass: 'JSONPathAssertion' }, help: 'A JSONPath exists, or its value equals (or matches) the expected value.', fields: [t('path', 'Assert JSON Path exists', 'JSON_PATH', '$.'), b('validate', 'Additionally assert value', 'JSONVALIDATION', false), b('regex', 'Match as regular expression', 'ISREGEX', false), t('expected', 'Expected value', 'EXPECTED_VALUE'), b('expectNull', 'Expect null', 'EXPECT_NULL', false), b('invert', 'Invert assertion', 'INVERT', false)] },
  { type: 'XPathAssertion', label: 'XPath Assertion', category: 'assertion', jmx: { tag: 'XPath2Assertion', guiclass: 'XPath2AssertionGui', testclass: 'XPath2Assertion' }, help: 'The XPath finds something in the XML response (or, inverted, does not).', fields: [t('xpath', 'XPath', 'XPath.xpath', '/'), b('negate', 'Invert assertion', 'XPath.negate', false)] },
  { type: 'DurationAssertion', label: 'Duration Assertion', category: 'assertion', jmx: { tag: 'DurationAssertion', guiclass: 'DurationAssertionGui', testclass: 'DurationAssertion' }, help: 'The sample took at most this long.', fields: [t('duration', 'Duration (ms)', 'DurationAssertion.duration', '1000')] },
  { type: 'SizeAssertion', label: 'Size Assertion', category: 'assertion', jmx: { tag: 'SizeAssertion', guiclass: 'SizeAssertionGui', testclass: 'SizeAssertion' }, help: 'The response size compared with a number of bytes.', fields: [sel('field', 'Apply to', [['SizeAssertion.response_network_size', 'Full response'], ['SizeAssertion.response_headers', 'Response headers'], ['SizeAssertion.response_data', 'Response body'], ['SizeAssertion.response_code', 'Response code'], ['SizeAssertion.response_message', 'Response message']], 'Assertion.test_field', 'SizeAssertion.response_network_size'), sel('operator', 'Type of comparison', [['1', '='], ['2', '!='], ['3', '>'], ['4', '<'], ['5', '>='], ['6', '<=']], 'SizeAssertion.operator', '1', 'int'), t('size', 'Size (bytes)', 'SizeAssertion.size', '')] },
  { type: 'JsAssertion', label: 'JSR223 Assertion (JavaScript)', category: 'assertion', jmx: { tag: 'JSR223Assertion', guiclass: 'TestBeanGUI', testclass: 'JSR223Assertion' }, help: 'JavaScript that calls AssertionResult.setFailure(true) / setFailureMessage(...) to fail the sample.', fields: jsFields('Checks the sample.') },

  /* ---------- timers ---------- */
  { type: 'ConstantTimer', label: 'Constant Timer', category: 'timer', jmx: { tag: 'ConstantTimer', guiclass: 'ConstantTimerGui', testclass: 'ConstantTimer' }, help: 'Waits before each sampler in scope.', fields: [t('delay', 'Thread delay (ms)', 'ConstantTimer.delay', '300')] },
  { type: 'UniformRandomTimer', label: 'Uniform Random Timer', category: 'timer', jmx: { tag: 'UniformRandomTimer', guiclass: 'UniformRandomTimerGui', testclass: 'UniformRandomTimer' }, help: 'Waits offset + a uniform random part.', fields: [t('range', 'Random delay maximum (ms)', 'RandomTimer.range', '100'), t('delay', 'Constant delay offset (ms)', 'ConstantTimer.delay', '0')] },
  { type: 'GaussianRandomTimer', label: 'Gaussian Random Timer', category: 'timer', jmx: { tag: 'GaussianRandomTimer', guiclass: 'GaussianRandomTimerGui', testclass: 'GaussianRandomTimer' }, help: 'Waits offset + a normally distributed part.', fields: [t('range', 'Deviation (ms)', 'RandomTimer.range', '100'), t('delay', 'Constant delay offset (ms)', 'ConstantTimer.delay', '300')] },
  { type: 'PoissonRandomTimer', label: 'Poisson Random Timer', category: 'timer', jmx: { tag: 'PoissonRandomTimer', guiclass: 'PoissonRandomTimerGui', testclass: 'PoissonRandomTimer' }, help: 'Waits offset + a Poisson-distributed part.', fields: [t('range', 'Lambda (ms)', 'RandomTimer.range', '100'), t('delay', 'Constant delay offset (ms)', 'ConstantTimer.delay', '300')] },
  { type: 'ConstantThroughputTimer', label: 'Constant Throughput Timer', category: 'timer', jmx: { tag: 'ConstantThroughputTimer', guiclass: 'TestBeanGUI', testclass: 'ConstantThroughputTimer' }, help: 'Paces samplers to a target throughput (samples per minute). For an exact rate, use an Arrivals Thread Group or a constant-throughput executor.', fields: [t('throughput', 'Target throughput (samples per minute)', undefined, '60'), sel('calcMode', 'Based on', [['0', 'This thread only'], ['1', 'All active threads'], ['2', 'All active threads in current thread group'], ['3', 'All active threads (shared)'], ['4', 'All active threads in current thread group (shared)']], 'calcMode', '0', 'int')] },

  /* ---------- listeners ---------- */
  { type: 'ViewResultsTree', label: 'View Results Tree', category: 'listener', jmx: { tag: 'ResultCollector', guiclass: 'ViewResultsFullVisualizer', testclass: 'ResultCollector' }, help: 'Keeps full request/response pairs of sampled requests (bounded) for the run view.', fields: [b('errorsOnly', 'Log/display only errors', 'ResultCollector.error_logging', false), t('maxSamples', 'Keep at most (samples)', undefined, '100'), t('maxBody', 'Body bytes kept', undefined, '16384'), b('debug', 'Debug mode: every sample of the first user, with variables', undefined, false)] },
  { type: 'SummaryReport', label: 'Summary Report', category: 'listener', jmx: { tag: 'ResultCollector', guiclass: 'SummaryReport', testclass: 'ResultCollector' }, help: 'Per-label table: samples, average, min, max, std. dev., error %, throughput, KB/s.', fields: [] },
  { type: 'AggregateReport', label: 'Aggregate Report', category: 'listener', jmx: { tag: 'ResultCollector', guiclass: 'StatVisualizer', testclass: 'ResultCollector' }, help: 'Per-label table with median and 90/95/99 % lines.', fields: [] },
  { type: 'ResponseTimeGraph', label: 'Response Time Graph', category: 'listener', jmx: { tag: 'ResultCollector', guiclass: 'RespTimeGraphVisualizer', testclass: 'ResultCollector' }, help: 'Response time per label over time.', fields: [] },

  { type: 'Unsupported', label: 'Unsupported element (kept)', category: 'unsupported', jmx: { tag: '', guiclass: '', testclass: '' }, help: 'A JMeter element Dmeter does not run. It is kept as it was and written back to the .jmx unchanged.', fields: [], hidden: true },
];

export const TYPE = new Map(TYPES.map((x) => [x.type, x]));

/** What a parent of each category can hold. */
export const CONTAINS: Record<Category, Category[]> = {
  plan: ['threads', 'fragment', 'config', 'timer', 'pre', 'post', 'assertion', 'listener', 'unsupported'],
  threads: ['sampler', 'controller', 'config', 'timer', 'pre', 'post', 'assertion', 'listener', 'unsupported'],
  controller: ['sampler', 'controller', 'config', 'timer', 'pre', 'post', 'assertion', 'listener', 'unsupported'],
  fragment: ['sampler', 'controller', 'config', 'timer', 'pre', 'post', 'assertion', 'listener', 'unsupported'],
  sampler: ['config', 'timer', 'pre', 'post', 'assertion', 'listener', 'unsupported'],
  config: [], pre: [], post: [], assertion: [], timer: [], listener: [], unsupported: [],
};

export const CATEGORY_LABEL: Record<Category, string> = {
  plan: 'Test Plan', threads: 'Threads (Users)', sampler: 'Sampler', controller: 'Logic Controller', fragment: 'Test Fragment', config: 'Config Element', pre: 'Pre Processor', post: 'Post Processor', assertion: 'Assertion', timer: 'Timer', listener: 'Listener', unsupported: 'Unsupported',
};

export function canContain(parentType: string, childType: string): boolean {
  const p = TYPE.get(parentType), c = TYPE.get(childType);
  return !!p && !!c && CONTAINS[p.category].includes(c.category);
}

/** Default property values of a type. */
export function defaults(type: string): Record<string, PropValue> {
  const out: Record<string, PropValue> = {};
  for (const f of TYPE.get(type)?.fields ?? []) out[f.key] = f.kind === 'table' ? [] : f.def ?? (f.kind === 'bool' ? false : '');
  return out;
}
