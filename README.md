# DeskFlow – Multi-Tenant Support-Ticket SaaS Backend

CSC337 Advanced Web Technologies · Lab Assignment 3

Node.js 22 · Express 5 · MongoDB 7 · Mongoose · Socket.IO 4.8 · Redis 7 · Apache Kafka 3.9 · Docker Compose

![Architecture](docs/architecture.png)

## Start in five commands

Requirements: Git and Docker with Compose v2.

```bash
git clone https://github.com/HasnatKhan010/deskflow.git
cd deskflow
cp .env.example .env
docker compose up -d --build --wait
docker compose exec api npm run seed
```

* API: <http://localhost:3000/api/v1>
* Socket test page: <http://localhost:3000/socket-demo.html> (password = `SEED_PASSWORD` from `.env`)
* Health: `/health/live`, `/health/ready`

## Seeded accounts

| Tenant slug | Admin | Agents | Customers |
|---|---|---|---|
| `acme` | admin@acme.test | agent1@, agent2@acme.test | customer1@, customer2@acme.test |
| `globex` | admin@globex.test | agent1@, agent2@globex.test | customer1@, customer2@globex.test |

Each tenant has 5 tickets. All users use the development password in `.env.example`.

## REST API (`/api/v1`)

| Method and path | Who | Success |
|---|---|---|
| `POST /tenants` (register company + first admin) | public | 201 |
| `POST /auth/login` · `/auth/refresh` · `/auth/logout` | public | 200 · 200 · 204 |
| `GET /auth/me` | any user | 200 |
| `GET /tenants/me` · `GET /tenants/:id` · `PATCH /tenants/:id` | any · any · admin | 200 |
| `GET, POST /users` · `GET, PATCH, DELETE /users/:id` | admin | 200 · 201 · 204 |
| `GET, POST /tickets` (`status`, `priority`, `assignee`, `page`, `limit`) | any (customers: own only) | 200 · 201 |
| `GET, PATCH /tickets/:id` | staff, or the owner | 200 |
| `PATCH /tickets/:id/status` (`open → in_progress → resolved → closed`) | admin, agent | 200 / 409 |
| `DELETE /tickets/:id` | admin | 204 |
| `GET, POST /tickets/:id/comments` · `GET, PATCH, DELETE /comments/:id` | ticket viewers (edit/delete: author or admin) | 200 · 201 · 204 |
| `GET /stats` | any (customers: own tickets) | 200 |
| `GET /audit` (`type`, `ticketId`, `page`, `limit`) | admin | 200 |

Login body: `{"tenantSlug":"acme","email":"admin@acme.test","password":"..."}`.

Every error uses one format:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed",
             "details": [{ "field": "body.title", "message": "..." }], "correlationId": "..." } }
```

## Socket.IO events

Connect with `io({ auth: { token: accessToken } })`.

| Direction | Event | Notes |
|---|---|---|
| client → server | `ticket:open`, `ticket:close`, `ticket:typing`, `presence:list`, `sync` | all use acknowledgements |
| server → client | `ticket:created`, `ticket:updated`, `comment:added` | tenant staff + owning customer only |
| server → client | `ticket:typing`, `presence:agents`, `auth:expired` | |

After every (re)connection the client emits `sync { openTickets }`; the acknowledgement carries a fresh snapshot.

## Tests and demonstrations

```bash
docker compose exec api npm run test:api        # functional checks
docker compose exec api npm run test:tenant     # tenant isolation (tenantTest.js)
docker compose exec api npm run demo            # acceptance steps 1-5

# step 6 - Redis stopped
docker compose stop redis
docker compose exec api node scripts/acceptance.js redis-down
docker compose start redis

# Kafka stopped: writes still succeed, events wait in the outbox
docker compose stop kafka
docker compose exec api node scripts/acceptance.js kafka-down
docker compose start kafka
docker compose exec api node scripts/acceptance.js kafka-back

# step 7 - dead-letter topic
FAIL_NOTIFY=true docker compose up -d --no-deps notification-service
docker compose exec api node scripts/acceptance.js fail-notify
docker compose exec api node scripts/readDlq.js
docker compose up -d --no-deps notification-service
```

On Windows PowerShell set the switch with `$env:FAIL_NOTIFY="true"` and remove it with `Remove-Item Env:FAIL_NOTIFY`.

Logs: `docker compose logs -f api notification-service audit-service`.

Postman: import [`postman/DeskFlow.postman_collection.json`](postman/DeskFlow.postman_collection.json) and run the folders in order.

## Layout

```
src/routes → src/controllers → src/services → src/models     layered REST API
src/models/plugins/tenantPlugin.js                           central tenant enforcement
src/context/tenantContext.js                                 per-request tenant (AsyncLocalStorage)
src/sockets/        Socket.IO         src/events/            outbox relay (Kafka producer)
src/consumers/      notification-service and audit-service (separate processes)
scripts/            seed, tests, demonstrations
docs/               architecture.drawio (source) and exports
```

## Continuous verification

`.github/workflows/ci.yml` performs a clean clone, starts the stack with Docker Compose, seeds it and runs every
test and demonstration on each push. The outputs are published as the `evidence` build artifact.

## Known limitations

* Presence is kept in the API process memory; running several API instances would need the Socket.IO Redis adapter.
* The outbox row is written immediately after the business write, not in one transaction (that needs a MongoDB replica set).
* Notification delivery is at-least-once: a crash between "send" and "mark as sent" could repeat one e-mail.
