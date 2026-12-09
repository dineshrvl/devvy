# Mock APIs

[Back to the guide](README.md)

A mock API is a fake API that answers the way you tell it to. Use one to build a front end before
the real API exists, to test how your app handles errors and slow answers, or to give someone a
working demo endpoint.

Open it with **Ctrl+K** (**Cmd+K** on a Mac) and type `mock api`.

## The workspace

- **The list** on the left holds your mock servers. Make one with **+**, group them in folders,
  search them, and use a mock's **...** menu to rename, duplicate, export, move to a folder or
  delete it. Hide the list to give the mock more room; on a narrow window it opens over the mock.
- **Tabs** along the top keep several mocks open at once.
- Each mock has four sections: **Routes**, **Environment**, **Logs** and **Settings**.

A mock on this computer saves itself as you type. A shareable mock starts as a draft on this device;
choose **Publish** to create the link, and **Publish changes** after you change it.

## Where a mock runs

| | On this computer | Shareable link |
|---|---|---|
| Address | `http://127.0.0.1:<port>/api/studio/mock/<id>/` | `https://api.thedevvy.com/mock/<id>/` |
| Who can call it | Programs and pages on this computer only | Anyone with the link, from anywhere |
| Needs | The desktop app or the VS Code extension | An internet connection |
| Expiry | None, unless you choose one | Always: 1 hour, 1 day, 7 days (default) or 30 days |
| Limits | 200 routes, 1 MB per body | 20 routes, 10 responses per route, 64 KB per body, 256 KB per mock |
| Request log | The last 300 calls, kept in memory | Only the calls you make with **Try it** |
| Cost | Free | Free, no account |

On the web version of Devvy ([app.thedevvy.com](https://app.thedevvy.com)) only shareable links
are available. You can move a mock between the two in **Settings**.

## Make a mock

1. Choose **+** in the list (or **Start from an example** for a small users API).
2. In **Routes**, choose **Add route**. Set the method and the path.
3. Edit the response: status, delay, headers (one `Name: value` per line) and the body (JSON, text
   or empty). JSON is checked as you type.
4. Call the address shown at the top plus the route path, for example:

   ```
   curl -i http://127.0.0.1:51234/api/studio/mock/3f9c0a.../users/1
   ```

## Routes and paths

- `/users` matches exactly that path.
- `/users/:id` matches `/users/1`, `/users/abc` and so on. The value is `{{request.params.id}}`.
- `/files/*` matches everything under `/files/`. The rest of the path is `{{request.params.*}}`.
- A method of **ANY** answers every method. A HEAD request uses the GET route if there is no HEAD one.

Routes are tried **from the top down**; the first one that is turned on and matches answers. Put
specific paths above general ones. The screen warns you when a route sits below one that always
answers first. Routes can be turned off, moved up and down, and duplicated.

## Several responses and rules

A route can have several responses. How it chooses one:

- **Rules** (the default): the first response whose rules match answers. If none matches, the
  **default response** (marked with a star) answers.
- **Sequential**: each call gets the next response, then it starts again.
- **Random**: any of the responses.

A rule looks at one part of the request:

| Looks at | Name | Example |
|---|---|---|
| Query | `page` | query `page` equals `2` |
| Header | `authorization` | header `authorization` is missing |
| Cookie | `sid` | cookie `sid` exists |
| Path parameter | `id` | path parameter `id` equals `0` |
| Body | empty for the whole body, or a JSON path such as `user.role` or `$.items[0].id` | body `user.role` equals `admin` |
| Method | | method equals `POST` (useful on an ANY route) |

Operators: **equals**, **not equals**, **contains**, **regex**, **exists**, **missing**. Choose
**All rules** (AND) or **Any rule** (OR) when a response has several. Regexes use a safe subset: no
back-references or look-arounds, and only a few open-ended repeats.

For example, the users example answers `GET /users/0` with a 404 and every other id with a user:
the "Not found" response has the rule *path parameter `id` equals `0`*, and "User" is the default.

## Templates

Bodies and header values can use parts of the request and the mock's environment:

```json
{
  "id": "{{request.params.id}}",
  "page": "{{request.query.page}}",
  "name": "{{request.body.name}}",
  "user": "{{request.headers.x-user}}",
  "session": "{{request.cookies.sid}}",
  "company": "{{env.COMPANY}}",
  "requestId": "{{uuid}}",
  "score": {{randomInt 1 100}},
  "at": "{{now}}"
}
```

Also `{{request.method}}`, `{{request.path}}`, `{{request.body}}` (the whole body) and
`{{timestamp}}` (Unix seconds). Anything that is not there becomes empty. Templates are plain
lookups; they cannot run code. The short forms from earlier versions (`{{params.id}}`,
`{{query.page}}`, `{{body.name}}` and so on) still work.

Define variables such as `COMPANY` in the mock's **Environment** section.

## Logs

**Logs** lists the calls to a mock on this computer: the time, method, path, status and how long it
took, plus the route and response that answered and why ("Rule matched: path parameter id equals
'0'", "No route (turned on) has this path"). It refreshes by itself; **Pause** stops it and
**Clear** empties it. **Try it** calls the mock from the screen.

Any client can ask why a mock answered the way it did: send the header `x-devvy-explain: 1` and the
answer carries `x-devvy-mock-match` with the route, the response and the reason.

## Settings

- **Name** and **where it runs** (move between this computer and a shareable link).
- **Base path**, such as `/api/v1`, put in front of every route.
- **Delay** added to every response.
- **CORS**: answer web pages on other sites, including preflight requests. Always on for shareable
  links.
- **Turned on** and **Expires** (mocks on this computer).
- **Export as JSON** and **Delete mock**.

## Import and export

**Export as JSON** writes a Devvy mock file (`"format": "devvy-mock", "version": 2`). **Import** (the
arrow at the top of the list) reads:

- a Devvy mock file, and
- an **OpenAPI 3** or **Swagger 2** document, in JSON or YAML. Each operation becomes a route, with a
  response for each documented status (examples, or a sample made from the schema). The first 2xx
  response is the default. The path of the first server becomes the base path.

Postman collections and HAR files cannot be imported yet.

## From the API Client

Send a request in the **API Client**, then choose **Mock** above the request. A new mock opens with
one route that answers like the response you got: same method, path, status, content type and body.

## Good to know

- A shareable link is public. Do not put real customer data, passwords or keys in it.
- Only this device keeps the token that lets you change or delete a shareable mock. If you clear the
  app's storage, the mock keeps running until it expires.
- Shareable mocks cannot set cookies or redirect, and never answer as a web page.
- A mock on this computer is served by the Devvy backend. Its port can change when the app
  restarts; the Mock API screen always shows the current address. A port of its own for each mock is
  planned.
- Too many calls? A shareable mock answers up to 120 calls a minute. After that it answers 429
  for a short while.
- Mocks made with earlier versions are converted when they open. Their endpoints become routes,
  ordered so the same endpoint answers as before.

For every option, see the tool's own help in the app (press **F1** on the Mock API screen).
