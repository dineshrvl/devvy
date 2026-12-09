import { defineTool } from '~/core/types';

export default defineTool({
  id: 'mock-api', name: 'Mock API', category: 'api', icon: 'ServerCog', usesBackendWhenAvailable: true,
  description: 'Make a fake API to build or test against: endpoints with a method, a path such as /users/:id, a status, headers, a JSON, text, XML or CSV body and an optional delay. Serve it on this computer through the Devvy backend, or publish it as a shareable link that expires after the time you choose.',
  keywords: ['mock', 'mock api', 'mock server', 'fake api', 'stub', 'stub server', 'sandbox', 'json server', 'mockoon', 'wiremock', 'beeceptor', 'prototype', 'endpoint', 'rest', 'expiry'],
  view: () => import('./_MockApiView'),
  savesState: true,
  help: {
    summary: 'Make a fake API that answers the way you define, so a front end, a test or a demo can run before the real API exists. A mock is a list of endpoints. Each endpoint answers one method and path with the status, headers and body you give it. Run it on this computer, or publish it as a link anyone can call until it expires.',
    steps: [
      'Choose New mock, give it a name, and choose where it runs: "On this computer" or "Shareable link". "Start from an example" fills in a small users API.',
      'For a shareable link, choose when it expires: 1 hour, 1 day, 7 days (the default) or 30 days. A mock on this computer never expires unless you choose a time.',
      'Add endpoints. For each one set the method (ANY answers every method), the path, the status, the content type and the body. Open an endpoint to edit its body, headers (one "Name: value" per line), a delay and a note.',
      'Choose Create. The address of the mock appears with a copy button. Call it from your app, a script or the API Client: the address plus the endpoint path, for example <address>/users/1.',
      'Use "Try it" to call the mock from here and see which endpoint answered. Change endpoints and choose Save; the address stays the same.',
      'From the API Client, the Mock button turns the response you are looking at into a new mock endpoint.',
    ],
    notes: [
      'Paths: /users is a fixed path, /users/:id matches any value in that place, and a * at the end matches the rest of the path (/files/*). When several endpoints match, the most specific wins: fixed parts before :params before *.',
      'Templates fill in parts of the body and header values from the request: {{params.id}}, {{query.page}}, {{headers.x-user}}, {{body}} (the request body), {{body.user.name}} (a field of a JSON body), {{method}}, {{path}}, {{now}} (the time, UTC), {{timestamp}} (Unix seconds) and {{uuid}}. A name that is not in the request becomes empty.',
      'On this computer: the Devvy backend in the desktop app or the VS Code extension serves the mock at http://127.0.0.1:<port>/api/studio/mock/<id>/. It answers only on this computer, needs no key, and any program or page here can call it. The port can change when the app restarts; the screen always shows the current address. The mocks are kept in the app data folder.',
      'Shareable link: the mock runs on api.thedevvy.com at https://api.thedevvy.com/mock/<id>/ and anyone with the link can call it, from anywhere, including from web pages (CORS is allowed for every site). Do not put real customer data, passwords or keys in it. It is deleted when it expires.',
      'Shareable mocks are free and need no account. Limits: 20 endpoints, 64 KB per body, 256 KB per mock, a delay of up to 3 seconds, 120 calls a minute per mock, and 10 new mocks an hour from one internet address. They cannot set cookies or redirect, and never answer as a web page.',
      'Whoever creates a shareable mock gets its manage token, kept in this browser or app on this device. It is what lets you change or delete the mock, so clearing this app\'s storage leaves the mock running until it expires.',
      'On the web version of Devvy only shareable links are available. Mocks on this computer need the desktop app or the VS Code extension.',
      'Responses are JSON, plain text, XML or CSV, always in UTF-8. A path that no endpoint matches answers 404; a path that matches with another method answers 405.',
    ],
  },
});
