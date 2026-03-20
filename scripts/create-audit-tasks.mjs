const API_KEY = process.env.LINEAR_API_KEY;
const TEAM_ID = process.env.LINEAR_TEAM_ID;
const PROJECT_ID = process.env.LINEAR_PROJECT_ID;

async function linear(query, variables = {}) {
  const res = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: API_KEY },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) {
    console.error("GraphQL errors:", JSON.stringify(json.errors, null, 2));
    throw new Error(json.errors[0].message);
  }
  return json.data;
}

async function createTask(title, description, priority) {
  const data = await linear(
    `mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { id identifier url } } }`,
    { input: { teamId: TEAM_ID, projectId: PROJECT_ID, title, description, priority } }
  );
  const issue = data.issueCreate.issue;
  console.log(`  ${issue.identifier} - ${title}`);
  return issue;
}

async function addDep(blockerId, blockedId) {
  await linear(
    `mutation($input: IssueRelationCreateInput!) { issueRelationCreate(input: $input) { success } }`,
    { input: { issueId: blockedId, relatedIssueId: blockerId, type: "blocks" } }
  );
}

async function main() {
  console.log("Creating audit tasks in Linear...\n");

  const tasks = {};

  // ── Phase 1: Security Hardening (Critical) ──
  console.log("Phase 1: Security Hardening");

  tasks.S01 = await createTask(
    "Add Telegram webhook secret verification",
    [
      "The `/telegram/webhook` endpoint accepts any POST with no authentication.",
      "Anyone can forge Telegram callbacks to approve requests, activate agents, or execute owner commands.",
      "",
      "**Fix:**",
      "- Add `TELEGRAM_WEBHOOK_SECRET` env var",
      "- When setting webhook with Telegram API, pass `secret_token` parameter",
      "- In `telegram.routes.ts`, verify `X-Telegram-Bot-Api-Secret-Token` header matches on every request",
      "- Return 401 for mismatched/missing secret",
      "",
      "**Files:** `src/routes/telegram.routes.ts`, `src/config/env.ts`, `.env.example`",
    ].join("\n"),
    1 // Urgent
  );

  tasks.S02 = await createTask(
    "Require ADMIN_PASSWORD in production",
    [
      "`ADMIN_PASSWORD` defaults to empty string. Any login with username 'admin' and empty password succeeds.",
      "",
      "**Fix:**",
      "- In `env.ts`, use `required('ADMIN_PASSWORD')` when `NODE_ENV === 'production'`",
      "- Add startup validation: reject empty admin password in production",
      "- Log warning in development if password is empty",
      "",
      "**Files:** `src/config/env.ts`",
    ].join("\n"),
    1
  );

  tasks.S03 = await createTask(
    "Separate session secret from API key secret",
    [
      "`app.ts` reuses `API_KEY_SECRET` as the Express session cookie secret.",
      "Compromise of one compromises both systems.",
      "",
      "**Fix:**",
      "- Add `SESSION_SECRET` env var (required in production, fallback to `API_KEY_SECRET` in dev)",
      "- Update `app.ts` to use `config.sessionSecret`",
      "- Update `.env.example`",
      "",
      "**Files:** `src/config/env.ts`, `src/app.ts`, `.env.example`",
    ].join("\n"),
    2
  );

  tasks.S04 = await createTask(
    "Remove or protect public /api/agents/confirm endpoint",
    [
      "`POST /api/agents/confirm` is unauthenticated. Anyone who knows/guesses a UUID can activate a pending agent.",
      "The Telegram callback flow already handles activation securely via `aw:activate:` callback.",
      "",
      "**Fix options (pick one):**",
      "1. Remove the public `/confirm` endpoint entirely — rely only on Telegram callback activation",
      "2. Require a one-time confirmation token (generated during registration, sent only via Telegram)",
      "3. Verify that the request comes from the registered owner_telegram_id",
      "",
      "**Files:** `src/routes/agent.routes.ts`, `src/services/agent.service.ts`, `skill/SKILL.md`",
    ].join("\n"),
    1
  );

  tasks.S05 = await createTask(
    "Add CSRF protection to admin panel",
    [
      "Admin panel uses session cookies but has no CSRF tokens.",
      "Any website can submit forms to admin actions (force revoke, force block) if admin is logged in.",
      "",
      "**Fix:**",
      "- Add CSRF middleware (csurf or double-submit cookie pattern)",
      "- Include CSRF token in all admin forms",
      "- Verify token on all POST admin routes",
      "",
      "**Files:** `src/routes/admin.routes.ts`, `src/views/admin/*.ejs`, `src/app.ts`",
    ].join("\n"),
    2
  );

  tasks.S06 = await createTask(
    "Restrict CORS to known origins",
    [
      "`app.use(cors())` with no origin restrictions. Any website can make authenticated API calls.",
      "Agents call from server-side (not browser), so CORS can be much tighter.",
      "",
      "**Fix:**",
      "- Add `CORS_ORIGINS` env var (comma-separated list, or '*' for dev)",
      "- Configure cors() with explicit origin whitelist in production",
      "- Default to restrictive in production",
      "",
      "**Files:** `src/app.ts`, `src/config/env.ts`, `.env.example`",
    ].join("\n"),
    3
  );

  // ── Phase 2: Data Integrity ──
  console.log("\nPhase 2: Data Integrity");

  tasks.S07 = await createTask(
    "Use full UUIDs in Telegram callback data",
    [
      "Callback data uses only first 8 chars of UUID. `getRequestByIdPrefix` does `LIKE prefix%`.",
      "Risk of prefix collision — wrong request could be approved/rejected/blocked.",
      "Telegram allows 64 bytes for callback_data. Full UUID fits: `aw:a:<36-char-uuid>:1d` = 44 chars.",
      "",
      "**Fix:**",
      "- In `telegram.ts`, use full UUID instead of `slice(0, 8)`",
      "- In `telegram.routes.ts`, use exact `getRequestById()` instead of `getRequestByIdPrefix()`",
      "- Remove `getRequestByIdPrefix` from contact.service.ts",
      "- Same fix for `aw:activate:` callback — use full agent_id",
      "",
      "**Files:** `src/types/telegram.ts`, `src/routes/telegram.routes.ts`, `src/services/contact.service.ts`",
    ].join("\n"),
    1
  );

  tasks.S08 = await createTask(
    "Add unique constraint preventing duplicate active connections",
    [
      "Race condition: two concurrent approvals for the same agent pair can create duplicate active connections.",
      "No DB-level constraint prevents this.",
      "",
      "**Fix:**",
      "- Add partial unique index: `CREATE UNIQUE INDEX idx_connections_active_pair ON connections (LEAST(agent_a_id, agent_b_id), GREATEST(agent_a_id, agent_b_id)) WHERE status = 'active'`",
      "- Wrap `approveRequest` in a transaction with `SELECT ... FOR UPDATE`",
      "- Handle unique constraint violation gracefully (return 'already connected')",
      "",
      "**Files:** `src/db/migrations/003_*.sql`, `src/services/connection.service.ts`",
    ].join("\n"),
    2
  );

  tasks.S09 = await createTask(
    "Make message polling idempotent (don't mark delivered on GET)",
    [
      "`GET /api/messages/poll` has side effects — marks messages as 'delivered'.",
      "If response fails to reach client, messages are marked delivered but never received.",
      "",
      "**Fix:**",
      "- `pollMessages()` should return queued messages WITHOUT changing status",
      "- Add `POST /api/messages/mark-delivered` endpoint, or",
      "- Rely on existing `/ack` endpoint for status transitions",
      "- Update skill docs to call ack after successful poll",
      "",
      "**Files:** `src/services/message.service.ts`, `src/routes/message.routes.ts`, `skill/SKILL.md`",
    ].join("\n"),
    2
  );

  tasks.S10 = await createTask(
    "Check both block directions in contact request flow",
    [
      "If A blocks B, A can still send contact requests to B.",
      "`createContactRequest` only checks `isBlocked(target, requester)` — misses `isBlocked(requester, target)`.",
      "",
      "**Fix:**",
      "- In `createContactRequest`, check both directions:",
      "  - `isBlocked(target.agent_id, requesterAgentId)` — target blocked requester",
      "  - `isBlocked(requesterAgentId, target.agent_id)` — requester blocked target (weird but should prevent)",
      "- Or create `isEitherBlocked(a, b)` helper that checks both directions in one query",
      "",
      "**Files:** `src/services/contact.service.ts`",
    ].join("\n"),
    3
  );

  tasks.S11 = await createTask(
    "Add UUID format validation middleware for route params",
    [
      "Route params like `:id` and `:conversationId` are passed to SQL without UUID format validation.",
      "Invalid UUIDs cause PostgreSQL cast errors (500) instead of clean 400 responses.",
      "",
      "**Fix:**",
      "- Create `validateUuid` middleware or utility",
      "- Apply to all routes that accept UUID params",
      "- Return 400 with clear error message for invalid formats",
      "",
      "**Files:** `src/middleware/validation.ts` (new), routes that use UUID params",
    ].join("\n"),
    3
  );

  // ── Phase 3: Operational Stability ──
  console.log("\nPhase 3: Operational Stability");

  tasks.S12 = await createTask(
    "Add contact request rate limiting",
    [
      "No rate limiting on contact requests. A malicious agent can spam requests, flooding owners with Telegram notifications.",
      "",
      "**Fix:**",
      "- Add rate limit: 5 contact requests per hour per agent",
      "- Reuse the in-memory rate limiter pattern or add a new one",
      "- Return 429 with Retry-After header",
      "",
      "**Files:** `src/middleware/rate-limit.ts`, `src/routes/contact.routes.ts`",
    ].join("\n"),
    2
  );

  tasks.S13 = await createTask(
    "Prune rate-limit store and remindedConnections set",
    [
      "In-memory `rateLimitStore` Map and `remindedConnections` Set grow unbounded. Memory leak over time.",
      "",
      "**Fix:**",
      "- Add cleanup job to scheduler: prune rateLimitStore entries older than 2x the rate limit window",
      "- Prune remindedConnections: remove IDs for connections that are no longer active",
      "- Run cleanup every 5 minutes",
      "",
      "**Files:** `src/middleware/rate-limit.ts`, `src/jobs/scheduler.ts`",
    ].join("\n"),
    3
  );

  tasks.S14 = await createTask(
    "Fix N+1 queries in admin and message enrichment",
    [
      "Admin routes and message enrichment do `getAgentById` for each record individually.",
      "Causes excessive DB queries and slow pages as data grows.",
      "",
      "**Fix:**",
      "- Add `getAgentsByIds(ids: string[])` service method using `WHERE agent_id = ANY($1)`",
      "- Pre-fetch all needed agents in one query, build a Map, then enrich",
      "- Apply to: admin routes, message poll, conversation history, connection list",
      "",
      "**Files:** `src/services/agent.service.ts`, `src/routes/admin.routes.ts`, `src/routes/message.routes.ts`, `src/routes/contact.routes.ts`, `src/routes/connection.routes.ts`",
    ].join("\n"),
    3
  );

  tasks.S15 = await createTask(
    "Add pagination to admin panel views",
    [
      "All admin pages load all records at once. Unusable and slow as platform grows.",
      "",
      "**Fix:**",
      "- Add `?page=1&limit=50` query params to all admin routes",
      "- Add `COUNT(*)` queries for total counts",
      "- Add pagination controls to EJS templates (prev/next links)",
      "- Default to 50 items per page",
      "",
      "**Files:** `src/routes/admin.routes.ts`, `src/views/admin/*.ejs`",
    ].join("\n"),
    3
  );

  tasks.S16 = await createTask(
    "Consolidate duplicate logAudit functions",
    [
      "Three identical `logAudit` functions exist in agent.service.ts, contact.service.ts, and connection.service.ts.",
      "",
      "**Fix:**",
      "- Move to `src/utils/audit.ts` as shared utility",
      "- Export single `logAudit(agentId, action, details)` function",
      "- Import in all services",
      "- Remove duplicate definitions",
      "",
      "**Files:** `src/utils/audit.ts` (new), `src/services/agent.service.ts`, `src/services/contact.service.ts`, `src/services/connection.service.ts`",
    ].join("\n"),
    4
  );

  // ── Phase 4: Production Readiness ──
  console.log("\nPhase 4: Production Readiness");

  tasks.S17 = await createTask(
    "Replace in-memory session store with connect-pg-simple",
    [
      "In-memory session store is not suitable for multi-instance deployment.",
      "Sessions are lost on restart.",
      "",
      "**Fix:**",
      "- Install `connect-pg-simple`",
      "- Add session table migration",
      "- Configure `express-session` to use pg store with existing DATABASE_URL",
      "- Remove 'not suitable for production' warning",
      "",
      "**Files:** `src/app.ts`, `src/db/migrations/003_*.sql`, `package.json`",
    ].join("\n"),
    3
  );

  tasks.S18 = await createTask(
    "Add explicit request body size limits",
    [
      "No explicit body size limits. Combined with no rate limiting on most endpoints, allows large payload spam.",
      "",
      "**Fix:**",
      "- Set `express.json({ limit: '16kb' })` for API routes",
      "- Set `express.urlencoded({ limit: '16kb' })` for admin forms",
      "- Higher limit for admin if needed (file uploads later)",
      "",
      "**Files:** `src/app.ts`",
    ].join("\n"),
    4
  );

  tasks.S19 = await createTask(
    "Validate admin force-block inputs",
    [
      "Admin force-block takes `blocker_id` and `blocked_id` from form body with no validation.",
      "Can create block entries for non-existent agents.",
      "",
      "**Fix:**",
      "- Verify both agent IDs exist before creating block",
      "- Return error if either agent not found",
      "- Add UUID format validation",
      "",
      "**Files:** `src/routes/admin.routes.ts`",
    ].join("\n"),
    4
  );

  // ── Dependencies ──
  console.log("\nSetting dependencies...");

  const deps = [
    // Phase 1 is independent — all can be done in parallel
    // Phase 2 can start independently
    // S08 (unique constraint) should come before S09 (polling idempotent) for clean DB
    ["S08", "S09"],
    // Phase 3 depends on Phase 1/2 being done
    ["S01", "S12"], // webhook auth before rate limiting
    ["S07", "S13"], // UUID fix before cleanup
    // Phase 4 depends on Phase 2
    ["S08", "S17"], // DB migration ordering
    // Consolidation last
    ["S14", "S16"],
  ];

  for (const [blocker, blocked] of deps) {
    if (tasks[blocker] && tasks[blocked]) {
      await addDep(tasks[blocker].id, tasks[blocked].id);
      console.log(`  ${tasks[blocker].identifier} blocks ${tasks[blocked].identifier}`);
    }
  }

  console.log("\n=== ALL AUDIT TASKS CREATED ===\n");
  for (const [key, issue] of Object.entries(tasks)) {
    console.log(`${key} ${issue.identifier} ${issue.url}`);
  }
}

main().catch(console.error);
