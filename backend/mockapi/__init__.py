"""Mock APIs: fake endpoints that answer with a fixed status, headers and body.

core.py is shared by the two places that serve them:
- studio/mock_routes.py: local mocks, served by the user's own engine at
  http://127.0.0.1:<port>/api/studio/mock/<id>/<path> (private, free, no expiry needed);
- licensing/mocks.py: hosted mocks with a public address, https://api.thedevvy.com/mock/<id>/<path>,
  that always expire (30 days at most) and have tighter limits.
"""
