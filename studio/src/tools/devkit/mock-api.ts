import { defineTool } from '~/core/types';
import { SERVERS } from '~/platform/servers';

// Shareable links need the mock server, which the open-source line does not have (platform/publicServers.ts).
const shareableNote = SERVERS.mockApi
  ? `Shareable link: the mock runs on ${SERVERS.mockApiName} at https://${SERVERS.mockApiName}/mock/<id>/ and anyone with the link can call it, from anywhere, including from web pages (CORS is always on). Do not put real customer data, passwords or keys in it. It is deleted when it expires. The server keeps no log of calls, so Logs shows only the calls made with Try it.`
  : 'Shareable links are part of the commercial desktop edition. This build offers mocks on this computer only.';

export default defineTool({
  id: 'mock-api', name: 'Mock API', category: 'api', icon: 'ServerCog', usesBackendWhenAvailable: true,
  description: 'A workspace of fake APIs to build or test against. Each mock has routes (any method, paths such as /users/:id or /files/*) with one or more responses chosen by rules on the request, in turn or at random. Responses have a status, headers, a JSON, text or empty body, a delay and templates such as {{request.params.id}} or {{uuid}}. See every request in Logs, import OpenAPI 3, export as JSON, and run mocks on this computer or as a shareable link that expires.',
  keywords: ['mock', 'mock api', 'mock server', 'fake api', 'stub', 'stub server', 'sandbox', 'json server', 'mockoon', 'wiremock', 'beeceptor', 'prototype', 'endpoint', 'route', 'rules', 'template', 'openapi', 'swagger', 'import', 'export', 'request log', 'rest', 'expiry'],
  view: () => import('./_MockApiView'),
  savesState: true,
  help: {
    summary: 'Make fake APIs that answer the way you define, so a front end, a test or a demo can run before the real API exists. The left pane lists your mock servers, in folders if you like; open several at once in tabs. Each mock has Routes, Environment, Logs and Settings. A route answers a method and path; it can have several responses, and rules on the request decide which one answers.',
    steps: [
      'Choose New mock (+) in the list, or "Start from an example" for a small users API. The mock opens in a tab. Rename, duplicate, export, move to a folder or delete a mock from its ... menu in the list.',
      'In Routes, choose Add route. Set the method (ANY answers every method) and the path. Turn a route off with its switch, move it up or down, duplicate it or delete it.',
      'Each route has one or more responses. Set the status, a delay, headers (one "Name: value" per line) and the body: JSON (checked as you type; Format tidies it), plain text or empty. Use Add response for another one.',
      'Choose how the route picks a response. Rules: the first response whose rules match answers, otherwise the default response (the one with the star). Sequential: each call gets the next response in turn. Random: any response.',
      'Add rules to a response: what to look at (query, header, cookie, path parameter, body or method), its name, an operator (equals, not equals, contains, regex, exists, missing) and a value. "All rules" (AND) or "Any rule" (OR) decides how several combine.',
      'In Environment, add variables such as COMPANY and use them as {{env.COMPANY}} in bodies and headers.',
      'A mock on this computer saves itself as you type. A draft is created with Publish (a shareable link) or Create (this computer); later changes to a shareable mock go live when you choose Publish changes.',
      'Call the address shown at the top, plus a route path, for example <address>/users/1. Logs lists every call with the route and response that answered and why; "Try it" calls the mock from here.',
      'In Settings: the name, where it runs (move between this computer and a shareable link), a base path, a delay for every response, CORS, turning the mock off, its expiry, Export as JSON and Delete mock.',
      'Import (the arrow in the list) takes a Devvy mock file or an OpenAPI 3 (or Swagger 2) document in JSON or YAML. From the API Client, the Mock button turns the response you are looking at into a new mock.',
    ],
    notes: [
      'Paths: /users is a fixed path, /users/:id matches any value in that place, and a * at the end matches the rest of the path (/files/*). Routes are tried from the top of the list down and the first one that is turned on and matches answers, so put specific paths above general ones; the screen warns when a route can never answer. HEAD uses a GET route when there is no HEAD one.',
      'Templates fill parts of the body and header values from the request: {{request.params.id}}, {{request.query.page}}, {{request.headers.x-user}}, {{request.cookies.sid}}, {{request.body}} (all of it), {{request.body.user.name}} (a field of a JSON body; items.0.id works too), {{request.method}}, {{request.path}}, {{env.NAME}}, {{uuid}}, {{now}} (ISO time, UTC), {{timestamp}} (Unix seconds) and {{randomInt 1 100}}. A name that is not there becomes empty. Templates are plain lookups: they cannot run code. The short forms of the previous version ({{params.id}}, {{query.page}} and so on) still work.',
      'A body rule with no name compares the whole request body as text; with a name such as user.id or $.items[0].id it looks at that field of a JSON body. Regex rules use a safe subset: no back-references or look-arounds, and at most three open-ended repeats (two on a shareable link).',
      'On this computer: the Devvy backend in the desktop app or the VS Code extension serves the mock at http://127.0.0.1:<port>/api/studio/mock/<id>/ (plus the base path, if any). It answers only on this computer and needs no key. The port can change when the app restarts; the screen always shows the current address. Mocks are kept in the app data folder; the request log is kept in memory, up to 300 calls per mock, and is cleared when the app restarts. A port of its own for each mock is planned.',
      shareableNote,
      'Shareable mocks are free and need no account. Limits: 20 routes, 10 responses per route, 30 environment variables, 5 regex rules, 64 KB per body, 256 KB per mock, a delay of up to 3 seconds, 120 calls a minute per mock, and 10 new mocks an hour from one internet address. They cannot set cookies or redirect, and never answer as a web page.',
      'Whoever creates a shareable mock gets its manage token, kept in this browser or app on this device. It is what lets you change or delete the mock, so clearing this app\'s storage leaves the mock running until it expires.',
      'On the web version of Devvy only shareable links are available. Mocks on this computer need the desktop app or the VS Code extension. Until a shareable mock is created it is a draft kept on this device.',
      'A path that no route matches answers 404; a path that matches with another method answers 405. Ask with the header x-devvy-explain: 1 and the answer carries x-devvy-mock-match, which says which route and response answered and why.',
      'Export writes a versioned Devvy mock file (JSON) that Import reads back. Postman and HAR files cannot be imported yet. Mocks saved by the previous version of this screen are converted when they are opened; their endpoints become routes in the same order of precedence.',
    ],
  },
});
