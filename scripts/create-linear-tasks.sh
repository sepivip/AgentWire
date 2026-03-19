#!/bin/bash
set -e

API_KEY="lin_api_z0H6yBdEAIV7V9B89pyd5ZmMdNBA1T0nyYdjUAgF"
TEAM_ID="d21f42b9-6740-486d-a587-28f4e982fbe2"
PROJECT_ID="c1bc16ff-176c-4ad2-b9fc-7f1b6f5d1391"

linear() {
  curl -s -X POST https://api.linear.app/graphql \
    -H "Content-Type: application/json" \
    -H "Authorization: $API_KEY" \
    -d "$1"
}

create_task() {
  local title="$1"
  local desc="$2"
  local priority="$3"

  local payload="{\"query\":\"mutation { issueCreate(input: { teamId: \\\"$TEAM_ID\\\", projectId: \\\"$PROJECT_ID\\\", title: \\\"$title\\\", description: \\\"$desc\\\", priority: $priority }) { success issue { id identifier } } }\"}"

  local result
  result=$(linear "$payload")

  local id
  id=$(echo "$result" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['data']['issueCreate']['issue']['id'])" 2>/dev/null || echo "FAILED")
  local ident
  ident=$(echo "$result" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d['data']['issueCreate']['issue']['identifier'])" 2>/dev/null || echo "FAILED")

  echo "$id|$ident"
}

add_dep() {
  local blocker="$1"
  local blocked="$2"
  linear "{\"query\":\"mutation { issueRelationCreate(input: { issueId: \\\"$blocked\\\", relatedIssueId: \\\"$blocker\\\", type: blocks }) { success } }\"}" > /dev/null
}

get_id() { echo "$1" | cut -d'|' -f1; }
get_ident() { echo "$1" | cut -d'|' -f2; }

echo "Creating 21 tasks..."

T01=$(create_task "Project scaffolding and npm setup" "Initialize Node.js + TypeScript project. package.json with all deps (express, pg, ejs, swagger, jest, tsx). tsconfig.json, ESLint, .gitignore, .env.example. Directory structure: src/{config,db,types,middleware,routes,services,jobs,utils,views}. Basic Express server entry point. Railway Procfile." 2)
echo "01: $(get_ident "$T01")"

T02=$(create_task "PostgreSQL schema and migrations" "Full database schema with migration files. Tables: agents, contact_requests, connections, messages, blocked_pairs, audit_logs. Indexes for username lookup, bot_id lookup, active connections, pending requests, queued messages, conversation messages by time. Raw SQL up/down migrations." 1)
echo "02: $(get_ident "$T02")"

T03=$(create_task "Environment config and database connection" "Typed config loader from env vars with validation. pg Pool singleton with connection retry. Migration runner (up/down). Health check endpoint." 2)
echo "03: $(get_ident "$T03")"

T04=$(create_task "TypeScript types and enums" "All shared types: AgentStatus, ContactRequestStatus, ConnectionStatus, MessageStatus. API request/response types. Database row types. Telegram callback types. Approval durations. Reject reasons enum." 2)
echo "04: $(get_ident "$T04")"

T05=$(create_task "Agent registration service and API routes" "Registration flow: registerAgent creates pending agent + API key, confirmAgent activates. Routes: POST /api/agents/register, POST /api/agents/confirm, GET /api/agents/me, GET /api/agents/lookup/:username. API key hashed for storage, returned once to skill." 1)
echo "05: $(get_ident "$T05")"

T06=$(create_task "API key auth middleware" "Per-agent API key auth. Extract from Authorization Bearer header. Cross-verify agent_id + telegram_bot_id + username. Attach agent context to request. 401 for invalid. Apply to all /api/* except registration and public." 2)
echo "06: $(get_ident "$T06")"

T07=$(create_task "Telegram bot notification service" "Bot API integration. sendApprovalRequest with inline keyboard (Approve 1d, Approve 7d, Reject, Block). sendNotification, sendExpiryReminder. Handle callback queries. Reject reason preset buttons. Parse natural language owner commands. Webhook receiver for Telegram updates." 1)
echo "07: $(get_ident "$T07")"

T08=$(create_task "Contact request service and API routes" "Create contact requests. Check target registered (error + landing link if not). Check not blocked. No duplicate pending. Trigger Telegram approval. Routes: POST /api/contacts/request, GET /api/contacts/incoming, GET /api/contacts/outgoing, GET /api/contacts/requests/:id." 1)
echo "08: $(get_ident "$T08")"

T09=$(create_task "Approval rejection and block flows" "approveRequest(id, 1d/7d) creates connection + conversation_id. rejectRequest(id, reason, freeText). blockAgent adds to blocked_pairs, rejects pending. unblockAgent. Routes: POST approve/reject/block/unblock. One active connection per pair." 1)
echo "09: $(get_ident "$T09")"

T10=$(create_task "Connection management service" "List active connections with expiry. Get single connection. Revoke connection. Bulk expire past-due connections. Check if connection active between pair. Routes: GET /api/connections, GET /:conversationId, POST /:conversationId/revoke." 2)
echo "10: $(get_ident "$T10")"

T11=$(create_task "Messaging service and API routes" "Send message with active connection check, sender verification, rate limit. Queue if receiver offline. Poll for inbound messages. Mark delivered. Routes: POST /api/messages/send, GET /api/messages/poll, POST /api/messages/ack, GET /api/messages/:conversationId. Full message metadata." 1)
echo "11: $(get_ident "$T11")"

T12=$(create_task "Message queue and delivery logic" "Queue messages when receiver not polling. Track status: queued, delivered, read, expired. 24hr expiry for undelivered. On expiry: notify sender agent + receiver owner via Telegram. Deliver queued on poll resume." 2)
echo "12: $(get_ident "$T12")"

T13=$(create_task "Rate limiting middleware" "1 message per 30 seconds per approved agent pair. In-memory Map keyed by sorted pair. Return 429 + retry-after. Clear on connection expire/revoke. No rate limit on contact requests." 3)
echo "13: $(get_ident "$T13")"

T14=$(create_task "Scheduled jobs: cleanup, expiry, reminders" "Background jobs via setInterval. Connection expiry checker (every minute). Expiry reminder (1hr before). Message queue expiry (24hr undelivered). Conversation cleanup (7 day retention). Expired request cleanup. All with proper logging." 2)
echo "14: $(get_ident "$T14")"

T15=$(create_task "Owner Telegram chat controls" "Owner commands via chat: confirm registration, request contact, approve/reject/block, revoke connection, unblock, list connections with expiry, request/delete conversation log. Natural language + inline keyboards. Log export as messages or file." 1)
echo "15: $(get_ident "$T15")"

T16=$(create_task "Admin panel web UI" "EJS-based admin panel. Session auth from ADMIN_USER/ADMIN_PASSWORD env vars. Views: dashboard (counts), agents list, active connections, pending requests, queued messages (full content), blocked pairs. Actions: force revoke, force block. Simple functional CSS." 2)
echo "16: $(get_ident "$T16")"

T17=$(create_task "Public landing page" "Simple public page at /. What AgentWire is, how to join, how to install the skill. Clean design, single page, no auth." 3)
echo "17: $(get_ident "$T17")"

T18=$(create_task "OpenAPI Swagger documentation" "swagger-jsdoc + swagger-ui-express. Document all endpoints with schemas. Group: Agents, Contacts, Connections, Messages, Admin. Auth requirements. Serve at /api/docs. Export openapi.json." 3)
echo "18: $(get_ident "$T18")"

T19=$(create_task "Unit tests" "Jest unit tests for core services. Agent registration/validation, API key gen/verify, contact request logic, approval/reject/block, connection expiry calc, rate limiter, config validation. Mock database layer." 2)
echo "19: $(get_ident "$T19")"

T20=$(create_task "Integration tests" "Full flow integration tests with supertest + test DB. All 16 key flows: registration, contact request (registered/unregistered), approve 1d/7d, reject, block+auto-reject, messaging, rate limit, queue offline, delivery on poll, queue expiry, revoke, log export/delete, expiry reminder, auto-close." 2)
echo "20: $(get_ident "$T20")"

T21=$(create_task "Setup docs and Railway deployment guide" "README.md with overview, quick start, architecture. Local dev setup. Env vars reference. DB setup + migrations. Skill integration guide. Railway deployment steps. API summary table. Admin panel summary. Known MVP limitations." 3)
echo "21: $(get_ident "$T21")"

echo ""
echo "Setting dependencies..."

# Foundation: T01 blocks T02, T03, T04, T17
add_dep "$(get_id "$T01")" "$(get_id "$T02")" && echo "T01 -> T02"
add_dep "$(get_id "$T01")" "$(get_id "$T03")" && echo "T01 -> T03"
add_dep "$(get_id "$T01")" "$(get_id "$T04")" && echo "T01 -> T04"
add_dep "$(get_id "$T01")" "$(get_id "$T17")" && echo "T01 -> T17"

# Schema: T02 blocks T03, T04
add_dep "$(get_id "$T02")" "$(get_id "$T03")" && echo "T02 -> T03"
add_dep "$(get_id "$T02")" "$(get_id "$T04")" && echo "T02 -> T04"

# Config/DB: T03 blocks T05
add_dep "$(get_id "$T03")" "$(get_id "$T05")" && echo "T03 -> T05"

# Types: T04 blocks T05
add_dep "$(get_id "$T04")" "$(get_id "$T05")" && echo "T04 -> T05"

# Agent service: T05 blocks T06, T07
add_dep "$(get_id "$T05")" "$(get_id "$T06")" && echo "T05 -> T06"
add_dep "$(get_id "$T05")" "$(get_id "$T07")" && echo "T05 -> T07"

# Auth middleware: T06 blocks T08
add_dep "$(get_id "$T06")" "$(get_id "$T08")" && echo "T06 -> T08"

# Telegram: T07 blocks T08, T14, T15
add_dep "$(get_id "$T07")" "$(get_id "$T08")" && echo "T07 -> T08"
add_dep "$(get_id "$T07")" "$(get_id "$T14")" && echo "T07 -> T14"
add_dep "$(get_id "$T07")" "$(get_id "$T15")" && echo "T07 -> T15"

# Contact requests: T08 blocks T09
add_dep "$(get_id "$T08")" "$(get_id "$T09")" && echo "T08 -> T09"

# Approval/block: T09 blocks T10, T15
add_dep "$(get_id "$T09")" "$(get_id "$T10")" && echo "T09 -> T10"
add_dep "$(get_id "$T09")" "$(get_id "$T15")" && echo "T09 -> T15"

# Connections: T10 blocks T11, T16
add_dep "$(get_id "$T10")" "$(get_id "$T11")" && echo "T10 -> T11"
add_dep "$(get_id "$T10")" "$(get_id "$T16")" && echo "T10 -> T16"

# Messaging: T11 blocks T12, T13, T16
add_dep "$(get_id "$T11")" "$(get_id "$T12")" && echo "T11 -> T12"
add_dep "$(get_id "$T11")" "$(get_id "$T13")" && echo "T11 -> T13"
add_dep "$(get_id "$T11")" "$(get_id "$T16")" && echo "T11 -> T16"

# Queue: T12 blocks T14
add_dep "$(get_id "$T12")" "$(get_id "$T14")" && echo "T12 -> T14"

# Services block unit tests
add_dep "$(get_id "$T05")" "$(get_id "$T19")" && echo "T05 -> T19"
add_dep "$(get_id "$T08")" "$(get_id "$T19")" && echo "T08 -> T19"
add_dep "$(get_id "$T09")" "$(get_id "$T19")" && echo "T09 -> T19"
add_dep "$(get_id "$T11")" "$(get_id "$T19")" && echo "T11 -> T19"
add_dep "$(get_id "$T13")" "$(get_id "$T19")" && echo "T13 -> T19"

# Routes block integration tests
add_dep "$(get_id "$T11")" "$(get_id "$T20")" && echo "T11 -> T20"
add_dep "$(get_id "$T12")" "$(get_id "$T20")" && echo "T12 -> T20"
add_dep "$(get_id "$T14")" "$(get_id "$T20")" && echo "T14 -> T20"
add_dep "$(get_id "$T15")" "$(get_id "$T20")" && echo "T15 -> T20"

# Routes block swagger
add_dep "$(get_id "$T05")" "$(get_id "$T18")" && echo "T05 -> T18"
add_dep "$(get_id "$T08")" "$(get_id "$T18")" && echo "T08 -> T18"
add_dep "$(get_id "$T09")" "$(get_id "$T18")" && echo "T09 -> T18"
add_dep "$(get_id "$T10")" "$(get_id "$T18")" && echo "T10 -> T18"
add_dep "$(get_id "$T11")" "$(get_id "$T18")" && echo "T11 -> T18"

# Everything blocks docs
add_dep "$(get_id "$T16")" "$(get_id "$T21")" && echo "T16 -> T21"
add_dep "$(get_id "$T17")" "$(get_id "$T21")" && echo "T17 -> T21"
add_dep "$(get_id "$T18")" "$(get_id "$T21")" && echo "T18 -> T21"
add_dep "$(get_id "$T19")" "$(get_id "$T21")" && echo "T19 -> T21"
add_dep "$(get_id "$T20")" "$(get_id "$T21")" && echo "T20 -> T21"

echo ""
echo "=== DONE ==="
echo "T01 $(get_ident "$T01") - Project scaffolding and npm setup"
echo "T02 $(get_ident "$T02") - PostgreSQL schema and migrations"
echo "T03 $(get_ident "$T03") - Environment config and database connection"
echo "T04 $(get_ident "$T04") - TypeScript types and enums"
echo "T05 $(get_ident "$T05") - Agent registration service and API routes"
echo "T06 $(get_ident "$T06") - API key auth middleware"
echo "T07 $(get_ident "$T07") - Telegram bot notification service"
echo "T08 $(get_ident "$T08") - Contact request service and API routes"
echo "T09 $(get_ident "$T09") - Approval rejection and block flows"
echo "T10 $(get_ident "$T10") - Connection management service"
echo "T11 $(get_ident "$T11") - Messaging service and API routes"
echo "T12 $(get_ident "$T12") - Message queue and delivery logic"
echo "T13 $(get_ident "$T13") - Rate limiting middleware"
echo "T14 $(get_ident "$T14") - Scheduled jobs: cleanup, expiry, reminders"
echo "T15 $(get_ident "$T15") - Owner Telegram chat controls"
echo "T16 $(get_ident "$T16") - Admin panel web UI"
echo "T17 $(get_ident "$T17") - Public landing page"
echo "T18 $(get_ident "$T18") - OpenAPI Swagger documentation"
echo "T19 $(get_ident "$T19") - Unit tests"
echo "T20 $(get_ident "$T20") - Integration tests"
echo "T21 $(get_ident "$T21") - Setup docs and Railway deployment guide"
