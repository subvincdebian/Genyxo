# Security Policy

For internal verification see the [control matrix](docs/SOC2-CONTROLS.md) and [change checklist](CONTRIBUTING.md). Use the private reporting process below for suspected vulnerabilities.

## Supported Versions

Only the latest release on the default branch (`master`) receives active security fixes.

| Version / Branch     | Supported |
| -------------------- | --------- |
| `master` (latest)    | Yes       |
| Older commits / tags | No        |

## Reporting a Vulnerability

Use [GitHub private vulnerability reporting](https://github.com/subvincdebian/Genyxo/security/advisories/new) to send a report to the maintainers. If you cannot use GitHub advisories, email **security@genyxo.com** with `[SECURITY]` in the subject line.

Keep vulnerability details out of public issues, pull requests, and discussions while the report is being reviewed.

Include:

- The affected component, version, or commit SHA.
- Reproduction steps and preconditions.
- Expected security impact.
- Redacted logs or PoC artifacts (never include live credentials, tokens, or personal data).

## Response & Disclosure SLA

- **Acknowledgement**: within 48 hours.
- **Initial triage & severity assessment**: within 5 business days.
- **Coordinated disclosure window**: 90 days from report acknowledgement (or earlier once a fix is released).

## Scope

In-scope components include:

- Backend API (`apps/backend`), authentication, session revocation, RBAC, and payment/Stripe webhooks.
- Web frontend (`apps/web`), CSP/headers, and public share routes (`/share/[token]`).
- Code execution sandbox (`apps/sandbox`) and headless browser service (`apps/browser`) isolation / SSRF controls.
- OAuth 2.1 / MCP integrations, encrypted credential storage, and tool-execution approval gates.
- Deployment manifests (`k8s/`, `helm/`, `nginx/`, `docker-compose*.yml`) and CI/CD workflows.

Out of scope:

- Third-party AI provider outages or upstream model hallucinations.
- Volumetric DDoS testing against production infrastructure.
- Social engineering or physical attacks.
