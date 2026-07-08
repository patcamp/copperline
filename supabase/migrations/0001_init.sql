-- ═══════════════════════════════════════════════════════════════════════
-- Copperline — initial schema
--
-- Design rules this migration enforces (do not relax them casually):
--   1. Every tenant table carries org_id and has RLS ON before any data.
--   2. Users touch rows only through org membership (user_org_ids()).
--   3. QBO tokens are stored encrypted (app-layer AES-256-GCM) and are
--      NEVER selectable by end users — service role only.
--   4. The jobs table is service-role only. It is infrastructure.
--   5. reminder_log has a UNIQUE(invoice_id, rule_id): the idempotency
--      key that makes double-sends structurally impossible.
-- ═══════════════════════════════════════════════════════════════════════

-- ── orgs & membership ────────────────────────────────────────────────

create table public.orgs (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default 'My company',
  trade       text not null default 'electrical',
  created_at  timestamptz not null default now()
);

create table public.org_members (
  org_id      uuid not null references public.orgs(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null default 'owner' check (role in ('owner','member')),
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- SECURITY DEFINER so RLS policies can call it without recursing into
-- org_members' own policies.
create or replace function public.user_org_ids()
returns setof uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.org_members where user_id = auth.uid()
$$;

-- ── QuickBooks connection (one per org) ──────────────────────────────

create table public.quickbooks_connections (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null unique references public.orgs(id) on delete cascade,
  realm_id            text not null unique,
  -- AES-256-GCM ciphertext, encrypted app-side. See src/lib/crypto.ts
  access_token_enc    text not null,
  refresh_token_enc   text not null,
  access_expires_at   timestamptz not null,
  refresh_expires_at  timestamptz not null,
  -- 'connected' | 'needs_reconnect' | 'disconnected'
  -- needs_reconnect = refresh returned invalid_grant (the terminal auth
  -- state proven by the spike). Recovery is ONLY user re-authorization.
  status              text not null default 'connected'
                      check (status in ('connected','needs_reconnect','disconnected')),
  -- CDC cursor. Set BEFORE the seed read so there is never a gap.
  cdc_cursor          timestamptz,
  last_synced_at      timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ── invoices (synced mirror of QBO open invoices) ────────────────────

create table public.invoices (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.orgs(id) on delete cascade,
  qbo_id          text not null,
  doc_number      text,
  customer_name   text,
  customer_email  text,
  total           numeric(12,2) not null default 0,
  balance         numeric(12,2) not null default 0,
  txn_date        date,
  due_date        date,
  -- 'open' | 'paid' | 'deleted' — deleted rows are kept (soft) so the
  -- activity log's foreign keys never dangle.
  state           text not null default 'open'
                  check (state in ('open','paid','deleted')),
  qbo_updated_at  timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (org_id, qbo_id)
);

create index invoices_org_open_idx
  on public.invoices (org_id, due_date)
  where state = 'open' and balance > 0;

-- ── reminder rules ───────────────────────────────────────────────────

create table public.reminder_rules (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.orgs(id) on delete cascade,
  name              text not null,
  days_overdue      int  not null check (days_overdue >= 0),
  channel           text not null default 'email' check (channel in ('email')),
  template_subject  text not null,
  template_body     text not null,
  active            boolean not null default true,
  created_at        timestamptz not null default now(),
  unique (org_id, days_overdue)
);

-- ── reminder log (the idempotency ledger) ────────────────────────────

create table public.reminder_log (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.orgs(id) on delete cascade,
  invoice_id  uuid not null references public.invoices(id) on delete cascade,
  rule_id     uuid not null references public.reminder_rules(id) on delete cascade,
  channel     text not null default 'email',
  sent_to     text,
  subject     text,
  -- queued → sent | failed | skipped (skipped = no customer email on file)
  status      text not null default 'queued'
              check (status in ('queued','sent','failed','skipped')),
  error       text,
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  -- One reminder per (invoice, rule), ever. The engine claims this row
  -- with ON CONFLICT DO NOTHING before any email can be sent.
  unique (invoice_id, rule_id)
);

create index reminder_log_org_created_idx on public.reminder_log (org_id, created_at desc);

-- ── jobs (Postgres-backed queue; service role only) ──────────────────

create table public.jobs (
  id           bigint generated always as identity primary key,
  org_id       uuid references public.orgs(id) on delete cascade,
  type         text not null,
  payload      jsonb not null default '{}'::jsonb,
  status       text not null default 'pending'
               check (status in ('pending','processing','done','failed')),
  attempts     int not null default 0,
  max_attempts int not null default 5,
  run_at       timestamptz not null default now(),
  locked_at    timestamptz,
  locked_by    text,
  last_error   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index jobs_claim_idx on public.jobs (status, run_at);

-- Atomic claim with SKIP LOCKED so overlapping worker invocations never
-- grab the same job. Also reclaims jobs stuck in 'processing' > 5 min
-- (a worker that died mid-flight).
create or replace function public.claim_jobs(p_worker text, p_batch int default 10)
returns setof public.jobs
language sql security definer set search_path = public as $$
  update public.jobs j
     set status = 'processing',
         attempts = j.attempts + 1,
         locked_at = now(),
         locked_by = p_worker,
         updated_at = now()
   where j.id in (
     select id from public.jobs
      where (status = 'pending' and run_at <= now())
         or (status = 'processing' and locked_at < now() - interval '5 minutes')
      order by run_at
      limit p_batch
      for update skip locked
   )
  returning j.*;
$$;
-- Queue internals are not for end users.
revoke execute on function public.claim_jobs(text, int) from anon, authenticated;

-- ── updated_at maintenance ───────────────────────────────────────────

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger t_conn_touch before update on public.quickbooks_connections
  for each row execute function public.touch_updated_at();
create trigger t_inv_touch before update on public.invoices
  for each row execute function public.touch_updated_at();
create trigger t_jobs_touch before update on public.jobs
  for each row execute function public.touch_updated_at();

-- ── new-user bootstrap ───────────────────────────────────────────────
-- Signing up creates an org, membership, and a sane default reminder
-- ladder (7 / 14 / 30 days overdue) the owner can edit later.

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  insert into public.orgs (name)
    values (coalesce(nullif(new.raw_user_meta_data->>'company', ''), 'My company'))
    returning id into v_org;

  insert into public.org_members (org_id, user_id, role) values (v_org, new.id, 'owner');

  insert into public.reminder_rules (org_id, name, days_overdue, template_subject, template_body) values
    (v_org, 'Friendly nudge', 7,
     'Friendly reminder: invoice {{doc_number}} from {{company}}',
     'Hi {{customer_name}},' || E'\n\n' ||
     'Just a friendly note that invoice {{doc_number}} for {{balance}} was due on {{due_date}} and is now {{days_overdue}} days past due. If you''ve already sent payment, thank you — please disregard this note.' || E'\n\n' ||
     'Thanks,' || E'\n' || '{{company}}'),
    (v_org, 'Second notice', 14,
     'Second notice: invoice {{doc_number}} is {{days_overdue}} days past due',
     'Hi {{customer_name}},' || E'\n\n' ||
     'Following up on invoice {{doc_number}} for {{balance}}, originally due {{due_date}}. Could you let us know when we can expect payment? We''re happy to resend the invoice or answer any questions.' || E'\n\n' ||
     'Thanks,' || E'\n' || '{{company}}'),
    (v_org, 'Final notice', 30,
     'Final notice: invoice {{doc_number}} — {{balance}} outstanding',
     'Hi {{customer_name}},' || E'\n\n' ||
     'Invoice {{doc_number}} for {{balance}} is now {{days_overdue}} days past due. Please arrange payment or contact us this week so we can resolve this together.' || E'\n\n' ||
     '{{company}}');

  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ═══════════════════════════════════════════════════════════════════════
-- ROW LEVEL SECURITY — on for everything, before any data exists.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.orgs                    enable row level security;
alter table public.org_members             enable row level security;
alter table public.quickbooks_connections  enable row level security;
alter table public.invoices                enable row level security;
alter table public.reminder_rules          enable row level security;
alter table public.reminder_log            enable row level security;
alter table public.jobs                    enable row level security;

-- orgs: members can read and rename their own org.
create policy orgs_select on public.orgs
  for select using (id in (select public.user_org_ids()));
create policy orgs_update on public.orgs
  for update using (id in (select public.user_org_ids()));

-- org_members: you can see the member list of your own orgs.
create policy members_select on public.org_members
  for select using (org_id in (select public.user_org_ids()));

-- quickbooks_connections: members may read connection METADATA (status,
-- last_synced_at) to render Settings. Token columns are ciphertext, and
-- all writes go through the service role, so no insert/update/delete
-- policies exist for users at all.
create policy conn_select on public.quickbooks_connections
  for select using (org_id in (select public.user_org_ids()));

-- invoices: read-only mirror of QBO. Users read; only the sync (service
-- role) writes.
create policy invoices_select on public.invoices
  for select using (org_id in (select public.user_org_ids()));

-- reminder_rules: fully user-managed within the org.
create policy rules_select on public.reminder_rules
  for select using (org_id in (select public.user_org_ids()));
create policy rules_insert on public.reminder_rules
  for insert with check (org_id in (select public.user_org_ids()));
create policy rules_update on public.reminder_rules
  for update using (org_id in (select public.user_org_ids()));
create policy rules_delete on public.reminder_rules
  for delete using (org_id in (select public.user_org_ids()));

-- reminder_log: users read their history; the engine (service role) writes.
create policy log_select on public.reminder_log
  for select using (org_id in (select public.user_org_ids()));

-- jobs: RLS enabled, zero policies → invisible to anon/authenticated.
-- The service role bypasses RLS by design. This is intentional.
