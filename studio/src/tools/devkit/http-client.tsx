import { defineTool } from '~/core/types';

export default defineTool({
  id: 'api-client', name: 'HTTP Client', category: 'developer', icon: 'Send',
  description: 'Send HTTP requests with JSON, form, multipart, GraphQL or binary bodies and Basic, Bearer, API key or OAuth 2 auth; keep them in collections and history; inspect body, headers, cookies and timing. Sent through the Devvy backend when it is running (no CORS limits, full timing and cookies), otherwise by the browser. Uses {{variables}} from the active environment.',
  help: {
    summary: 'Sends web requests to an API and shows what comes back: status, body, headers, cookies and timing. Use it to try out an endpoint, debug a failing call or explore an API, in the way Postman or Insomnia are used.',
    steps: [
      'Choose the method (GET, POST and so on) and type the URL, or paste a whole curl command into the URL box to import it.',
      'Fill in the tabs as needed: Params for the query string, Headers, Body (JSON, form, multipart with files, GraphQL, raw text or a binary file) and Auth (Bearer token, Basic, API key or OAuth 2 client credentials).',
      'Press Send, or Ctrl/Cmd+Enter. The response appears with its status, time and size. Filter a JSON body with a JSONPath such as $.items[*].id.',
      'Use the save button beside Send to keep the request in a collection. Every request sent is also kept in History.',
      'Open the Code tab to get the same request as curl or as code in several languages.',
    ],
    notes: [
      'Requests are sent through the Devvy backend on your machine when it is running. Then there are no browser (CORS) limits, any header can be set, and cookies, redirects, certificate details and a timing breakdown are shown. A badge on the response says "via backend" or "via browser".',
      'Without the backend the browser sends the request itself. Servers that do not allow calls from web pages are blocked, some headers cannot be set or read, Set-Cookie is hidden, and certificate checks cannot be turned off.',
      'The request, including its URL, headers and body, goes to the server you name. Do not point it at systems you are not allowed to test.',
      'Write {{name}} anywhere to insert a variable from the active environment. Tokens, passwords, API keys and client secrets typed into the Auth tab, and the values of headers or parameters named like Authorization, Cookie or X-API-Key, stay in memory only: they are not written to this browser\'s storage, to saved requests, to exports or to the last 100 history entries, and are gone when the app closes. Keep a credential in a variable (write {{token}} in the field), or turn on "Remember on this device" in the Auth tab, which stores typed credentials in plain text.',
      'The Extract tab copies a value from each response (a JSON path, header, cookie, regex match or the status) into a variable, so one request can log in and the next can reuse the token.',
      'A pasted curl command is imported with its method, URL, headers, body, auth, cookies, redirect and certificate settings and time limit (--max-time). Options this client has no equivalent for, such as a proxy, client certificates or retries, are named in a warning above the response; the rest of the request is still imported.',
      'Collections can be imported from and exported to Postman (v2.1) JSON. Files chosen for a body are not saved with the request and must be chosen again after a reload.',
      'OAuth 2 support is the client credentials flow: the token is fetched from the Token URL and added for you. Flows that need a browser sign-in are not supported.',
      'In Settings you can set the timeout, whether and how far to follow redirects, and whether to verify TLS certificates.',
    ],
  },
  keywords: ['rest client', 'api client', 'postman', 'hoppscotch', 'insomnia', 'request', 'api tester', 'http request', 'graphql client', 'oauth2', 'collections', 'curl import'],
  usesBackendWhenAvailable: true,
  view: () => import('./_HttpClientView'),
  aliases: [{ id: 'http-client', name: 'HTTP client', keywords: ['rest client', 'api tester', 'send request', 'get post put delete'] }],
});
