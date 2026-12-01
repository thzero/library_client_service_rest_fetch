# Security policy

## Supported versions

| Version | Supported |
|---|---|
| 0.19.x | Yes |
| Older | No |

Only the latest minor release receives security fixes. Upgrade before reporting.

## Reporting a vulnerability

Do not open a public issue for a security problem.

Report it privately through [GitHub security advisories](https://github.com/thzero/library_client_service_rest_fetch/security/advisories/new). Include:

- the version of `@thzero/library_client_service_rest_fetch` affected
- a description of the problem and its impact
- steps or code to reproduce it

You should get an acknowledgment within 7 days. Once a fix is released the advisory is published with credit to the reporter, unless you ask otherwise.

## Deployment notes

- Requests use fetch's default `credentials: 'same-origin'` and always resolve under the backend's configured `baseUrl`, so an absolute url cannot point them at another host. Use an `https` `baseUrl`.
- Requests time out after 30 seconds unless the backend config sets `timeout`.
- Url replacements are encoded, and a missing one throws.
