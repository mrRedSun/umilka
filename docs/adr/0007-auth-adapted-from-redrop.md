# Accounts follow redrop's model: invite-only, built-in login, TOTP, OIDC, SSO for admins

Accounts are invite-only. Learners sign in with a password (argon2id) and optional TOTP, or through an OIDC provider such as Authelia. Identities are linked explicitly from the account page or by accepting an invite through OIDC, never matched by email. Sessions are random tokens in a `__Host-` cookie, stored hashed, and remember how they started; with admin-requires-SSO on (the production default), admin actions need a session that started with a real SSO sign-in, and linking an identity never upgrades a password session. Invites and password resets are one-time links an admin creates; no email is sent.

The model is borrowed from redrop, which has run it in production, instead of designing a new one. It is adapted to Effect: application services accept an `Authorized<capability>` value that only the auth service can mint, after re-reading the session on every call once the request body is decoded, so skipping the recheck does not compile.

## Consequences

- No API tokens in v1: nothing here needs machine access. Adding them later means a new principal kind, not a change to sessions.
- Account recovery needs an admin. For an invite-only platform that is acceptable.
- The lesson page is built before accounts. Until then a development-only learner stands in: a separate implementation of the `Auth` service that configuration refuses in production. Because services take `Authorized<C>` and account operations live in their own `Accounts` service, adding accounts replaces that one Layer and changes no service. Nothing is deployed before accounts and single sign-on are complete.
