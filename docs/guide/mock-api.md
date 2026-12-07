# Mock APIs

[Back to the guide](README.md)

A mock API is a fake API that answers the way you tell it to. Use one to build a front end before
the real API exists, to test how your app handles errors and slow answers, or to give someone a
working demo endpoint.

Open it with **Ctrl+K** (**Cmd+K** on a Mac) and type `mock api`.

## Where a mock runs

| | On this computer | Shareable link |
|---|---|---|
| Address | `http://127.0.0.1:<port>/api/studio/mock/<id>/` | `https://api.thedevvy.com/mock/<id>/` |
| Who can call it | Programs and pages on this computer only | Anyone with the link, from anywhere |
| Needs | The desktop app or the VS Code extension | An internet connection |
| Expiry | None, unless you choose one | Always: 1 hour, 1 day, 7 days (default) or 30 days |
| Limits | 200 endpoints, 1 MB per body | 20 endpoints, 64 KB per body, 256 KB per mock |
| Cost | Free | Free, no account |

On the web version of Devvy ([app.thedevvy.com](https://app.thedevvy.com)) only shareable links
are available.

## Make a mock

1. Choose **New mock** (or **Start from an example** for a small users API).
2. Give it a name and choose **On this computer** or **Shareable link**. For a shareable link,
   choose when it expires.
3. Add endpoints. Each one has a method, a path, a status, a content type (JSON, plain text, XML
   or CSV) and a body. Open an endpoint to add headers, a delay or a note.
4. Choose **Create** (or **Publish** for a shareable link). The address appears with a copy
   button.
5. Call the address plus an endpoint path, for example:

   ```
   curl -i http://127.0.0.1:51234/api/studio/mock/3f9c0a.../users/1
   ```

Change endpoints any time and choose **Save**. The address stays the same.

## Paths and templates

- `/users` matches exactly that path.
- `/users/:id` matches `/users/1`, `/users/abc` and so on. The value is `{{params.id}}`.
- `/files/*` matches everything under `/files/`. The rest of the path is `{{params.*}}`.

When several endpoints match, the most specific wins: fixed parts first, then `:params`, then `*`.
A method of **ANY** answers every method.

Bodies and header values can use parts of the request:

```json
{
  "id": "{{params.id}}",
  "page": "{{query.page}}",
  "name": "{{body.name}}",
  "user": "{{headers.x-user}}",
  "requestId": "{{uuid}}",
  "at": "{{now}}"
}
```

Anything that is not in the request becomes empty.

## From the REST API Tester

Send a request in the **REST API Tester**, then choose **Mock** above the request. A new mock
opens with one endpoint that answers like the response you got: same method, path, status, content
type and body. Save it, then point your app at the mock while the real API is down or unfinished.

## Good to know

- A shareable link is public. Do not put real customer data, passwords or keys in it.
- Only this device keeps the token that lets you change or delete a shareable mock. If you clear the
  app's storage, the mock keeps running until it expires.
- Shareable mocks cannot set cookies or redirect, and never answer as a web page. A mock answers
  any web page that calls it (CORS is open), which is what you want while building a front end.
- A mock on this computer is served by the Devvy backend. Its port can change when the app
  restarts; the Mock API screen always shows the current address.
- Too many calls? A shareable mock answers up to 120 calls a minute. After that it answers 429
  for a short while.

For every option, see the tool's own help in the app (press **F1** on the Mock API screen).
