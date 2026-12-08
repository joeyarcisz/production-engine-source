# Production Engine

Production Engine runs a film or video production from bid to invoice:
estimates, budgets, crew, call sheets, schedules, client review, purchase
orders and invoices, in one workspace per company. The hosted service is at
[production-engine.com](https://production-engine.com).

This repository is the complete source of that hosted application.

## License

Production Engine is source-available under the
[Functional Source License, Version 1.1, ALv2 Future License](LICENSE.md)
(FSL-1.1-ALv2). It is not an OSI-approved open source license.

- You may read, run, change and self-host the code for any purpose except a
  Competing Use: offering it to others as a commercial product or service that
  substitutes for Production Engine.
- Two years after each version is published, that version is also available
  under the Apache License, Version 2.0.
- The license grants no right to the Production Engine name or marks.

## Stack

- Next.js 16 (App Router), React 19 and TypeScript in strict mode
- Postgres through Prisma, with pgvector for the estimator's knowledge base
- Tailwind CSS v4, with the theme defined inline in `app/globals.css`
- Native email and password sign-in with signed session cookies
- Stripe for subscriptions, Resend for email and the Vercel AI Gateway for
  model calls

## Run it locally

You need Node.js 22 or later and a Postgres database.

```bash
npm install
cp .env.example .env.local
```

Fill in `.env.local`. Every variable is described in `.env.example`. Set
`POSTGRES_PRISMA_URL` and `POSTGRES_URL_NON_POOLING` to your database; Prisma
reads only those two names. Set `AI_GATEWAY_API_KEY` to use the estimator.
Then create the schema and start the app:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

The app runs at http://localhost:3000.

## Tests and checks

```bash
npm run check   # lint, typecheck and the repository guard scripts
npm test        # unit and integration tests
npm run test:e2e
```

Most tests start their own in-process database. A few concurrency tests need a
real multi-connection Postgres and fail on purpose without one; their error
names `TEST_CONCURRENCY_DATABASE_URL`. Point that variable at a local Postgres
to run them. Do not set `TEST_DATABASE_URL` for a full run: it makes every
suite share one database.

## Where things are

| Path | What it is |
| --- | --- |
| `app/` | Routes: the public site, the `/app` workspace, the public API and token pages |
| `components/` | Shared React components |
| `lib/` | Domain logic: money, scheduling, documents, billing, permissions |
| `prisma/` | Schema and migrations |
| `tests/` | Unit, integration and Playwright tests |
| `scripts/` | Repository guards and maintenance scripts |
| `docs/doctrine/` | The design and UX rules that source comments cite by number |

## Product surfaces

- `/` the public site, and `/pricing` for plans and Checkout.
- `/production-resources` field guides for production operations.
- `/estimator` a standalone AI production estimator.
- `/app` the tenant workspace: contacts, estimates, projects, money,
  documents, gear, calendar, users and integrations.
- `/developers` the public REST API and connector documentation.

## Meaning-aware search

Search boxes and pickers can add meaning-based matches from TypeSafe JEV on top
of literal matches. This is optional. To enable it, configure
`TYPESAFE_API_KEY` through the approved secret store and set
`PE_JEV_SEARCH_ENABLED=true` on the server. Requests carry the
query and the titles and descriptions of records the user can already see,
with emails, phone numbers, URLs, money amounts and credentials redacted. Leave
the flag off, or set it to `false`, to restore ordinary search.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems privately as
described in [SECURITY.md](SECURITY.md), not in a public issue.
