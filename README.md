# HosPOS

Restaurant billing as a web service: a public website with sign-up, and a
point of sale for each restaurant. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Status

| Part | State |
| --- | --- |
| Shared tax, split, numbering, seating and permission rules | Built and tested |
| PostgreSQL schema with row-level security | Built and tested |
| Floor plan, billing terminal, admin screens | Built and tested |
| Website, sign-up, login, account page | Built and tested |
| Server: accounts, sessions, shared data across terminals, role checks | Built and tested; not yet deployed anywhere |
| Subscription payments | Not built: accounts start a 14-day trial that is not enforced |
| Email verification, password reset | Built and tested; needs your mail provider's SMTP details to send real email |
| Channel hub, analytics, kitchen display, service worker | Not started |

**Not ready for paying customers yet.** See "Before going live".

## Requirements

- Node.js 22+
- PostgreSQL 15+ binaries (the dev server and tests start their own database)
- Microsoft Edge for browser tests, or set `E2E_CHANNEL=chrome`

## Run it

```sh
npm install
npm run dev
```

This starts a private database (kept in `.pgdata/`), the API on port 4000 and the
web app on <http://localhost:5173>. It does not touch any PostgreSQL server you
already have.

| Address | What it is |
| --- | --- |
| `/` | Website home page |
| `/signup` | Create a business account |
| `/login` | Log in with business ID, email and password |
| `/account` | Plan, terminals, email confirmation, password, sign out |
| `/forgot-password` | Ask for a password reset link |
| `/pos/tables` | Billing. Signed out, this is a demo kept in the browser |
| `/admin` | Menu, tables, staff, roles and other settings |

## Accounts, terminals and staff

- **Business account.** Sign-up creates a restaurant with its own data. Other
  restaurants cannot see it: the database enforces this on every query.
- **Terminals.** Each browser that logs in is a terminal (T1, T2…) with its own
  invoice series. Terminals share orders, usually within a few seconds.
- **Staff.** The owner logs in with email and password. Staff then switch with
  their PIN. The server checks every PIN and every action against the role.
- **Offline.** An open terminal keeps billing without internet and sends its
  changes when the connection returns. Reloading the page, switching user and
  locking need a connection. A change the server refuses is reported on screen.

## Email

Sign-up emails a link that confirms the address (48 hours), and "Forgot your
password?" emails a link that sets a new one (1 hour). Each link works once.
Resetting a password signs every browser out. An unconfirmed account can still
be used; the Account page reminds the owner and can send the link again.

Without a mail provider, `npm run dev` **does not send anything**: it prints each
email, with its link, in the terminal. To send real email, create a file named
`.env` in this folder and restart:

```sh
SMTP_URL=smtps://USER:PASSWORD@smtp.example.com:465
MAIL_FROM="HosPOS <no-reply@your-domain.example>"
```

Any provider with SMTP works. Write `%40` for an `@` inside the user name or
password. The provider usually requires you to verify your sending domain.

## Commands

```sh
npm run dev          # database, API and web app
npm run typecheck
npm test             # shared, database, server and web tests
npm run test:e2e     # browser tests: demo, then business accounts
npm run verify       # all of the above plus a production build
```

Set `PG_BIN` if the PostgreSQL binaries are not found.

## Deploying

The API serves the built web app, so one process and one PostgreSQL database are
enough. Put it behind HTTPS.

```sh
npm install
npm run build
# once, and after each upgrade, as the database owner:
DATABASE_URL=postgres://owner:...@db/hospos npm run db:migrate
# once: the login the server uses (never a superuser)
#   CREATE ROLE hospos_api LOGIN PASSWORD '...' IN ROLE hospos_app;
API_DATABASE_URL=postgres://hospos_api:...@db/hospos \
APP_URL=https://pos.example.com SMTP_URL=smtps://... MAIL_FROM=no-reply@example.com \
NODE_ENV=production WEB_DIR=../web/dist HOST=0.0.0.0 PORT=4000 TRUST_PROXY=true \
npm start
```

`NODE_ENV=production` sends the session cookie over HTTPS only, and the server
refuses to start without `APP_URL`, `SMTP_URL` and `MAIL_FROM`.

## Before going live

- Host it, with HTTPS, database backups that you have restored once, and error
  monitoring.
- Add subscription payments.
- Set up a mail provider and check that its messages reach inboxes.
- Have an accountant confirm the invoice format, numbering and tax treatment.
- Add a privacy policy and terms: the service stores customer names and phones.
- Payments are recorded by hand; nothing is verified with a bank or gateway.
- Data per restaurant grows without limit, and after each change the other
  terminals download all of it again. Plan for archiving before busy sites.
- Rate limits and PIN lockouts are kept in memory, so run a single server process.

## Using the terminal

| Key | Action |
| --- | --- |
| `/` | Search by name, code or barcode |
| `F2` | Send kitchen tickets |
| `F4` | Print bill |
| `F8` | Settle and pay |

Demo coupons: `WELCOME10`, `FLAT100`. Demo customer phone: `9876543210`.
Demo PINs: owner `1234`, cashier `1111`, waiter `2222`. "Reset demo" restores the
demo (on narrow screens: Admin → Backup).

## Admin

| Section | What you can do |
| --- | --- |
| Restaurant | Name, address, GSTIN, FSSAI, UPI ID, tax type, service charge, invoice series (demo), sign-in setting |
| Menu | Categories and their kitchen station, items, prices, tax, portions and add-ons, sold out |
| Tables and zones | Add, edit and remove tables and zones; zone price multipliers. Arrange tables with **Edit layout** on the floor plan |
| Stock and recipes | Stock items, counted quantities, ingredients per dish |
| Staff | Add and edit staff, set PINs, deactivate |
| Roles and permissions | Choose what each of the six roles may do |
| Coupons, Customers | Add, edit and remove |
| Backup | Download all data. The demo can also restore and reset |

Removed dishes and tables stay on old bills. Changing prices or the tax type does
not change bills already issued; changing restaurant details does appear on
reprints.

In the demo, PINs and roles are checked in the browser only.
