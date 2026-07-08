# Copperline

**Automated invoice follow-up for electrical contractors.** Copperline connects to
QuickBooks Online (read-only), mirrors your open invoices, and sends a polite,
persistent ladder of email reminders as they go overdue — 7, 14, 30 days by default,
every word editable. You wire the panels; it chases the money.

---

## Architecture in one paragraph

A single Next.js (App Router) codebase on Vercel with Supabase (Postgres + Auth)
underneath. Users interact through server components under RLS; all machine work —
QuickBooks sync, webhook handling, reminder sends — runs through a **Postgres-backed
job queue** drained by a cron route with the **service role**. QuickBooks webhooks are
treated as a doorbell (verify HMAC, enqueue, ack fast); a periodic CDC sweep is the
safety net underneath them. Idempotency is enforced by the database, not by
application discipline: `reminder_log UNIQUE(invoice_id, rule_id)` makes double-sends
structurally impossible, and invoice upserts key on `(org_id, qbo_id)` so duplicate or
out-of-order webhook deliveries are harmless.

```
Browser ──► Next.js server components ──► Supabase (RLS as the user)
                     │
   /api/qbo/*        │ OAuth connect / callback / disconnect
   /api/webhooks/qbo │ HMAC verify → enqueue → 200 (fast ack)
   /api/cron/reminders (daily)   → reminder pass → claims + enqueues sends
   /api/cron/worker    (5 min)   → claim_jobs() RPC → handlers (service role)
   /api/cron/cdc       (4 hours) → CDC sweep per connected org
```

### Where the hard-won lessons live

| Lesson (proven in `scripts/qbo-spike.mjs`) | Production home |
|---|---|
| Refresh tokens **rotate**; persist-or-die | `src/lib/qbo/client.ts` — optimistic `WHERE refresh_token_enc = old` guard; a lost race adopts the winner's tokens instead of clobbering them |
| `invalid_grant` = terminal; reconnect only | `NeedsReconnect` → connection flagged `needs_reconnect`, jobs stop retrying, Settings shows the reconnect button (`/api/qbo/connect` **is** the Intuit-mandated Reconnect URL) |
| Set the CDC cursor **before** the seed read | `src/lib/qbo/sync.ts` `seedInvoices()` |
| Webhooks carry IDs, not data; re-fetch | webhook route enqueues `fetch_invoice` / `cdc_sweep`, never processes inline |
| CDC overlap window vs clock skew | 5-minute overlap in `cdcSweep()`; upserts make the overlap free |
| minorversion=75 mandatory | `src/lib/env.ts` |

## Setup

### 1. Supabase
1. Create a project at supabase.com.
2. Run `supabase/migrations/0001_init.sql` in the SQL editor (or `supabase db push`).
3. Copy the URL, anon key, and service-role key into `.env`.
4. Auth → Providers → Email: enable. (Disable "Confirm email" for local dev if you want.)

### 2. Intuit (developer.intuit.com)
1. Create an app → Keys & Credentials → copy client ID/secret (start with Development keys + sandbox company).
2. Add redirect URI: `https://<your-domain>/api/qbo/callback` (and `http://localhost:3000/api/qbo/callback` for dev).
3. Webhooks: endpoint `https://<your-domain>/api/webhooks/qbo`, entities **Invoice** and **Payment**; copy the verifier token. (Local dev: `ngrok http 3000`.)

### 3. Resend
Verify a sending domain, create an API key, set `EMAIL_FROM`.

### 4. Env + run
```bash
cp .env.example .env        # fill everything in
openssl rand -hex 32        # → TOKEN_ENCRYPTION_KEY
openssl rand -hex 24        # → CRON_SECRET
npm install
npm run dev
```

### 5. Deploy (Vercel)
Import the repo, set every var from `.env.example`, deploy. `vercel.json` registers the
three crons; Vercel automatically sends `Authorization: Bearer $CRON_SECRET` to them.

## Manual testing drill (mirrors the spike)
1. Sign up → org + default 7/14/30 ladder are created by the DB trigger.
2. Settings → Connect QuickBooks → sandbox company → first sync job seeds invoices.
3. Hit `/api/cron/worker` with the bearer secret to drain jobs immediately in dev:
   `curl -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/cron/worker`
4. Backdate an invoice's due date in the sandbox, run `/api/cron/reminders`, then the
   worker — watch Activity record the send (or the *reason* it was skipped).
5. Receive a payment in the sandbox UI → webhook fires → invoice flips to paid.
6. Break glass: revoke the connection from Intuit's side, run any sync — the
   connection flips to `needs_reconnect` and Settings shows the recovery path.

## Repo map
```
supabase/migrations/0001_init.sql   schema + RLS + claim_jobs RPC + signup bootstrap
src/lib/qbo/                        oauth, refresh-safe client, seed/CDC sync, webhook HMAC
src/lib/jobs/                       queue (enqueue/claim/backoff) + handlers
src/lib/reminders/engine.ts         the morning pass + template rendering
src/lib/notify/                     notify() seam — email now, SMS later behind it
src/app/api/                        oauth, webhook, cron routes
src/app/(app)/                      dashboard, invoices, reminders, activity, settings
scripts/qbo-spike.mjs               the original throwaway proof, kept as documentation
```

## Deliberate v1 boundaries
- **Email only.** SMS means A2P 10DLC registration; it arrives in v2 behind `notify()`.
- **Read-only QBO.** No writes to anyone's books. Ever, in v1.
- **One org per user** in the UI; the schema already supports teams.
- **No payments.** When deposits/card-on-file arrive, it's Stripe Connect with the
  contractor as merchant of record — disputes route to them, not the platform.
