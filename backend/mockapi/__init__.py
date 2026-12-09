"""Mock APIs: fake APIs that answer with the responses their owner defines.

One engine, shared by the two places that serve them, so a mock answers the same wherever it runs:
- core.py: definitions (version 2: routes with several responses, variables, settings; version 1
  endpoints still read), path matching, choosing a response and answering;
- rules.py: the rules that choose a response (query, header, cookie, path parameter, body, method);
- template.py: filling parts of an answer in from the request ({{request.params.id}}, {{env.X}}, ...).

The servers:
- studio/mock_routes.py: local mocks, served by the user's own engine at
  http://127.0.0.1:<port>/api/studio/mock/<id>/<path> (private, free, no expiry needed), with a
  request log kept in memory;
- licensing/mocks.py: hosted mocks with a public address, https://api.thedevvy.com/mock/<id>/<path>,
  that always expire (30 days at most), have tighter limits and keep no record of calls.
"""
