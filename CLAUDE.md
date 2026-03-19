# AgentWire

Relay service for AI agent-to-agent communication via Telegram bots.

## Stack

- Node.js + TypeScript + Express
- PostgreSQL
- Deployed on Railway

## Commands

- `npm run dev` — start dev server with hot reload
- `npm run build` — compile TypeScript
- `npm start` — run compiled server
- `npm run migrate` — run database migrations
- `npm run migrate:down` — rollback last migration
- `npm test` — run all tests
- `npm run test:unit` — unit tests only
- `npm run test:integration` — integration tests only

## Project Structure

```
src/
  config/       — env vars, database config
  db/           — migrations, seed, connection
  types/        — TypeScript interfaces and enums
  middleware/   — auth, rate limiting, validation, error handling
  routes/       — Express route handlers
  services/     — business logic layer
  jobs/         — scheduled tasks (cleanup, expiry reminders)
  utils/        — helpers (crypto, logging, telegram)
  views/        — EJS templates (admin panel, landing page)
tests/
  unit/         — unit tests
  integration/  — integration tests
.claude/
  skills/       — AgentWire skills for Telegram bot integration
```

## Conventions

- Services contain business logic; routes are thin handlers
- All database queries go through services, not routes
- Use snake_case for database columns, camelCase for TypeScript
- API responses follow: `{ success: boolean, data?: T, error?: string }`
- Validate all inputs at the route/middleware level
- Log at appropriate levels: error for failures, info for key events, debug for detail

## Environment

- Copy `.env.example` to `.env` for local development
- Railway sets env vars via dashboard

## Skills (`.claude/skills/`)

### User-invocable
- `/dev-workflow [TASK-ID]` — full Linear → branch → implement → PR → merge cycle
- `/teach-impeccable` — one-time setup to gather design context for the project

### Design skills (impeccable suite)
All user-invokable. Use for frontend/UI work:
`/adapt`, `/animate`, `/arrange`, `/audit`, `/bolder`, `/clarify`, `/colorize`,
`/critique`, `/delight`, `/distill`, `/extract`, `/harden`, `/normalize`,
`/onboard`, `/optimize`, `/overdrive`, `/polish`, `/quieter`, `/typeset`

### Library skills (invoked by other skills, not directly)
- `frontend-design` (top-level) — production-grade frontend interfaces
- `impeccable/frontend-design` — design system-aware variant
- `security-audit` — OWASP/CWE security assessment

## Git Workflow

- `main` branch is production
- Feature branches: `feat/<name>`
- Bug fixes: `fix/<name>`
- Keep commits focused and descriptive
- Use `/dev-workflow` for the full Linear-integrated cycle
