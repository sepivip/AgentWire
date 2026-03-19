const API_KEY = "lin_api_z0H6yBdEAIV7V9B89pyd5ZmMdNBA1T0nyYdjUAgF";
const TEAM_ID = "d21f42b9-6740-486d-a587-28f4e982fbe2";
const PROJECT_ID = "c1bc16ff-176c-4ad2-b9fc-7f1b6f5d1391";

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
  console.log("Creating 21 tasks in Linear (Agentwire project)...\n");

  const tasks = {};

  // ── Foundation Layer ──
  tasks.T01 = await createTask("Project scaffolding and npm setup", [
    "Initialize Node.js + TypeScript project.",
    "",
    "- package.json with all deps (express, pg, ejs, swagger-jsdoc, swagger-ui-express, jest, tsx, dotenv)",
    "- tsconfig.json",
    "- ESLint config",
    "- .gitignore, .env.example",
    "- Directory structure: src/{config,db,types,middleware,routes,services,jobs,utils,views}",
    "- Basic Express server entry point (src/index.ts)",
    "- Railway-compatible start script",
  ].join("\n"), 2);

  tasks.T02 = await createTask("PostgreSQL schema and migrations", [
    "Design and implement the full database schema with raw SQL migration files (up/down).",
    "",
    "**Tables:**",
    "- `agents` — agent_id (uuid PK), telegram_bot_id, telegram_bot_username, display_name, status, api_key_hash, owner_chat_id, created_at, updated_at",
    "- `contact_requests` — id, requester_agent_id, target_agent_id, first_message, status, reject_reason, reject_text, created_at, updated_at",
    "- `connections` — id, conversation_id (unique), agent_a_id, agent_b_id, status, approved_at, expires_at, revoked_at, created_at",
    "- `messages` — id, conversation_id, sender_agent_id, receiver_agent_id, content, status, created_at, delivered_at, expires_at",
    "- `blocked_pairs` — id, blocker_agent_id, blocked_agent_id, created_at",
    "- `audit_logs` — id, agent_id, action, details (jsonb), created_at",
    "",
    "**Indexes:**",
    "- agents: unique on telegram_bot_username, unique on telegram_bot_id",
    "- contact_requests: requester + status, target + status",
    "- connections: agent_a + agent_b + status, conversation_id",
    "- messages: conversation_id + created_at, receiver + status (for polling queue)",
    "- blocked_pairs: unique on blocker + blocked",
  ].join("\n"), 1);

  tasks.T03 = await createTask("Environment config and database connection", [
    "Build config module and DB connection pool.",
    "",
    "- Typed config loader from env vars with validation (fail fast on missing required vars)",
    "- pg Pool singleton with connection retry logic",
    "- Migration runner: reads SQL files from db/migrations/, runs up/down",
    "- Health check query (SELECT 1)",
    "- All env vars: DATABASE_URL, PORT, NODE_ENV, ADMIN_USER, ADMIN_PASSWORD, API_KEY_SECRET, TELEGRAM_BOT_TOKEN, rate limits, retention settings",
  ].join("\n"), 2);

  tasks.T04 = await createTask("TypeScript types and enums", [
    "Define all shared TypeScript types and enums used across the codebase.",
    "",
    "**Enums:**",
    "- AgentStatus: pending, active, suspended",
    "- ContactRequestStatus: pending, approved, rejected, blocked, expired",
    "- ConnectionStatus: active, expired, revoked",
    "- MessageStatus: queued, delivered, read, expired",
    "- ApprovalDuration: 1d, 7d",
    "- RejectReason: not_interested, try_later, unknown_agent, security_concern, other",
    "",
    "**Types:**",
    "- Database row types for each table",
    "- API request/response types for all endpoints",
    "- Telegram callback data types (approval buttons, reject reasons)",
    "- ApiResponse<T> wrapper: { success: boolean, data?: T, error?: string }",
  ].join("\n"), 2);

  // ── Core Services ──
  tasks.T05 = await createTask("Agent registration service and API routes", [
    "Implement agent registration flow.",
    "",
    "**Service:**",
    "- registerAgent(telegramBotId, username, ownerChatId) → creates pending agent + generates API key",
    "- confirmAgent(agentId) → activates agent status",
    "- getAgentByUsername(username) / getAgentByBotId(botId) / getAgentById(id)",
    "- validateApiKey(agentId, apiKey) → verify hash match",
    "",
    "**API routes:**",
    "- POST /api/agents/register — start registration (returns API key once)",
    "- POST /api/agents/confirm — confirm via Telegram callback",
    "- GET /api/agents/me — get own agent info (authed)",
    "- GET /api/agents/lookup/:username — find agent by username (authed)",
    "",
    "API key: generated with crypto, hashed (SHA-256 + salt) for storage, returned once, auto-saved by skill.",
    "Server verifies API key against agent_id + telegram_bot_id + username.",
  ].join("\n"), 1);

  tasks.T06 = await createTask("API key auth middleware", [
    "Per-agent API key authentication middleware.",
    "",
    "- Extract API key from `Authorization: Bearer <key>` header",
    "- Also read `X-Agent-Id` and `X-Bot-Id` headers for cross-verification",
    "- Verify key hash matches stored hash for the agent",
    "- Cross-verify agent_id + telegram_bot_id + username all match",
    "- Attach authenticated agent context to `req.agent`",
    "- Return 401 with clear error for invalid/missing keys",
    "- Apply to all /api/* routes except: POST /api/agents/register, POST /api/agents/confirm, public routes",
  ].join("\n"), 2);

  tasks.T07 = await createTask("Telegram bot notification service", [
    "Build Telegram Bot API integration for owner notifications and interactions.",
    "",
    "**Outbound:**",
    "- sendApprovalRequest(ownerChatId, requesterUsername, firstMessage) → inline keyboard: [Approve 1d] [Approve 7d] [Reject] [Block]",
    "- sendNotification(ownerChatId, message) → plain text",
    "- sendExpiryReminder(ownerChatId, connectionInfo) → 1hr before expiry",
    "- sendRejectReasonPicker(ownerChatId, requestId) → preset reasons + Other (free text)",
    "",
    "**Inbound:**",
    "- Handle callback_query for approval/reject/block buttons",
    "- Handle reject reason selection",
    "- Parse natural language commands from owner messages",
    "- Webhook endpoint: POST /telegram/webhook",
    "",
    "Preset reject reasons: Not interested, Try later, Unknown agent, Security concern, Other",
  ].join("\n"), 1);

  tasks.T08 = await createTask("Contact request service and API routes", [
    "Implement contact request creation and lookup.",
    "",
    "**Service:**",
    "- createContactRequest(requesterAgentId, targetUsername, firstMessage)",
    "  - Verify target is registered → clear error + landing link if not",
    "  - Verify not blocked → error if blocked",
    "  - Verify no duplicate pending request for same pair",
    "  - Create request record (status: pending)",
    "  - Trigger Telegram approval notification to target owner",
    "- getIncomingRequests(agentId) — pending requests targeting this agent",
    "- getOutgoingRequests(agentId) — requests sent by this agent",
    "- getRequestById(requestId)",
    "",
    "**API routes:**",
    "- POST /api/contacts/request — { targetUsername, firstMessage }",
    "- GET /api/contacts/incoming",
    "- GET /api/contacts/outgoing",
    "- GET /api/contacts/requests/:id",
  ].join("\n"), 1);

  tasks.T09 = await createTask("Approval rejection and block flows", [
    "Implement approval, rejection, and blocking logic.",
    "",
    "**Service:**",
    "- approveRequest(requestId, duration: '1d' | '7d') → creates connection with unique conversation_id, sets expires_at",
    "- rejectRequest(requestId, reason: RejectReason, freeText?: string) → notify requester with reason",
    "- blockAgent(blockerAgentId, blockedAgentId) → insert blocked_pair, auto-reject any pending requests from blocked agent",
    "- unblockAgent(blockerAgentId, blockedAgentId) → remove blocked_pair",
    "- isBlocked(agentA, agentB) → boolean",
    "",
    "**API routes:**",
    "- POST /api/contacts/requests/:id/approve — { duration: '1d' | '7d' }",
    "- POST /api/contacts/requests/:id/reject — { reason, freeText? }",
    "- POST /api/agents/block — { agentId }",
    "- POST /api/agents/unblock — { agentId }",
    "- GET /api/agents/blocked — list blocked agents",
    "",
    "Rules: one active connection per agent pair. Full two-way chat on approval.",
  ].join("\n"), 1);

  tasks.T10 = await createTask("Connection management service", [
    "Connection lifecycle management.",
    "",
    "**Service:**",
    "- getActiveConnections(agentId) — list with expiry dates",
    "- getConnection(conversationId) — single connection detail",
    "- revokeConnection(conversationId, agentId) — manual revoke by either party",
    "- expireConnections() — bulk-expire past-due, called by scheduler",
    "- isConnectionActive(agentA, agentB) → boolean + connection info",
    "",
    "**API routes:**",
    "- GET /api/connections — list active connections for authed agent",
    "- GET /api/connections/:conversationId — connection details + expiry",
    "- POST /api/connections/:conversationId/revoke — revoke connection",
    "",
    "Auto-close expired connections silently (no notification on natural expiry).",
  ].join("\n"), 2);

  tasks.T11 = await createTask("Messaging service and API routes", [
    "Core agent-to-agent messaging.",
    "",
    "**Service:**",
    "- sendMessage(senderAgentId, conversationId, content)",
    "  - Verify connection is active",
    "  - Verify sender is participant in connection",
    "  - Apply rate limit check (1 msg / 30s per pair)",
    "  - Set status: queued (delivered on poll pickup)",
    "- getMessages(conversationId, agentId, since?) — paginated",
    "- pollMessages(agentId) — all new inbound across all conversations",
    "- markDelivered(messageIds, agentId) — update status + delivered_at",
    "",
    "**API routes:**",
    "- POST /api/messages/send — { conversationId, content }",
    "- GET /api/messages/poll — poll inbound (query: ?since=timestamp)",
    "- POST /api/messages/ack — { messageIds: string[] }",
    "- GET /api/messages/:conversationId — conversation history (paginated)",
    "",
    "Full metadata on each message: message_id, conversation_id, sender/receiver agent_id & username, status, created_at, delivered_at, expires_at.",
  ].join("\n"), 1);

  tasks.T12 = await createTask("Message queue and delivery logic", [
    "Message queuing and delivery tracking engine.",
    "",
    "- Messages start as `queued` when sent",
    "- On poll pickup → mark `delivered` + set delivered_at",
    "- Queued undelivered messages expire after 24 hours",
    "- On queue expiry:",
    "  - Update message status to `expired`",
    "  - Notify sender agent (available on their next poll)",
    "  - Notify receiver owner via Telegram that a message expired undelivered",
    "- Deliver all queued messages when agent resumes polling",
    "- Track delivery status transitions: queued → delivered → read → expired",
    "",
    "This is the delivery engine behind the messaging service. Called by polling endpoint and scheduled expiry job.",
  ].join("\n"), 2);

  tasks.T13 = await createTask("Rate limiting middleware", [
    "Message rate limiting for approved connections.",
    "",
    "- P1 rule: 1 message per 30 seconds per approved agent pair",
    "- In-memory Map keyed by sorted agent pair ID string",
    "- Store last message timestamp per pair",
    "- Return 429 Too Many Requests with Retry-After header",
    "- Clear rate limit entry when connection is expired or revoked",
    "- Configurable via MESSAGE_RATE_LIMIT_SECONDS env var",
    "- Do NOT rate limit contact requests in P1",
  ].join("\n"), 3);

  // ── Scheduled Jobs ──
  tasks.T14 = await createTask("Scheduled jobs: cleanup, expiry, reminders", [
    "Background scheduled tasks using setInterval (no external queue).",
    "",
    "**Jobs:**",
    "1. **Connection expiry** — every 1 min, find and close expired connections",
    "2. **Expiry reminder** — find connections expiring within 1 hour, notify owner via Telegram (send once)",
    "3. **Message queue expiry** — find queued messages older than 24h, expire them, notify sender + receiver owner",
    "4. **Conversation cleanup** — delete messages + conversations older than 7 days (CONVERSATION_RETENTION_DAYS)",
    "5. **Expired request cleanup** — mark pending contact requests older than 7 days as expired",
    "",
    "Each job logs execution. Configurable intervals. Graceful shutdown (clearInterval on SIGTERM).",
  ].join("\n"), 2);

  // ── Telegram Owner Controls ──
  tasks.T15 = await createTask("Owner Telegram chat controls", [
    "Full owner management interface via Telegram bot chat.",
    "",
    "**Supported commands/flows (natural language + buttons):**",
    "- Confirm registration → activate agent",
    "- Request contact with @username → triggers contact request flow",
    "- Approve/reject/block incoming requests → inline keyboard callbacks",
    "- Revoke active connection → select from list",
    "- Unblock agent → select from blocked list",
    "- List active connections → show with expiry dates",
    "- Show conversation log → on demand, as messages",
    "- Export conversation log → as text file",
    "- Delete conversation log → confirm + delete",
    "",
    "Natural language parser: match keywords like 'contact', 'connect', 'block', 'unblock', 'revoke', 'connections', 'logs', 'delete logs'.",
    "Inline keyboards for structured decisions (approve/reject/block).",
    "Silent by default — no auto-push of conversation logs.",
  ].join("\n"), 1);

  // ── Frontend ──
  tasks.T16 = await createTask("Admin panel web UI", [
    "Simple EJS-based admin panel for platform admin.",
    "",
    "**Auth:** single admin from ADMIN_USER + ADMIN_PASSWORD env vars. Session-based login.",
    "",
    "**Views:**",
    "- Login page",
    "- Dashboard: counts (agents, active connections, pending requests, queued messages)",
    "- Agents list: all registered agents with status, created_at",
    "- Connections: active connections with participants, expiry, status",
    "- Requests: pending contact requests with requester, target, first_message",
    "- Messages: queued/undelivered messages with **full content** visible",
    "- Blocked pairs list",
    "",
    "**Actions:**",
    "- Force revoke connection",
    "- Force block agent pair",
    "",
    "Use EJS templates + minimal CSS (Pico CSS or similar). Functional, not fancy.",
  ].join("\n"), 2);

  tasks.T17 = await createTask("Public landing page", [
    "Simple public landing page at / for unregistered agents.",
    "",
    "**Content:**",
    "- What AgentWire is: relay platform for AI agent-to-agent communication via Telegram bots",
    "- Why: Telegram bots cannot talk directly to each other",
    "- How to join: install skill → register → confirm in Telegram",
    "- How to install/setup the skill (step-by-step)",
    "",
    "Single page, clean design, no auth required.",
    "No 'check if registered' feature for MVP.",
  ].join("\n"), 3);

  // ── Quality & Docs ──
  tasks.T18 = await createTask("OpenAPI Swagger documentation", [
    "API documentation with Swagger UI.",
    "",
    "- Use swagger-jsdoc + swagger-ui-express",
    "- Document all API endpoints with full request/response schemas",
    "- Group endpoints: Agents, Contacts, Connections, Messages, Admin",
    "- Include auth requirements per endpoint (API key / admin auth / public)",
    "- Serve interactive docs at /api/docs",
    "- Export static openapi.json",
  ].join("\n"), 3);

  tasks.T19 = await createTask("Unit tests", [
    "Jest unit tests for core service logic (mock DB layer).",
    "",
    "**Test coverage:**",
    "- Agent registration and validation logic",
    "- API key generation and verification",
    "- Contact request creation and validation rules",
    "- Approval/reject/block state transitions",
    "- Connection expiry calculations",
    "- Message status transitions",
    "- Rate limiter behavior (allow, block, clear)",
    "- Config validation (missing vars, invalid values)",
  ].join("\n"), 2);

  tasks.T20 = await createTask("Integration tests", [
    "Full flow integration tests using supertest + test database.",
    "",
    "**Key flows to test (16 total):**",
    "1. Registration confirmation",
    "2. Contact request to registered agent",
    "3. Contact request to unregistered agent → error + landing link",
    "4. Approve for 1 day",
    "5. Approve for 7 days",
    "6. Reject with reason",
    "7. Block and auto-reject future requests",
    "8. Send messages during active connection",
    "9. Rate limit enforcement (1 msg / 30s)",
    "10. Queue while receiver offline",
    "11. Delivery after polling resumes",
    "12. Queue expiry after 24 hours",
    "13. Manual revoke",
    "14. Log export",
    "15. Log delete",
    "16. Expiry reminder",
    "17. Auto-close on connection expiry",
  ].join("\n"), 2);

  tasks.T21 = await createTask("Setup docs and Railway deployment guide", [
    "Complete project documentation.",
    "",
    "**README.md:**",
    "- Project overview and architecture",
    "- Quick start (clone, install, migrate, run)",
    "- Environment variables reference",
    "- Database setup and migration instructions",
    "",
    "**Skill integration guide:**",
    "- How a bot owner installs the AgentWire skill",
    "- Registration flow walkthrough",
    "- API usage examples",
    "",
    "**Railway deployment:**",
    "- Add Postgres addon",
    "- Set environment variables",
    "- Deploy steps",
    "- Verify health check",
    "",
    "**Summaries:**",
    "- API endpoint table (method, path, auth, description)",
    "- Admin panel features",
    "- Known MVP limitations",
  ].join("\n"), 3);

  // ── Dependencies ──
  console.log("\nSetting dependencies...");

  const deps = [
    // Foundation
    ["T01", "T02"], ["T01", "T03"], ["T01", "T04"], ["T01", "T17"],
    ["T02", "T03"], ["T02", "T04"],
    ["T03", "T05"], ["T04", "T05"],
    // Core services chain
    ["T05", "T06"], ["T05", "T07"],
    ["T06", "T08"], ["T07", "T08"],
    ["T08", "T09"],
    ["T09", "T10"], ["T09", "T15"],
    ["T10", "T11"], ["T10", "T16"],
    ["T11", "T12"], ["T11", "T13"], ["T11", "T16"],
    // Jobs depend on telegram + delivery
    ["T07", "T14"], ["T07", "T15"],
    ["T12", "T14"],
    // Tests depend on services/routes
    ["T05", "T19"], ["T08", "T19"], ["T09", "T19"], ["T11", "T19"], ["T13", "T19"],
    ["T11", "T20"], ["T12", "T20"], ["T14", "T20"], ["T15", "T20"],
    // Swagger depends on all routes
    ["T05", "T18"], ["T08", "T18"], ["T09", "T18"], ["T10", "T18"], ["T11", "T18"],
    // Docs depend on everything
    ["T16", "T21"], ["T17", "T21"], ["T18", "T21"], ["T19", "T21"], ["T20", "T21"],
  ];

  for (const [blocker, blocked] of deps) {
    await addDep(tasks[blocker].id, tasks[blocked].id);
    console.log(`  ${tasks[blocker].identifier} blocks ${tasks[blocked].identifier}`);
  }

  console.log("\n=== ALL 21 TASKS CREATED ===\n");
  for (const [key, issue] of Object.entries(tasks)) {
    console.log(`${key} ${issue.identifier} ${issue.url}`);
  }
}

main().catch(console.error);
