"""Devvy Studio licensing.

Two halves that share one token format:

- `client` runs inside every desktop backend. It holds the device's signed activation,
  verifies it offline with the public key, and decides what is unlocked.
- `server` is the vendor's licence server. It holds the PRIVATE signing key, issues and
  activates licences, and is mounted only when DEVVY_LICENSE_SERVER=1 (your hosted API).

See docs/licensing-mechanism.md.
"""
