# Architecture

## Folder structure

`[ ]` marks folders planned for later. They do not exist yet.

```
hospos/
├── package.json                 npm workspaces, root scripts
├── packages/
│   ├── shared/                  Types and calculations: money, tax, splits, numbering,
│   │                            floor, permissions, PIN digests
│   └── domain/                  Commands and rules run by both browser and server:
│                                service, admin, access, sample and starter data
├── db/
│   ├── migrations/              0001-0007 schema and row-level security,
│   │                            0008 sessions and POS records
│   ├── migrate.mjs
│   ├── local-cluster.mjs        private PostgreSQL for development and tests
│   └── test/
├── apps/
│   ├── api/                     Fastify server
│   │   ├── src/                 accounts, sessions, passwords, email links, HTTP routes
│   │   ├── src/pos/             record storage, argument schemas, sync
│   │   ├── scripts/             `npm run dev` and the browser-test server
│   │   └── test/
│   └── web/                     React app (Vite, TypeScript, Tailwind)
│       ├── src/features/site/   home, sign-up, login, account
│       ├── src/features/floor/, terminal/, admin/
│       ├── src/store/           local state, offline storage, server sync
│       ├── test/                command-level tests
│       ├── e2e/                 browser tests of the demo
│       └── e2e-saas/            browser tests of business accounts
[ ] apps/web/src/features/channels/, analytics/, kds/    Phase 3
[ ] apps/api/src/realtime/, webhooks/, ai/               later
```

## How a business account works

1. A terminal applies each command to its own copy at once and queues it.
2. It sends the queue to `POST /api/pos/sync`.
3. The server locks the restaurant's workspace, then for each command: checks the
   argument shape, checks the signed-in staff member's role, runs the same domain
   command, and saves only the records that changed. Every command is logged.
4. The reply carries fresh data if the terminal is behind or something was
   refused. The terminal re-applies whatever is still queued on top of it.
5. Terminals poll every 4 seconds.

Ids are chosen by the terminal (the server replaces any already in use), a repeated
request applies once, and each terminal keeps its own invoice series.

## Decisions

| Topic | Decision |
| --- | --- |
| Isolation | Shared schema, `tenant_id` on every table, row-level security, composite foreign keys, tenant-prefixed unique indexes |
| Server | Node.js with Fastify, run with `tsx`, so the shared TypeScript runs unchanged. NestJS was planned; its decorators need a separate compile step that added nothing here |
| Money | Integer paise in TypeScript, `numeric` in PostgreSQL |
| Offline | Commands apply locally and are queued with their generated ids; the server re-checks and replays them |
| Numbering offline | Orders carry a device reference until the server assigns `order_number`; each terminal owns its invoice series |
| Sign-in | Opaque session token in an HttpOnly, SameSite=Strict cookie, stored as a digest, so sessions can be revoked (JWT was planned). Passwords use scrypt. Login is by business ID, email and password |
| Email links | Random single-use token after the `#` of the link, stored as a digest; confirmation lasts 48 hours, reset 1 hour; at most one per minute per account. Sent over SMTP, so no provider is built in. Confirming is not required to use an account |
| Staff on a terminal | PIN checked by the server, which sends no PIN digest to browsers |
| POS data | One JSON record per order, line, dish and so on in `pos_records`. The relational POS tables from 0003-0006 are not yet used; moving to them is the next data step |

## Changes from the written specification

| Specification | Implemented | Reason |
| --- | --- | --- |
| 18 numbered tables | 19 tables plus `document_counters` | Item 10 defines two tables; counters make numbering safe under concurrency |
| `pos_pin_hash VARCHAR(6)` | `text` | A password hash cannot fit in 6 characters |
| `email` unique | Unique per tenant | A global constraint reveals whether another tenant uses an address |
| `TIMESTAMP` | `timestamptz` | Unambiguous across timezones |
| (none) | `tenant_id`, `outlet_id` on child tables | Needed for isolation and composite foreign keys |
| (none) | `outlets.tax_scheme`, `service_charge_percent`, `upi_vpa` | Needed by the tax engine and UPI QR |
| (none) | `orders.invoice_number`, `offline_ref`, `business_date`, `vat_amount` | GST invoice numbers are limited to 16 characters, which `ORD-YYYYMMDD-0042` exceeds |
| (none) | Tax snapshot columns on `order_items` | Old bills must not change when the menu does |
| (none) | `version` on tables, orders, inventory | Optimistic locking |

## Compliance points to confirm with an accountant

- Service charge defaults to 0. Indian consumer-protection guidance says it must not be added automatically.
- Service charge and packaging are taxed at the rate of the goods they accompany.
- CGST and SGST are rounded per tax rate and kept equal; the payable total is rounded to the nearest rupee.
- Printed documents from sample data are marked as not valid invoices.
