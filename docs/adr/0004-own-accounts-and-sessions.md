---
status: accepted (owner, Stage I, 4 Nov 2026)
---
# Role-based accounts with our own sessions, no external identity provider

Coordinators, field responders and admins log in with accounts stored in the gateway database (scrypt-hashed passwords from Node's crypto, httpOnly sameSite session cookies, Origin check against CSRF, login rate limit); citizens stay anonymous. Every authorised write records the user id. An external identity provider was rejected for the prototype: it needs internet during a disaster, a hosting decision and a new dependency. This replaces the shared verifier PIN and the planned coordinator passphrase.
