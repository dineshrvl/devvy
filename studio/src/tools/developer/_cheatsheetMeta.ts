/**
 * The list of cheat sheets: names, groups and search words only. Small, because the tool definition
 * (cheatsheets.ts, in app-main) builds its search aliases from it. The sheets themselves are in
 * _cheatsheets/<id>.md and load one at a time when opened (_CheatsheetsView.tsx).
 */
export type CheatGroup = 'Languages' | 'Web' | 'Tools' | 'Data' | 'Cloud' | 'Networking' | 'Formats' | 'Productivity' | 'Computer science';
export const CHEAT_GROUPS: CheatGroup[] = ['Languages', 'Web', 'Tools', 'Data', 'Cloud', 'Networking', 'Formats', 'Productivity', 'Computer science'];

/** How the entries of a sheet can be tried: in the app, on the engine, or not at all (copy only). */
export type RunKind =
  | 'js' | 'ts' | 'python' | 'sql' | 'regex' | 'jq' | 'json' | 'yaml' | 'cron' | 'html' | 'css' | 'markdown'
  /** Complete programs, run by the Devvy engine with the compiler installed on this computer. */
  | 'go' | 'rust' | 'java';

export interface CheatMeta {
  id: string; name: string; group: CheatGroup;
  /** Words people search for, besides the name. */
  keywords: string[];
  /** Short line under the name in the list. */
  blurb: string;
  /** Badge: what can run here. */
  runs?: string;
}

export const CHEATSHEETS: CheatMeta[] = [
  { id: 'javascript', name: 'JavaScript', group: 'Languages', keywords: ['js', 'ecmascript', 'es2025', 'node', 'array methods', 'promise', 'async await'], blurb: 'Modern syntax, arrays, objects, async', runs: 'Runs in the app' },
  { id: 'typescript', name: 'TypeScript', group: 'Languages', keywords: ['ts', 'types', 'generics', 'utility types', 'interface'], blurb: 'Types, generics, utility types, narrowing', runs: 'Runs in the app' },
  { id: 'python', name: 'Python', group: 'Languages', keywords: ['py', 'python3', 'list comprehension', 'dict', 'dataclass', 'f-string'], blurb: 'Syntax, collections, comprehensions, typing', runs: 'Runs in the app (Pyodide)' },
  { id: 'go', name: 'Go', group: 'Languages', keywords: ['golang', 'goroutine', 'channel', 'slices', 'maps', 'error handling'], blurb: 'Types, slices, maps, errors, goroutines', runs: 'Programs run on the engine' },
  { id: 'rust', name: 'Rust', group: 'Languages', keywords: ['cargo', 'ownership', 'borrow', 'option', 'result', 'traits', 'iterator'], blurb: 'Ownership, enums, traits, iterators, cargo', runs: 'Programs run on the engine' },
  { id: 'java', name: 'Java', group: 'Languages', keywords: ['jdk', 'jvm', 'records', 'streams', 'collections', 'maven', 'gradle'], blurb: 'Records, collections, streams, modern Java', runs: 'Programs run on the engine' },
  { id: 'csharp', name: 'C#', group: 'Languages', keywords: ['c#', 'dotnet', '.net', 'linq', 'async', 'records', 'csharp'], blurb: 'Records, LINQ, async, pattern matching, dotnet CLI' },
  { id: 'c-cpp', name: 'C and C++', group: 'Languages', keywords: ['c', 'c++', 'cpp', 'stl', 'pointers', 'malloc', 'smart pointer', 'vector', 'cmake', 'gcc', 'g++', 'clang'], blurb: 'Pointers, memory, STL containers and algorithms, compiling' },
  { id: 'bash', name: 'Bash', group: 'Languages', keywords: ['shell script', 'sh', 'variables', 'loops', 'if', 'parameter expansion'], blurb: 'Variables, tests, loops, functions, expansion' },
  { id: 'powershell', name: 'PowerShell', group: 'Languages', keywords: ['pwsh', 'windows admin', 'cmdlet', 'get-childitem', 'active directory', 'get-winevent', 'invoke-restmethod', 'ps1'], blurb: 'Pipeline, files, services, event logs, AD, remoting' },
  { id: 'sql', name: 'SQL', group: 'Languages', keywords: ['select', 'join', 'group by', 'window function', 'cte', 'sqlite', 'insert', 'update'], blurb: 'Queries, joins, aggregates, CTEs, windows', runs: 'Runs in the app (SQLite)' },
  { id: 'regex', name: 'Regex', group: 'Languages', keywords: ['regular expression', 'regexp', 'pattern', 'lookahead', 'capture group'], blurb: 'Tokens, groups, lookarounds, common patterns', runs: 'Live tester' },

  { id: 'html', name: 'HTML', group: 'Web', keywords: ['html5', 'semantic', 'forms', 'meta tags', 'accessibility'], blurb: 'Document, semantics, forms, media, meta', runs: 'Live preview' },
  { id: 'css', name: 'CSS, Flexbox and Grid', group: 'Web', keywords: ['flexbox', 'grid', 'selectors', 'media query', 'container query', 'custom properties', 'nesting'], blurb: 'Selectors, flexbox, grid, responsive, modern CSS', runs: 'Live preview' },
  { id: 'http', name: 'HTTP status codes and headers', group: 'Web', keywords: ['status code', '404', '500', '301', 'headers', 'cache-control', 'cors', 'content-type'], blurb: 'Every status code, common headers, CORS, caching' },
  { id: 'rest', name: 'REST APIs', group: 'Web', keywords: ['rest api', 'api design', 'http methods', 'pagination', 'idempotency', 'problem details'], blurb: 'Methods, status codes, URLs, paging, errors' },
  { id: 'graphql', name: 'GraphQL', group: 'Web', keywords: ['query', 'mutation', 'fragment', 'schema', 'sdl', 'subscription'], blurb: 'Queries, variables, fragments, schema language' },
  { id: 'spring-boot', name: 'Spring Boot', group: 'Web', keywords: ['spring', 'java backend', 'annotations', 'application.yml', 'profiles', 'actuator', 'jpa', 'hibernate', 'mockmvc', 'restclient', 'springboot'], blurb: 'Beans, REST, config and profiles, JPA, actuator, tests' },
  { id: 'json-yaml', name: 'JSON and YAML', group: 'Web', keywords: ['json', 'yaml', 'yml', 'anchors', 'multiline string', 'json schema'], blurb: 'Syntax, gotchas, anchors, multi-line strings', runs: 'Validate and format' },
  { id: 'mime', name: 'MIME types', group: 'Web', keywords: ['content type', 'media type', 'file extension', 'mime type'], blurb: 'Common types, and a lookup by extension', runs: 'Lookup' },

  { id: 'git', name: 'Git', group: 'Tools', keywords: ['commit', 'branch', 'merge', 'rebase', 'stash', 'undo', 'reset', 'github'], blurb: 'Everyday commands, branching, undo, history' },
  { id: 'docker', name: 'Docker', group: 'Tools', keywords: ['container', 'image', 'dockerfile', 'compose', 'docker compose', 'volume'], blurb: 'Images, containers, Dockerfile, Compose' },
  { id: 'kubernetes', name: 'Kubernetes (kubectl)', group: 'Tools', keywords: ['kubectl', 'k8s', 'pod', 'deployment', 'service', 'namespace', 'logs'], blurb: 'Contexts, get, describe, logs, rollout, debug' },
  { id: 'helm', name: 'Helm', group: 'Tools', keywords: ['chart', 'release', 'values', 'helm install', 'helm upgrade'], blurb: 'Repos, install, upgrade, values, templates' },
  { id: 'terraform', name: 'Terraform', group: 'Tools', keywords: ['hcl', 'opentofu', 'tofu', 'plan', 'apply', 'state', 'module', 'iac'], blurb: 'Workflow, state, HCL, modules, imports' },
  { id: 'linux', name: 'Linux and shell', group: 'Tools', keywords: ['terminal', 'command line', 'find', 'grep', 'sed', 'awk', 'chmod', 'systemctl', 'journalctl'], blurb: 'Files, text, processes, permissions, services' },
  { id: 'ssh', name: 'SSH', group: 'Tools', keywords: ['ssh-keygen', 'scp', 'rsync', 'port forwarding', 'tunnel', 'ssh config', 'jump host'], blurb: 'Keys, config, tunnels, copying files' },
  { id: 'vim', name: 'Vim', group: 'Tools', keywords: ['vi', 'neovim', 'nvim', 'motions', 'modes', 'search replace', 'macros'], blurb: 'Modes, motions, editing, search, buffers' },
  { id: 'tmux', name: 'tmux', group: 'Tools', keywords: ['terminal multiplexer', 'session', 'window', 'pane', 'prefix'], blurb: 'Sessions, windows, panes, copy mode' },
  { id: 'npm', name: 'npm and pnpm', group: 'Tools', keywords: ['node packages', 'package.json', 'npx', 'pnpm', 'yarn', 'semver range', 'workspace'], blurb: 'Install, scripts, versions, workspaces' },
  { id: 'pip', name: 'pip and uv', group: 'Tools', keywords: ['python packages', 'venv', 'virtualenv', 'requirements.txt', 'uv', 'pyproject'], blurb: 'Virtual environments, install, lock, run' },
  { id: 'maven-gradle', name: 'Maven and Gradle', group: 'Tools', keywords: ['mvn', 'mvnw', 'gradlew', 'pom.xml', 'build.gradle', 'dependency tree', 'java build', 'skip tests', 'wrapper'], blurb: 'Builds, tests, dependency trees, profiles, wrappers' },
  { id: 'github-actions-bitbucket', name: 'GitHub Actions and Bitbucket Pipelines', group: 'Tools', keywords: ['ci', 'cd', 'ci/cd', 'workflow', 'bitbucket-pipelines.yml', 'github actions', 'pipeline yaml', 'matrix', 'deployment'], blurb: 'CI YAML side by side: triggers, jobs, caches, secrets, deploys', runs: 'Validate YAML' },
  { id: 'ansible', name: 'Ansible', group: 'Tools', keywords: ['playbook', 'inventory', 'ansible-playbook', 'roles', 'ansible-vault', 'jinja', 'configuration management'], blurb: 'Inventory, ad-hoc, playbooks, roles, vault', runs: 'Validate YAML' },
  { id: 'systemd', name: 'systemd (systemctl, journalctl)', group: 'Tools', keywords: ['systemctl', 'journalctl', 'unit file', 'service', 'timer', 'linux service', 'daemon', 'logs'], blurb: 'Services, logs, unit files, timers, boot' },
  { id: 'nginx', name: 'nginx', group: 'Tools', keywords: ['reverse proxy', 'web server', 'proxy_pass', 'tls', 'https', 'rate limiting', 'load balancer', 'certbot', '502'], blurb: 'Server blocks, reverse proxy, TLS, headers, rate limits' },
  { id: 'make', name: 'Make', group: 'Tools', keywords: ['makefile', 'gnu make', 'targets', 'phony', 'variables'], blurb: 'Rules, variables, automatic variables, patterns' },

  { id: 'postgres', name: 'PostgreSQL and MySQL', group: 'Data', keywords: ['psql', 'mysql', 'postgres', 'database admin', 'index', 'explain', 'upsert', 'jsonb'], blurb: 'CLI, admin, indexes, upsert, JSON, dialect differences' },
  { id: 'mongodb', name: 'MongoDB', group: 'Data', keywords: ['mongosh', 'mongo', 'find', 'aggregate', 'pipeline', 'index', 'nosql'], blurb: 'mongosh, CRUD, queries, aggregation, indexes' },
  { id: 'redis', name: 'Redis', group: 'Data', keywords: ['redis-cli', 'cache', 'keys', 'hash', 'list', 'sorted set', 'pub sub', 'valkey'], blurb: 'Keys, data types, expiry, pub/sub, admin' },
  { id: 'clickhouse', name: 'ClickHouse', group: 'Data', keywords: ['clickhouse-client', 'mergetree', 'olap', 'materialized view', 'system.query_log', 'slow query', 'partition', 'columnar'], blurb: 'MergeTree, materialized views, combinators, slow queries' },
  { id: 'kafka', name: 'Kafka', group: 'Data', keywords: ['kafka-topics', 'consumer group', 'offsets', 'lag', 'kcat', 'kafkacat', 'reset offsets', 'broker', 'streaming'], blurb: 'Topics, consumer groups, offsets, kcat, configs' },
  { id: 'promql', name: 'PromQL and Grafana', group: 'Data', keywords: ['prometheus', 'grafana', 'alert rules', 'alertmanager', 'rate', 'histogram_quantile', 'metrics', 'monitoring'], blurb: 'Selectors, rate, aggregation, histograms, alerts', runs: 'Validate YAML' },
  { id: 'jq', name: 'jq', group: 'Data', keywords: ['json query', 'json filter', 'select', 'map', 'json command line'], blurb: 'Filters, select, map, reshape, CSV output', runs: 'Runs in the app' },
  { id: 'pandas', name: 'Pandas', group: 'Data', keywords: ['dataframe', 'python data', 'groupby', 'merge', 'read_csv', 'pivot'], blurb: 'DataFrames: load, select, group, join, reshape', runs: 'Runs in the app (Pyodide)' },

  { id: 'aws', name: 'AWS CLI', group: 'Cloud', keywords: ['amazon web services', 's3', 'ec2', 'iam', 'lambda', 'aws cli', 'sso'], blurb: 'Profiles, S3, EC2, IAM, logs, Lambda' },
  { id: 'gcloud', name: 'Google Cloud (gcloud)', group: 'Cloud', keywords: ['gcp', 'gcloud', 'gsutil', 'cloud run', 'gke', 'compute engine'], blurb: 'Projects, compute, storage, Cloud Run, GKE' },
  { id: 'azure', name: 'Azure CLI (az)', group: 'Cloud', keywords: ['az', 'microsoft azure', 'resource group', 'aks', 'storage account', 'webapp'], blurb: 'Login, resource groups, VMs, storage, AKS' },

  { id: 'tcpdump', name: 'tcpdump and Wireshark filters', group: 'Networking', keywords: ['packet capture', 'pcap', 'bpf', 'display filter', 'wireshark', 'tshark'], blurb: 'Capture filters (BPF) and display filters' },
  { id: 'ip-ss', name: 'ip, ss and netstat', group: 'Networking', keywords: ['iproute2', 'ip addr', 'ip route', 'ss', 'netstat', 'listening ports', 'ifconfig'], blurb: 'Addresses, routes, sockets, listening ports' },
  { id: 'curl', name: 'curl', group: 'Networking', keywords: ['http client', 'curl post', 'headers', 'download', 'timing', 'wget'], blurb: 'Requests, headers, auth, uploads, timing' },
  { id: 'openssl', name: 'OpenSSL', group: 'Networking', keywords: ['tls', 'ssl', 'certificate', 'csr', 'x509', 'pem', 'pkcs12', 's_client'], blurb: 'Keys, CSRs, certificates, conversions, TLS checks' },
  { id: 'dig', name: 'dig and DNS', group: 'Networking', keywords: ['dns lookup', 'nslookup', 'mx', 'txt', 'cname', 'dnssec', 'host'], blurb: 'Record lookups, tracing, reverse, DNSSEC' },
  { id: 'wireshark', name: 'Wireshark and tshark', group: 'Networking', keywords: ['display filter', 'tshark', 'packet analysis', 'pcap', 'tcp retransmission', 'tls sni', 'editcap'], blurb: 'Display filters by protocol, analysis, tshark' },
  { id: 'subnetting', name: 'Subnetting and CIDR', group: 'Networking', keywords: ['subnet', 'cidr', 'netmask', 'subnet mask', 'ipv4', 'ipv6', 'private ip', 'rfc1918', 'broadcast'], blurb: 'CIDR table, quick math, private ranges, IPv6', runs: 'Runs in the app' },
  { id: 'nmap', name: 'nmap basics', group: 'Networking', keywords: ['port scan', 'network scan', 'host discovery', 'service version'], blurb: 'Discovery, port scans, versions, output' },
  { id: 'iperf', name: 'iperf3', group: 'Networking', keywords: ['bandwidth test', 'throughput', 'network speed', 'udp jitter'], blurb: 'Throughput, UDP, parallel streams, JSON' },

  { id: 'markdown', name: 'Markdown', group: 'Formats', keywords: ['md', 'gfm', 'github flavored markdown', 'tables', 'code block', 'readme'], blurb: 'Text, lists, links, tables, GitHub extras', runs: 'Live preview' },
  { id: 'cron', name: 'Cron', group: 'Formats', keywords: ['crontab', 'schedule', 'cron expression', 'every minute', 'quartz'], blurb: 'Fields, specials, common schedules', runs: 'Next run times' },
  { id: 'semver', name: 'Semantic versioning', group: 'Formats', keywords: ['semver', 'version range', 'caret', 'tilde', 'prerelease'], blurb: 'Versions, precedence, npm ranges' },

  { id: 'excel', name: 'Excel and Google Sheets', group: 'Productivity', keywords: ['spreadsheet', 'formulas', 'xlookup', 'vlookup', 'index match', 'sumifs', 'pivot table', 'google sheets', 'filter', 'lambda'], blurb: 'Lookups, conditions, text, dates, dynamic arrays, pivots' },
  { id: 'shortcuts', name: 'Keyboard shortcuts', group: 'Productivity', keywords: ['hotkeys', 'mac', 'windows', 'vs code', 'vscode', 'intellij', 'chrome', 'slack', 'teams', 'screenshot'], blurb: 'macOS, Windows, VS Code, IntelliJ, Chrome, Slack, Teams' },
  { id: 'jira-jql', name: 'Jira JQL and Confluence CQL', group: 'Productivity', keywords: ['jql', 'cql', 'jira search', 'filter', 'smart values', 'jira automation', 'confluence search', 'atlassian'], blurb: 'JQL searches, saved filters, CQL, automation smart values' },

  { id: 'dsa', name: 'Data structures and algorithms', group: 'Computer science', keywords: ['dsa', 'big o', 'complexity', 'sorting', 'binary search', 'bfs', 'dfs', 'dynamic programming', 'leetcode', 'interview', 'heap', 'trie', 'union find'], blurb: 'Big-O tables and interview patterns in Python', runs: 'Runs in the app (Pyodide)' },
];

export const cheatMeta = (id: string): CheatMeta | undefined => CHEATSHEETS.find((s) => s.id === id);
/** Search alias of a sheet (opens Cheatsheets on that sheet). */
export const cheatAliasId = (id: string) => `${id}-cheatsheet`;
/** Old Developer Reference slugs and the sheet each one opens. */
export const OLD_REFERENCE: Record<string, { sheet: string; name: string }> = {
  'dev-reference': { sheet: 'http', name: 'Developer Reference' },
  'http-status': { sheet: 'http', name: 'HTTP status codes' },
  'http-headers-reference': { sheet: 'http', name: 'HTTP headers' },
  'mime-lookup': { sheet: 'mime', name: 'MIME types' },
  'git-commands': { sheet: 'git', name: 'Git commands' },
};

/** The sheet a tab opened with an alias (git-cheatsheet, or an old Developer Reference slug) should show. */
export function sheetForEntry(entry?: string): string | undefined {
  if (!entry) return undefined;
  if (OLD_REFERENCE[entry]) return OLD_REFERENCE[entry].sheet;
  const m = /^(.*)-cheatsheet$/.exec(entry);
  return m && cheatMeta(m[1]) ? m[1] : undefined;
}

/** Tools that go further than a sheet. */
export const CHEAT_RELATED: Record<string, { id: string; name: string }> = {
  regex: { id: 'regex-studio', name: 'Regex Studio' }, cron: { id: 'cron-studio', name: 'Cron Helper' }, jq: { id: 'jq-playground', name: 'JSON Studio (jq)' },
  sql: { id: 'database-studio', name: 'Database Studio' }, postgres: { id: 'database-studio', name: 'Database Studio' }, mongodb: { id: 'database-studio', name: 'Database Studio' },
  redis: { id: 'database-studio', name: 'Database Studio' }, curl: { id: 'curl-converter', name: 'curl to code' }, http: { id: 'rest-api-tester', name: 'API Client' },
  rest: { id: 'rest-api-tester', name: 'API Client' }, graphql: { id: 'rest-api-tester', name: 'API Client' }, markdown: { id: 'markdown-visualizer', name: 'Markdown Editor' },
  'json-yaml': { id: 'json-tools', name: 'JSON Formatter' }, semver: { id: 'semver-tools', name: 'Semantic Versions' }, openssl: { id: 'ssl-cert-generator', name: 'SSL Certificate Generator' },
  tcpdump: { id: 'pcap-viewer', name: 'Packet Capture Viewer' }, iperf: { id: 'iperf3-reader', name: 'iperf3 results' }, dig: { id: 'dns-lookup', name: 'DNS lookup' },
  ssh: { id: 'ssh-key-generator', name: 'SSH key generator' }, git: { id: 'git-helpers', name: '.gitignore Generator' }, docker: { id: 'docker-ui', name: 'Docker UI' },
  javascript: { id: 'javascript-playground', name: 'Playground' }, typescript: { id: 'code-playground', name: 'Playground' }, html: { id: 'html-playground', name: 'Playground' },
  css: { id: 'css-playground', name: 'Playground' }, python: { id: 'code-executor', name: 'Code Executor' }, go: { id: 'code-executor', name: 'Code Executor' },
  rust: { id: 'code-executor', name: 'Code Executor' }, java: { id: 'code-executor', name: 'Code Executor' }, mime: { id: 'file-type-detector', name: 'File type detector' },
  kubernetes: { id: 'docker-ui', name: 'Docker UI' }, pandas: { id: 'csv-grid', name: 'CSV Studio' }, 'ip-ss': { id: 'subnet-calculator', name: 'Subnet calculator' },
  subnetting: { id: 'subnet-calculator', name: 'Subnet calculator' }, wireshark: { id: 'pcap-viewer', name: 'Packet Capture Viewer' }, dsa: { id: 'code-executor', name: 'Code Executor' },
  'github-actions-bitbucket': { id: 'yaml-xml', name: 'YAML & XML' }, ansible: { id: 'yaml-xml', name: 'YAML & XML' }, excel: { id: 'excel-tools', name: 'Excel Tools' },
  clickhouse: { id: 'database-studio', name: 'Database Studio' },
};
