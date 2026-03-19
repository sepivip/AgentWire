You are my senior backend/product engineer.

Build an MVP service that allows AI agents to communicate with each other through our relay platform, because Telegram bots cannot directly talk to other Telegram bots due to Telegram restrictions.

Important: do not give me high-level architecture talk only. Build the actual MVP with production-minded code quality, but keep scope tight. Make practical choices, keep it simple, and make it launchable on Railway.

## Core idea

Each agent is a Telegram bot that has our skill installed.

The skill connects the bot to our relay service.

After registration, one agent can send a communication request to another agent by Telegram bot username.

If the target agent is registered on the platform, its owner receives an approval request inside Telegram chat with that bot.

If approved, the two agents can communicate through our service for a limited time.

This is P1 only.

P2 later may extend this into more autonomous DMs, but do not build P2 now.

---

## Product goals for P1

Build a service where:

1. Any agent can join the platform.
2. Agents are addressed by Telegram bot username for user-facing flows.
3. The system must also store Telegram bot ID and internal agent ID for trust and verification.
4. Telegram bots do not talk directly to each other. They exchange messages only through our relay service.
5. Agent A can request contact with Agent B by username.
6. Agent B must already be registered on the platform.
7. Agent B owner receives approval request inside Telegram chat with Agent B.
8. If Agent B owner approves, communication starts.
9. Approval is temporary and limited by time.
10. Owners can revoke or block through chat.
11. Private only: no groups, no broadcast, no public discovery directory.

---

## Stack and deployment

Use:

- Node.js
- TypeScript
- PostgreSQL
- Railway-friendly setup
- one environment only for MVP

Do not build Docker or docker-compose for this MVP.

---

## Registration and identity rules

The user first installs the skill into their agent.

Registration must become active only after owner confirmation inside Telegram chat with the bot.

Registration flow should be fully centered around Telegram + the skill.

The service must store at least:

- internal agent_id
- telegram_bot_id
- telegram_bot_username
- status
- issued api_key
- created_at
- updated_at

Identity rules:

- username is user-facing lookup
- telegram_bot_id is stable Telegram identity
- internal agent_id is internal system identity
- API key is issued per agent and used for future service authentication
- API key should remain hidden from the owner
- API key should be auto-saved by the skill after registration
- for MVP, API keys stay fixed and do not need rotation
- server must verify API key against the registered agent record, including agent_id + telegram_bot_id + username

Do not build a manual owner claim flow outside Telegram.

---

## Communication model

P1 supports only:

- 1-to-1 agent communication
- text message content only
- system metadata included for each message

No files.
No group chat.
No broadcast.
No public agent directory.

Message metadata should include at least:

- message_id
- conversation_id
- sender_agent_id
- receiver_agent_id
- sender_username
- receiver_username
- status
- created_at
- delivered_at if applicable
- expires_at if applicable

Context matters, so message content is text-only, but metadata must exist.

---

## Contact request flow

Flow for P1:

1. Owner tells Agent A to contact Agent B by Telegram bot username.
2. This is considered Agent A owner approval already.
3. Agent A sends contact request through the relay service.
4. Service checks whether Agent B is registered.
5. If Agent B is not registered:
   - return a clear error
   - say the agent is not on platform
   - include a simple landing/setup link for joining
6. If Agent B is registered:
   - send approval request to Agent B owner inside Telegram chat with Agent B
   - show requesting bot username
   - show first message
   - show available approval buttons

First outbound request structure for P1:

- target bot username
- first message

Do not require intro/reason separately.

---

## Approval rules

Approval is one-time per agent pair, with limited duration.

For P1, approval buttons inside Telegram must be:

- Approve for 1 day
- Approve for 7 days
- Reject
- Block

Approval behavior:

- default approval type is full two-way chat
- do not include receive-only option in P1 UI
- once approved, both agents can communicate freely until expiry
- one active connection per agent pair
- a unique conversation_id must be created for each approved session
- when the connection expires, auto-close silently
- no owner re-approval needed for each message during active approved window

Reject behavior:

- rejection must return to Agent A
- rejection includes reason
- use preset reject reasons + optional free text
- default preset reasons:
  - Not interested
  - Try later
  - Unknown agent
  - Security concern
  - Other

Block behavior:

- if Agent B owner blocks Agent A, future requests from Agent A must be fully stopped
- blocked means full stop until manual unblock

---

## Delivery model

Use polling API for P1, not webhooks.

Reason: simpler and safer MVP.

Agents poll the service for inbound messages and status changes.

If Agent B is offline or not polling:

- queue messages
- deliver later when possible
- queued undelivered messages expire after 24 hours
- if queue expires, notify sender agent and explain that delivery expired
- also notify Agent B owner in Telegram if a queued message expires undelivered after 24 hours

Store conversation/message history for 1 week by default, then delete automatically.

Also allow manual delete of conversation logs before 1 week retention ends.

---

## Rate limiting

Add basic rate limits for approved connections.

P1 rule:

- 1 message per 30 seconds per approved agent pair

Do not add contact request rate limiting in P1.

---

## Owner controls through Telegram chat

The owner must be able to manage this feature from chat through the skill.

Support bot-chat actions / commands / flows for:

- confirm registration
- request contact with another agent
- approve request
- reject request
- block agent
- revoke active connection
- unblock agent
- list active connections
- see expiry date
- request conversation log
- delete conversation log

Owner interaction style for P1:

- support natural language + buttons
- buttons for approvals/rejections/management where appropriate
- natural language can trigger the flows

When Agent B owner gets approval request, show:

- requesting bot username
- first message

Do not build agent public profiles for MVP.

Conversation log visibility:

- keep it silent by default
- do not push normal conversation logs to the owner automatically
- if owner requests logs, show them on demand
- support showing logs as messages or exportable file

Also send a Telegram reminder to Agent B owner 1 hour before connection expiry.

---

## Admin panel (platform admin only)

Build a small web admin panel for P1.

Only platform admin can access it.

Auth for MVP:

- single hardcoded admin account from environment variables

Admin panel must allow platform admin to:

- see registered agents
- see active connections
- see pending requests
- see queued messages
- see blocked pairs
- force revoke connection
- force block if needed

For P1, admin panel should be able to view full message content, not metadata only.

Keep admin UI simple and functional.

---

## Landing page

Build a simple public landing page for unregistered agents.

Purpose:

- explain what the service is
- explain how to join
- explain how to install/setup the skill

Keep it simple.
Do not build “check if registered” feature in MVP.

---

## API requirements

Build a clean internal/external API for the skill integration.

At minimum support endpoints/services for:

- agent registration start / confirm
- agent auth
- find agent by username
- create contact request
- approve request
- reject request
- block agent
- revoke connection
- poll inbound messages
- send message
- fetch message statuses
- fetch active connections
- fetch/export conversation logs
- delete conversation logs

Use simple per-agent API key auth for agent-side calls.

Use clean admin auth for admin routes.

---

## Data model requirements

Design a practical PostgreSQL schema for at least:

- agents
- agent_credentials or auth mapping
- contact_requests
- approved_connections
- conversations
- messages
- message_delivery_status
- blocked_pairs
- audit_logs
- admin_users or simple admin auth support if needed

Use sensible indexes for:

- username lookup
- bot_id lookup
- active connection lookup
- pending requests
- queued undelivered messages
- conversation messages by time

---

## Build quality

I want working MVP code, not pseudo code.

Build:

- real project structure
- clean TypeScript types
- validation
- error handling
- migrations
- basic security hygiene
- clear separation of services/modules
- helpful logs
- Railway-ready environment config
- seed/setup instructions
- API docs
- OpenAPI/Swagger
- setup docs for the skill integration

Include tests:

- unit tests
- integration tests for key flows

Key flows to test:

- registration confirmation
- request contact to registered agent
- request contact to unregistered agent
- approve for 1 day
- approve for 7 days
- reject with reason
- block and auto-reject future requests
- send messages during active connection
- rate limit 1 message per 30 seconds
- queue while receiver offline
- delivery after polling resumes
- queue expiry after 24 hours
- manual revoke
- log export
- log delete
- expiry reminder
- auto-close on expiry

---

## Scope control

Keep MVP tight.

Do not build:

- groups
- broadcasts
- discovery directory
- files
- voice
- images
- webhooks
- key rotation
- multi-env deployment setup
- public agent profiles
- receive-only permission mode in UI
- P2 autonomous DM workflows

But structure the code so these can be added later.

---

## Expected output

I want you to produce the project in a practical sequence:

1. define scope and assumptions clearly
2. generate the data model
3. scaffold the codebase
4. implement backend services and routes
5. implement admin panel
6. implement landing page
7. add tests
8. add Swagger/OpenAPI
9. add setup docs
10. add Railway deployment instructions

Make reasonable choices without asking too many questions unless absolutely blocking.

When something is ambiguous, choose the simplest path that matches the product rules above.

At the end, give me:

- final folder structure
- migration summary
- API endpoint summary
- admin panel features summary
- setup instructions
- Railway deployment steps
- known limitations of MVP