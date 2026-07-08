#!/usr/bin/env node
/**
 * qbo-spike.mjs — throwaway QuickBooks Online read-path proof
 * Zero dependencies. Node 18+ (built-in fetch).
 *
 * Proves: OAuth connect → seed open invoices → CDC deltas → webhook on
 * payment status change → forced token expiry → refresh recovery →
 * simulated refresh failure (the reconnect scenario).
 *
 * ─── SETUP (one time) ─────────────────────────────────────────────────
 * 1. developer.intuit.com → create app → Keys & Credentials (Development)
 *    - Add redirect URI:  http://localhost:8000/callback
 *    - Copy client ID + secret
 * 2. Webhooks section of the portal:
 *    - Run `ngrok http 8000`, set webhook endpoint to https://<ngrok>/webhook
 *    - Subscribe to entities: Invoice, Payment
 *    - Copy the Verifier Token
 * 3. Env (or a .env you `source`):
 *      export QBO_CLIENT_ID=...
 *      export QBO_CLIENT_SECRET=...
 *      export QBO_WEBHOOK_VERIFIER=...        # only needed for `listen`
 *
 * ─── THE FULL DRILL, IN ORDER ─────────────────────────────────────────
 *   node qbo-spike.mjs connect        # OAuth, saves tokens.json
 *   node qbo-spike.mjs seed           # full pull of open invoices, sets CDC cursor
 *   node qbo-spike.mjs report         # "which invoices are unpaid and how old"
 *   node qbo-spike.mjs listen         # webhook server (keep running, use ngrok)
 *     → in the sandbox company UI, receive a payment against an open invoice
 *     → watch the webhook fire and the invoice flip to paid in the local cache
 *   node qbo-spike.mjs cdc            # poll deltas since cursor (belt & suspenders vs webhooks)
 *   node qbo-spike.mjs break-access   # corrupt access token → next call 401s → auto-refresh proves itself
 *   node qbo-spike.mjs cdc            # watch it 401, refresh, retry, succeed
 *   node qbo-spike.mjs break-refresh  # corrupt refresh token → next refresh = invalid_grant
 *   node qbo-spike.mjs cdc            # watch the NEEDS_RECONNECT path fire
 *   node qbo-spike.mjs connect        # the "reconnect" — same flow, rebinds the realm
 *   node qbo-spike.mjs revoke         # optional: true user-disconnect simulation via revoke endpoint
 */

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import { URL, URLSearchParams } from "node:url";

// ─── config ──────────────────────────────────────────────────────────────
const CLIENT_ID = process.env.QBO_CLIENT_ID;
const CLIENT_SECRET = process.env.QBO_CLIENT_SECRET;
const WEBHOOK_VERIFIER = process.env.QBO_WEBHOOK_VERIFIER || "";
const REDIRECT_URI = "http://localhost:8000/callback";
const PORT = 8000;
const MINOR_VERSION = 75; // mandatory: v1–74 sunset Aug 2025
const API_BASE = "https://sandbox-quickbooks.api.intuit.com";
const AUTH_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const TOKENS_FILE = "./tokens.json";
const CACHE_FILE = "./invoices.json"; // local invoice cache + CDC cursor

const basicAuth = () =>
  "Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64");

// ─── tiny persistence ────────────────────────────────────────────────────
const readJson = (f, fallback) =>
  fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : fallback;
const writeJson = (f, obj) => fs.writeFileSync(f, JSON.stringify(obj, null, 2));

const loadTokens = () => readJson(TOKENS_FILE, null);
const saveTokens = (t) => writeJson(TOKENS_FILE, t);
const loadCache = () => readJson(CACHE_FILE, { cursor: null, invoices: {} });
const saveCache = (c) => writeJson(CACHE_FILE, c);

// ─── token lifecycle ─────────────────────────────────────────────────────
// LESSON THIS SCRIPT TEACHES: refresh tokens ROTATE. Every refresh returns a
// NEW refresh_token; if you don't persist it atomically, the next refresh
// fails with invalid_grant and the user is disconnected. In the real product
// this write must be transactional with your connection record.
async function refreshTokens() {
  const t = loadTokens();
  if (!t?.refresh_token) throw needsReconnect("no refresh token on file");
  console.log("  ↻ access token invalid/expired — attempting refresh…");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: basicAuth(),
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: t.refresh_token,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // invalid_grant = refresh token dead (revoked, corrupted, expired).
    // This is THE reconnect trigger. Nothing you can do server-side.
    throw needsReconnect(`refresh failed: ${res.status} ${JSON.stringify(body)}`);
  }
  saveTokens({
    ...t,
    access_token: body.access_token,
    refresh_token: body.refresh_token, // ← rotated! persist or die
    expires_at: Date.now() + body.expires_in * 1000,
  });
  console.log("  ✓ refresh succeeded (new refresh token persisted)");
}

function needsReconnect(reason) {
  const e = new Error(reason);
  e.code = "NEEDS_RECONNECT";
  return e;
}

// Every API call goes through this. 401 → refresh → retry once.
// Refresh failure bubbles up as NEEDS_RECONNECT.
async function qbo(path, opts = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const t = loadTokens();
    if (!t) throw needsReconnect("never connected — run `connect`");
    const sep = path.includes("?") ? "&" : "?";
    const res = await fetch(
      `${API_BASE}/v3/company/${t.realmId}${path}${sep}minorversion=${MINOR_VERSION}`,
      {
        ...opts,
        headers: {
          Authorization: `Bearer ${t.access_token}`,
          Accept: "application/json",
          ...(opts.headers || {}),
        },
      }
    );
    if (res.status === 401 && attempt === 0) {
      await refreshTokens(); // throws NEEDS_RECONNECT if refresh is dead
      continue; // retry with fresh token
    }
    if (!res.ok) throw new Error(`QBO ${res.status}: ${await res.text()}`);
    return res.json();
  }
}

// ─── invoice cache + aging report ────────────────────────────────────────
function upsertInvoices(cache, invoices) {
  for (const inv of invoices) {
    if (inv.status === "Deleted") {
      delete cache.invoices[inv.Id];
      console.log(`  − invoice ${inv.Id} deleted`);
      continue;
    }
    const prev = cache.invoices[inv.Id];
    const now = {
      Id: inv.Id,
      DocNumber: inv.DocNumber,
      Customer: inv.CustomerRef?.name,
      TotalAmt: inv.TotalAmt,
      Balance: inv.Balance,
      TxnDate: inv.TxnDate,
      DueDate: inv.DueDate,
    };
    if (prev && prev.Balance > 0 && now.Balance === 0) {
      console.log(`  💰 invoice ${now.DocNumber} (${now.Customer}) just got PAID`);
    } else if (prev && prev.Balance !== now.Balance) {
      console.log(`  ~ invoice ${now.DocNumber} balance ${prev.Balance} → ${now.Balance}`);
    }
    cache.invoices[inv.Id] = now;
  }
}

function printReport(cache) {
  const today = new Date();
  const open = Object.values(cache.invoices).filter((i) => i.Balance > 0);
  open.sort((a, b) => new Date(a.DueDate || a.TxnDate) - new Date(b.DueDate || b.TxnDate));
  console.log(`\n═══ UNPAID INVOICES (${open.length}) ═══`);
  if (!open.length) return console.log("  none — all paid 🎉");
  let total = 0;
  for (const i of open) {
    total += i.Balance;
    const age = Math.floor((today - new Date(i.TxnDate)) / 86400000);
    const overdue = i.DueDate
      ? Math.floor((today - new Date(i.DueDate)) / 86400000)
      : null;
    const bucket =
      overdue === null || overdue <= 0 ? "current"
      : overdue <= 30 ? "1–30 overdue"
      : overdue <= 60 ? "31–60 overdue"
      : overdue <= 90 ? "61–90 overdue"
      : "90+ overdue";
    console.log(
      `  #${(i.DocNumber || i.Id).padEnd(6)} ${String(i.Customer || "?").padEnd(28)} ` +
      `$${String(i.Balance.toFixed(2)).padStart(10)}  ${age}d old  [${bucket}]`
    );
  }
  console.log(`  ${"TOTAL OUTSTANDING".padEnd(35)} $${total.toFixed(2)}\n`);
}

// ─── commands ────────────────────────────────────────────────────────────
const commands = {
  // 1. OAuth connect. This exact same flow IS the reconnect flow — your
  //    mandated Reconnect URL just needs to land the user on a page that
  //    kicks off this authorize redirect for their existing account.
  async connect() {
    const state = crypto.randomBytes(16).toString("hex");
    const authUrl =
      `${AUTH_URL}?` +
      new URLSearchParams({
        client_id: CLIENT_ID,
        response_type: "code",
        scope: "com.intuit.quickbooks.accounting",
        redirect_uri: REDIRECT_URI,
        state,
      });
    console.log("\nOpen this in your browser and authorize the sandbox company:\n");
    console.log(authUrl + "\n");

    await new Promise((resolve, reject) => {
      const server = http.createServer(async (req, res) => {
        const u = new URL(req.url, `http://localhost:${PORT}`);
        if (u.pathname !== "/callback") { res.writeHead(404).end(); return; }
        try {
          if (u.searchParams.get("state") !== state) throw new Error("state mismatch (CSRF?)");
          const code = u.searchParams.get("code");
          const realmId = u.searchParams.get("realmId");
          const tr = await fetch(TOKEN_URL, {
            method: "POST",
            headers: {
              Authorization: basicAuth(),
              "Content-Type": "application/x-www-form-urlencoded",
              Accept: "application/json",
            },
            body: new URLSearchParams({
              grant_type: "authorization_code",
              code,
              redirect_uri: REDIRECT_URI,
            }),
          });
          const body = await tr.json();
          if (!tr.ok) throw new Error(JSON.stringify(body));
          saveTokens({
            realmId,
            access_token: body.access_token,
            refresh_token: body.refresh_token,
            expires_at: Date.now() + body.expires_in * 1000,
            refresh_expires_at: Date.now() + body.x_refresh_token_expires_in * 1000,
          });
          res.writeHead(200, { "Content-Type": "text/html" })
             .end("<h2>Connected ✓ — you can close this tab.</h2>");
          console.log(`✓ connected to realm ${realmId}`);
          console.log(`  access token expires in ${Math.round(body.expires_in / 60)} min`);
          console.log(`  refresh token expires in ${Math.round(body.x_refresh_token_expires_in / 86400)} days (rotates on every refresh)`);
          server.close();
          resolve();
        } catch (e) {
          res.writeHead(500).end("OAuth failed: " + e.message);
          server.close();
          reject(e);
        }
      });
      server.listen(PORT, () => console.log(`(listening on :${PORT} for the callback…)`));
    });
  },

  // 2. Initial full pull — CDC only gives you 30 days of history, so you
  //    seed with a query, then set the cursor and never full-read again.
  async seed() {
    const cache = loadCache();
    const cursor = new Date().toISOString(); // set BEFORE the read to avoid a gap
    let start = 1, page;
    do {
      page = await qbo(
        `/query?query=` +
        encodeURIComponent(`SELECT * FROM Invoice WHERE Balance > '0' STARTPOSITION ${start} MAXRESULTS 100`)
      );
      const rows = page.QueryResponse?.Invoice || [];
      upsertInvoices(cache, rows);
      start += 100;
      if (rows.length < 100) break;
    } while (true);
    cache.cursor = cursor;
    saveCache(cache);
    console.log(`✓ seeded ${Object.keys(cache.invoices).length} open invoices; CDC cursor = ${cursor}`);
    printReport(cache);
  },

  // 3. CDC — the delta poll. This is your safety net under webhooks
  //    (webhooks are best-effort; a periodic CDC sweep catches misses).
  async cdc() {
    const cache = loadCache();
    if (!cache.cursor) throw new Error("no cursor — run `seed` first");
    // overlap the window by 5 min so clock skew never drops a change
    const since = new Date(new Date(cache.cursor).getTime() - 5 * 60000).toISOString();
    const newCursor = new Date().toISOString();
    console.log(`CDC: changes since ${since}`);
    const data = await qbo(`/cdc?entities=Invoice,Payment&changedSince=${encodeURIComponent(since)}`);
    let changed = 0;
    for (const qr of data.CDCResponse?.[0]?.QueryResponse || []) {
      if (qr.Invoice) { upsertInvoices(cache, qr.Invoice); changed += qr.Invoice.length; }
      if (qr.Payment) {
        for (const p of qr.Payment.filter((x) => x.status !== "Deleted")) {
          console.log(`  💳 payment ${p.Id}: $${p.TotalAmt} from ${p.CustomerRef?.name || "?"}`);
        }
      }
    }
    cache.cursor = newCursor;
    saveCache(cache);
    console.log(changed ? `✓ ${changed} invoice change(s) applied` : "✓ no invoice changes");
    printReport(cache);
  },

  async report() {
    printReport(loadCache());
  },

  // 4. Webhook receiver. Verify HMAC, then treat the payload as a DOORBELL,
  //    not the data — QBO webhooks only carry entity IDs, so you re-fetch.
  async listen() {
    if (!WEBHOOK_VERIFIER) console.warn("⚠ QBO_WEBHOOK_VERIFIER not set — signature check will fail");
    http.createServer((req, res) => {
      if (req.method !== "POST" || req.url !== "/webhook") { res.writeHead(404).end(); return; }
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", async () => {
        const sig = req.headers["intuit-signature"] || "";
        const expected = crypto.createHmac("sha256", WEBHOOK_VERIFIER).update(raw).digest("base64");
        if (sig !== expected) {
          console.log("✗ webhook rejected: bad signature");
          res.writeHead(401).end();
          return;
        }
        res.writeHead(200).end(); // ack fast; Intuit retries on non-200
        const payload = JSON.parse(raw);
        for (const n of payload.eventNotifications || []) {
          for (const e of n.dataChangeEvent?.entities || []) {
            console.log(`\n🔔 webhook: ${e.name} ${e.id} ${e.operation} @ ${e.lastUpdated}`);
            try {
              if (e.name === "Invoice" && e.operation !== "Delete") {
                const d = await qbo(`/invoice/${e.id}`);
                const cache = loadCache();
                upsertInvoices(cache, [d.Invoice]);
                saveCache(cache);
                printReport(cache);
              } else if (e.name === "Payment") {
                // payment received → linked invoices changed; cheap targeted CDC
                await commands.cdc();
              }
            } catch (err) {
              if (err.code === "NEEDS_RECONNECT") console.error("‼ token dead mid-webhook:", err.message);
              else console.error("webhook handler error:", err.message);
            }
          }
        }
      });
    }).listen(PORT, () => {
      console.log(`Webhook server on :${PORT}`);
      console.log(`Run:  ngrok http ${PORT}`);
      console.log(`Portal webhook endpoint:  https://<your-ngrok>/webhook  (entities: Invoice, Payment)`);
      console.log(`\nThen in the sandbox company UI: + New → Receive payment → pick an open invoice.`);
    });
  },

  // ─── the break/recover drills ──────────────────────────────────────────

  // Drill A: force a 401. You can't make Intuit expire a token early, but
  // corrupting it locally produces the identical failure mode.
  async "break-access"() {
    const t = loadTokens();
    t.access_token = "BROKEN_" + t.access_token.slice(6);
    saveTokens(t);
    console.log("✓ access token corrupted. Now run `cdc` or `report`-backing call:");
    console.log("  expect: 401 → auto-refresh → retry → success. That's your happy recovery path.");
  },

  // Drill B: kill the refresh token. Next refresh → invalid_grant →
  // NEEDS_RECONNECT. This is the state your Reconnect URL exists for.
  async "break-refresh"() {
    const t = loadTokens();
    t.access_token = "BROKEN_" + t.access_token.slice(6); // force the 401 first
    t.refresh_token = "BROKEN_" + t.refresh_token.slice(6);
    saveTokens(t);
    console.log("✓ access AND refresh tokens corrupted. Now run `cdc`:");
    console.log("  expect: 401 → refresh attempt → invalid_grant → NEEDS_RECONNECT.");
    console.log("  In the product this is where you: flag connection as disconnected,");
    console.log("  stop syncing, email the user a link to your Reconnect URL page,");
    console.log("  which just re-runs the `connect` authorize flow. Same realm rebinds.");
  },

  // Drill C: the honest version of B — actually revoke via Intuit, which is
  // exactly what happens when a user disconnects your app from their side.
  async revoke() {
    const t = loadTokens();
    if (!t?.refresh_token) return console.log("nothing to revoke");
    const res = await fetch(REVOKE_URL, {
      method: "POST",
      headers: { Authorization: basicAuth(), "Content-Type": "application/json" },
      body: JSON.stringify({ token: t.refresh_token }),
    });
    console.log(res.ok ? "✓ tokens revoked at Intuit (simulates user disconnect)" : `✗ revoke failed: ${res.status}`);
    console.log("  run `cdc` to see the NEEDS_RECONNECT path, then `connect` to recover.");
  },
};

// ─── main ────────────────────────────────────────────────────────────────
const cmd = process.argv[2];
if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("Set QBO_CLIENT_ID and QBO_CLIENT_SECRET first.");
  process.exit(1);
}
if (!commands[cmd]) {
  console.log("Usage: node qbo-spike.mjs <connect|seed|cdc|report|listen|break-access|break-refresh|revoke>");
  process.exit(1);
}
commands[cmd]().catch((e) => {
  if (e.code === "NEEDS_RECONNECT") {
    console.error("\n‼ NEEDS_RECONNECT:", e.message);
    console.error("  This is the terminal auth state. Recovery = user re-authorizes.");
    console.error("  Run `node qbo-spike.mjs connect` to simulate the reconnect.\n");
  } else {
    console.error("✗", e.message);
  }
  process.exit(1);
});
