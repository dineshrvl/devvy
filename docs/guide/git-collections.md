# API collections in git

[Back to the guide](README.md)

The API Client can keep its collection as plain files in a folder: one YAML file per request, one
directory per folder, one file per environment. Put the folder in your project's repository and
requests are reviewed in pull requests like code, travel with the branch they belong to, and run
in CI with the [`devvy` command](cli.md).

Secret values are never written to these files. Secret variables keep only their names in the
files; their values stay in the app's encrypted store on each computer, and CI passes them as
environment variables.

## In the app

The folder icon above the **Collection** list (the API Client's left pane) has:

| | Desktop app | VS Code | Web app |
|---|---|---|---|
| **Open folder...** loads a collection folder into the app, replacing the collection there | yes | yes | |
| **Save collection to folder...** writes the app's collection into a folder and links it | yes | yes | |
| **Export folder as .zip** / **Import folder from .zip...**: the same files, as a .zip | yes | yes | yes |

Once a folder is linked:

- **Changes in the app are written to the files** a moment after you make them: saving a request,
  renaming, moving, deleting, adding a folder, editing an environment. Only the files a change
  touches are written, so a hand-edited file keeps its own formatting until the app changes it.
- **Changes on disk load into the app.** The folder is read again every few seconds and when the
  window gets focus, so a `git pull`, a branch switch or an edit in another editor shows up on its own.
- **When both changed** (the files changed while the app has changes it has not written yet) the
  app asks: **Load the files** drops the app's changes; **Keep mine** writes the app's version over
  the files (git still has theirs).
- The link is remembered; when the API Client opens again it works out which side changed while it
  was closed. **Unlink the folder** stops following it: the collection stays in the app and the
  files stay where they are. People who never link a folder keep the collection in app storage, as before.
- The desktop app may only read and write the folder you picked (the app asks for no wider access).
  In VS Code, the extension does the reading and writing, only in folders you picked there or inside
  the open workspace. When a workspace holds a collection, VS Code offers once to open it in the API
  Client (also: **Devvy: Open the Workspace's API Collection in the API Client**).

Environments: a linked folder keeps the app's environments whose names match a file in
`environments/`. When you first save a collection to a folder, every environment with variables
goes in. To add another environment later, add its file (or rename one in the app to match).

## The folder

```
devvy/
  devvy.yaml                  the manifest
  environments/
    local.yaml
    staging.yaml
  health.yaml                 a request outside folders
  users/
    _folder.yaml              the folder's name and request order (optional)
    create-user.yaml
    list-users.yaml
  uploads/avatar.png          files for multipart and file bodies (any non-YAML files are ignored)
```

- Files are named after the request, folder or environment: lower case, `-` for spaces and
  punctuation, `-2`, `-3` for names that would clash. Renaming a request in the app renames its
  file. A file you named yourself keeps its name.
- One level of folders. Directories inside folders are not read (the app reports it).
- Names starting with `.` and `node_modules` are ignored, so the folder can sit anywhere in a repository.
- Text is UTF-8. Both `.yaml` and `.yml` are read; the app writes `.yaml`.

### devvy.yaml

```yaml
devvy: collection
version: 1
name: Payments API
order:                # top-level folders and requests, in order (others follow by name)
  - users
  - health.yaml
variables:            # collection variables: below the environment in precedence
  - key: apiVersion
    value: v2
  - key: signingKey
    secret: true      # a secret: the name only, never the value
environments:         # the order of environments/ files (others follow by name)
  - local
  - staging
```

`version` is the format version. This page describes version 1; a newer Devvy keeps reading it.
An older Devvy refuses a folder with a newer version instead of guessing.

### A request

```yaml
name: Create user
method: POST
url: '{{baseUrl}}/users?verbose=1'
params:
  - key: verbose
    value: '1'
  - key: debug
    value: 'yes'
    enabled: false
headers:
  - key: Accept
    value: application/json
auth:
  type: bearer
  token: '{{token}}'
body:
  type: json
  content: |
    {
      "name": "{{name}}",
      "role": "admin"
    }
options:
  timeout: 10
  follow: false
tests:
  - type: status
    expected: '201'
  - type: jsonpath
    target: $.name
    expected: Ada
extract:
  - name: userId
    from: json
    expr: $.id
scripts:
  pre: |
    pm.variables.set('now', new Date().toISOString());
  post: |
    pm.test('created', () => pm.response.to.have.status(201));
```

Fields are written in this order and only when they differ from the default, so a new request is a
few lines and a change is a small diff. Multi-line text (bodies, scripts, GraphQL) is written as a
block, one line of the file per line of text.

| Field | What it holds | Default |
|---|---|---|
| `name` | The request's name in the collection | the file name |
| `kind` | `grpc`, `ws` or `sse` for those items | an HTTP request |
| `method` | Any HTTP method | `GET` |
| `url` | The URL, with `{{variables}}`; query parameters stay in it | |
| `params`, `headers` | Lists of `key`, `value`, and `enabled: false` for a row that is switched off | none |
| `auth.type` | `none`, `bearer`, `basic`, `digest`, `apikey`, `oauth2`, `awsv4`, `ntlm` | `none` |
| `auth.*` settings | `username`, `keyName`, `keyIn` (`header`/`query`), `tokenUrl`, `clientId`, `scope`, `clientAuth` (`body`/`basic`), `grant`, `authUrl`, `deviceUrl`, `issuer`, `audience`, `redirectUri`, `usePkce`, `awsRegion`, `awsService` | the app's defaults |
| `auth.*` secrets | `token`, `password`, `apiKey`, `clientSecret`, `accessToken`, `refreshToken`, `oauthPassword`, `awsAccessKey`, `awsSecretKey`, `awsSessionToken`: **only** a `{{variable}}` reference | none |
| `body.type` | `none`, `json`, `text`, `xml`, `form`, `multipart`, `binary`, `graphql` | `json` |
| `body.content` | The text of a JSON, text or XML body | empty |
| `body.form`, `body.multipart` | Rows; a multipart file row has `kind: file`, `fileName` and `contentType` | none |
| `body.file` | The file sent as a `binary` body | none |
| `body.graphql` | `query`, `variables` (JSON text), `operation` | |
| `options` | `timeout` (seconds), `follow` (redirects), `verifyTls`, `engine` (`auto`/`proxy`/`browser`), `sendCookies`, `http2` | 30, true, true, auto, true, false |
| `tests` | Checks: `type` (`status`, `time`, `header`, `body`, `jsonpath`, `jsonpath-exists`), `target`, `expected`, `enabled` | none |
| `extract` | Values copied into variables after each response: `name`, `from` (`json`, `header`, `cookie`, `regex`, `status`), `expr`, `enabled` | none |
| `scripts.pre`, `scripts.post` | Pre-request and post-response scripts (the `pm` API) | none |
| `payload` | The settings of a gRPC, WebSocket or SSE item, keys sorted | |
| `requestName` | Only when the request's own name differs from its name in the collection | |

Files for multipart and file bodies are looked up next to the request file, then at the top of the
collection folder, by `fileName` / `body.file`. The app does not keep chosen files; the CLI reads them.

### A folder

`users/_folder.yaml`:

```yaml
name: Users
order:
  - list-users.yaml
  - create-user.yaml
```

Both are optional: without the file, the directory name is the folder's name, and requests not in
`order` follow by file name.

### An environment

`environments/staging.yaml`:

```yaml
name: Staging
variables:
  - key: baseUrl
    value: https://staging.example.com
  - key: token
    secret: true
```

## Secrets

Nothing secret is written, whatever was typed where:

- A variable marked secret in the app, and any variable whose name looks like a credential (such as
  `token`, `apiKey`, `password`, `client_secret`), is written as `secret: true` with no value.
- Auth fields are written only when they hold a `{{variable}}` reference. A token typed straight
  into the Auth tab stays in memory, as it does in app storage.
- A header or parameter that carries a credential by name (`Authorization`, `X-API-Key`, `api_key`,
  `token` and the like) is written with an empty value unless its value is a `{{variable}}`.
  Passwords in URLs (`https://user:pass@host`) are removed.
- When reading, a value found next to `secret: true`, or a literal value in an auth secret field,
  is ignored with a warning rather than loaded.

Where the values come from: in the app, from its secure store (the Variables pane; values entered
once on each computer). In CI, from environment variables (`DEVVY_VAR_<name>`) or `--var`; see the
[CLI guide](cli.md#secrets).

## Problems in files

A file that cannot be read is reported with its path and, for YAML errors, the line and column,
for example `error: users/create-user.yaml: line 4, column 3: bad indentation of a mapping entry`.
The app loads the rest and shows the problems; the CLI refuses to run until they are fixed.
Unknown fields are reported as warnings and ignored.

## What a round trip keeps

Reading what was written gives back everything the API Client's collection holds: requests with
every field above, folders and their order, collection variables and environments (secret values
aside). Two things are normalized: blank rows are dropped, and the order of requests is folder by
folder, then requests outside folders (the order the Runner and the CLI use for a whole-collection run).
