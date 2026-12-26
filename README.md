<img src="https://raw.githubusercontent.com/subvincdebian/subvincdebian/228fedbb64bbc9c14d464b63a747f10ad5449c71/assets/repo-Genyxo.svg" alt="Genyxo project overview" width="100%" />

# Genyxo

Commercial AI platform built for a client, with a web interface for chat and AI-service integrations.

[Website](https://genyxo.com) · [Frontend](apps/web) · [Backend](apps/backend) · [Documentation](docs/README.md) · [Agent guide](AGENTS.md) · [Code graph](docs/graphs/README.md) · [Domains](docs/domains/README.md)

## Project at a glance

- Responsive web interface, chat interactions, localization and account screens.
- React, TypeScript and Next.js frontend, migrated from HTML, CSS and vanilla JavaScript.
- NestJS/TypeScript backend with TypeORM, MySQL or PostgreSQL configuration, Redis and external AI APIs.
- Existing frontend controllers are retained for some complex interactions; the migration is not fully declarative React throughout.

## My contribution

Built the backend and most of the frontend, with occasional frontend help from another developer. My work included two frontend redesigns, mobile layouts, chat improvements, localization and API error handling.

The migration to React/Next.js and complex integrations involved AI-assisted development. My current career focus is frontend development with React, TypeScript and JavaScript.

## Where to start reviewing

| Area                                 | Source                                  |
| ------------------------------------ | --------------------------------------- |
| Routes and layouts                   | [`apps/web/app`](apps/web/app)          |
| Page composition and UI              | [`apps/web/src/fsd`](apps/web/src/fsd)  |
| Feature behavior and API integration | [`features`](apps/web/src/fsd/features) |
| Frontend checks                      | [`apps/web/tests`](apps/web/tests)      |
| API application                      | [`apps/backend`](apps/backend)          |

## Start here

Use Node.js 24.x and pnpm 10.5.2 from the repository root. Check [local setup](docs/local-development.md) before installing, especially if the lockfile or Node version differs.

```sh
pnpm install --frozen-lockfile
pnpm run check:repository
```

Configure the [API](apps/backend/README.md) and [web client](apps/web/README.md), then run `pnpm run start:dev` and `pnpm run web:dev` in separate terminals. Default ports are 3000 and 3001. The local guide also covers Docker and Mailpit.

## Working on Genyxo

- Plan a change with the [product brief](docs/briefs/product.md) and [task template](docs/briefs/change.md).
- Trace [runtime boundaries](docs/architecture.md) and [architecture decisions](docs/adr/README.md).
- Review [visual rules](DESIGN.md), [interaction contracts](UX-CONTRACT.md) and the [design system](docs/design/README.md).
- Select [checks](CONTRIBUTING.md), review [deployment](DEPLOYMENT.md) or [report a vulnerability privately](SECURITY.md).
