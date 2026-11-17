# Local Development

ViClickStance is a service-backed application. A source checkout alone does not include a working backend, research data, or user accounts.

## Setup

1. Install the project's dependencies with `npm ci`.
2. Copy `.env.example` to `.env.local`.
3. Configure your own Supabase project and server-side credentials.
4. Review the SQL migrations in `supabase/migrations/` before applying them to your own database. Do not run setup, seed, or repair scripts against an existing production environment without reviewing their effects.
5. Configure Google Drive access if you need source-file synchronization and exports. Optional extraction settings are documented in `.env.example`.
6. Start the application:

```bash
npm run dev
```

The development server listens on `http://localhost:18912/`.

Migration `002_viclickstance_auth_grants.sql` only bootstraps a manager profile if the optional PostgreSQL session setting `app.bootstrap_pm_email` is set to an account in your own authentication project. Set it in the same SQL Editor execution as the migration if needed. No personal account is hardcoded, and existing databases are not modified by changing the migration file in Git.

## Configuration Boundaries

- Keep `.env.local`, service-account JSON, service-role keys, OAuth refresh tokens, and API keys outside Git.
- Server-side credentials must not use a `NEXT_PUBLIC_` variable name.
- `.env.example` contains placeholders, not a working deployment configuration.
- Provision accounts in your own authentication project. No production account is a public demo account.
- The seed script is an administrative tool, not part of the normal application startup. Review its account and password behavior before running it.

## Validation

```bash
npm run typecheck
npm run build
```

These commands check TypeScript and the production build; they do not verify live Drive permissions, external credentials, or dataset quality.

## Deployment

The repository includes Vercel configuration. Configure production environment variables in the deployment provider rather than committing them. A repository connected to a production branch may trigger deployment on push.

See [integration operations](operations.md) for Drive authentication and retry behavior.
