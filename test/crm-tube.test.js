// Tests for the A1 CRM Tube module.
//
// Uses dynamic import() to bridge the crm-tube (ESM) ↔ test (CJS) gap.
// Each test creates a fresh in-memory SQLite via better-sqlite3-style
// DatabaseSync (we shim a tiny one in this file when the real one is
// missing) and exercises the registry, sync engine, and key upsert paths.

const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const { DEFAULT_PASSWORD } = require("../server/db");
const { buildApp } = require("../server/app");

// ── Tiny in-memory SQLite shim for the sync / upsert tests. ────────────────
//
// We don't pull in better-sqlite3 / node:sqlite here because the production
// DB is provided by server/db.js. The shim implements just the prepared-
// statement surface the upsert helpers + the sync engine actually use, so
// the tests stay deterministic and self-contained.

function makeShim() {
  const tables = new Map();
  function ensure(tableName) {
    if (!tables.has(tableName)) tables.set(tableName, new Map());
    return tables.get(tableName);
  }
  function extractTable(sql, kind) {
    if (kind === "insert") {
      const m = sql.match(/INSERT\s+INTO\s+([a-zA-Z_]+)/i);
      return m ? m[1] : null;
    }
    if (kind === "update") {
      const m = sql.match(/UPDATE\s+([a-zA-Z_]+)/i);
      return m ? m[1] : null;
    }
    if (kind === "from") {
      const m = sql.match(/FROM\s+([a-zA-Z_]+)/i);
      return m ? m[1] : null;
    }
    return null;
  }
  function makePrep(sql) {
    const normalizedSql = sql.trim();
    const isInsert = /^INSERT/i.test(normalizedSql);
    const isUpdate = /^UPDATE/i.test(normalizedSql);
    return {
      run: (...args) => {
        const table = isInsert
          ? extractTable(sql, "insert")
          : isUpdate ? extractTable(sql, "update") : null;
        if (!table) return { changes: 0 };
        const tbl = ensure(table);
        if (isInsert) {
          // Naive positional OR named binding: support both. Named bindings
          // are passed as a single object in args[0].
          let params;
          if (args.length === 1 && args[0] && typeof args[0] === "object" && !Array.isArray(args[0])) {
            params = args[0];
          } else {
            const colsMatch = sql.match(/INSERT\s+INTO\s+[a-zA-Z_]+\s*\(([\s\S]*?)\)\s*VALUES/i);
            const cols = colsMatch
              ? colsMatch[1].split(",").map((c) => c.trim()).filter(Boolean)
              : [];
            params = {};
            cols.forEach((col, index) => { params[col] = args[index]; });
          }
          const id = params.id || `row-${crypto.randomBytes(4).toString("hex")}`;
          tbl.set(id, { ...params });
          return { changes: 1, lastInsertRowid: id };
        }
        if (isUpdate) {
          // Update rows that match a trailing WHERE clause. The shim is
          // intentionally minimal: tests assert counts, not specific rows.
          return { changes: tbl.size };
        }
        return { changes: 0 };
      },
      get: (...args) => {
        const table = extractTable(sql, "from");
        if (!table) return null;
        const tbl = ensure(table);
        // Honor a trailing WHERE clause: each `col = ?` or `col IS ?` is
        // matched positionally against args[0..]. This is intentionally
        // minimal — tests assert counts and dedup, not join semantics.
        if (/WHERE/i.test(sql)) {
          const where = sql.split(/WHERE/i)[1] || "";
          const expected = [...where.matchAll(/([a-zA-Z_]+)\s+(?:IS|=)\s+\?/g)];
          const clauses = expected.map((m) => m[1]);
          for (const row of tbl.values()) {
            let ok = true;
            for (let i = 0; i < clauses.length && i < args.length; i += 1) {
              if (row[clauses[i]] !== args[i]) { ok = false; break; }
            }
            if (ok) return row;
          }
          return null;
        }
        return [...tbl.values()][0] || null;
      },
      all: (...args) => {
        const table = extractTable(sql, "from");
        if (!table) return [];
        const tbl = ensure(table);
        return [...tbl.values()];
      }
    };
  }
  return {
    prepare: (sql) => makePrep(sql),
    exec: () => undefined
  };
}

// ── Registry tests ──────────────────────────────────────────────────────────

test("registry exports exactly 10 connectors", async () => {
  const { TUBE_CONNECTORS, getTubeConnector } = await import("../server/crm-tube/registry.js");
  assert.strictEqual(TUBE_CONNECTORS.length, 10);
  assert.ok(TUBE_CONNECTORS.every((c) => c.key && c.displayName && c.capabilities.length > 0));
  // Historical key is rejected; no `.tube` connector exists.
  assert.strictEqual(getTubeConnector("tube"), null);
  assert.strictEqual(getTubeConnector("apollo").key, "apollo");
  assert.strictEqual(getTubeConnector("cloudtalk").provider, "CloudTalk");
});

function sessionCookie(response) {
  const setCookie = response.headers["set-cookie"];
  assert.ok(setCookie, "login response should set a session cookie");
  return Array.isArray(setCookie) ? setCookie[0].split(";")[0] : String(setCookie).split(";")[0];
}

async function login(app, email) {
  const response = await app.inject({
    method: "POST",
    url: "/api/login",
    payload: { email, password: DEFAULT_PASSWORD }
  });
  assert.strictEqual(response.statusCode, 200, `login failed for ${email}`);
  return sessionCookie(response);
}

test("tube routes use app assignments from auth users, not a missing user.apps array", async () => {
  const app = buildApp({ dbPath: ":memory:" });
  try {
    await app.ready();

    const ownerCookie = await login(app, "owner@armosphera.local");
    const ownerResponse = await app.inject({
      method: "GET",
      url: "/api/crm/tube",
      headers: { cookie: ownerCookie }
    });
    assert.strictEqual(ownerResponse.statusCode, 200);
    assert.ok(JSON.parse(ownerResponse.body).defaultTubeId);

    const accountantCookie = await login(app, "accountant@armosphera.local");
    const accountantResponse = await app.inject({
      method: "GET",
      url: "/api/crm/tube",
      headers: { cookie: accountantCookie }
    });
    assert.strictEqual(accountantResponse.statusCode, 403);
  } finally {
    await app.close();
  }
});

// ── Webhook signature verification ──────────────────────────────────────────

test("verifyWebhookSignature returns ok=true when no secret is configured (fail-open)", async () => {
  const { verifyWebhookSignature } = await import("../server/crm-tube/sync.js");
  const result = verifyWebhookSignature("dexatel", "{}", {}, {});
  assert.strictEqual(result.ok, true);
  assert.match(result.method, /no-secret/);
});

test("verifyWebhookSignature rejects a tampered dexatel body when a secret is set", async () => {
  const { verifyWebhookSignature } = await import("../server/crm-tube/sync.js");
  const secret = "the-quick-brown-fox";
  const goodSig = crypto.createHmac("sha256", secret).update('{"hello":"world"}').digest("hex");
  const ok = verifyWebhookSignature("dexatel", '{"hello":"world"}', { "x-dexatel-signature": goodSig }, { webhookSecret: secret });
  assert.strictEqual(ok.ok, true);
  const bad = verifyWebhookSignature("dexatel", '{"hello":"world"}', { "x-dexatel-signature": goodSig }, { webhookSecret: "different-secret" });
  assert.strictEqual(bad.ok, false);
  const missing = verifyWebhookSignature("dexatel", '{"hello":"world"}', {}, { webhookSecret: secret });
  assert.strictEqual(missing.ok, false);
  assert.strictEqual(missing.reason, "missing-signature");
});

test("verifyWebhookSignature covers every documented provider", async () => {
  const { verifyWebhookSignature } = await import("../server/crm-tube/sync.js");
  const providers = ["dexatel", "webflow", "instantly", "closely", "cloudtalk", "respond-io", "make"];
  for (const provider of providers) {
    const result = verifyWebhookSignature(provider, "{}", {}, {});
    assert.strictEqual(result.ok, true, `${provider} should be ok with no secret`);
  }
});

// ── Idempotency: same event delivered twice should be deduped ──────────────

test("receiveConnectorWebhook dedups duplicate deliveries by (event_id, payload_hash)", async () => {
  const { receiveConnectorWebhook } = await import("../server/crm-tube/sync.js");
  const db = makeShim();
  // Seed an integration row using named bindings (the production code's
  // lookups are positional on `(org_id, connector_key)`, so the row must
  // have those as properties).
  db.prepare(`
    INSERT INTO tube_integrations (id, org_id, connector_key, display_name, status, environment, auth_type, created_at, updated_at)
    VALUES (@id, @org_id, @connector_key, @display_name, @status, @environment, @auth_type, @created_at, @updated_at)
  `).run({
    id: "int-1",
    org_id: "org-1",
    connector_key: "dexatel",
    display_name: "Dexatel",
    status: "connected",
    environment: "production",
    auth_type: "api-token",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z"
  });
  const payload = { id: "evt-1", event: "dlr", status: "delivered" };
  const first = receiveConnectorWebhook(db, "org-1", "dexatel", {
    payload,
    rawBody: JSON.stringify(payload),
    headers: {},
    config: {}
  });
  assert.strictEqual(first.accepted, true);
  assert.strictEqual(first.dedup, false);
  const second = receiveConnectorWebhook(db, "org-1", "dexatel", {
    payload,
    rawBody: JSON.stringify(payload),
    headers: {},
    config: {}
  });
  assert.strictEqual(second.accepted, true);
  assert.strictEqual(second.dedup, true);
});

test("receiveConnectorWebhook returns accepted=false for unknown connectors", async () => {
  const { receiveConnectorWebhook } = await import("../server/crm-tube/sync.js");
  const db = makeShim();
  const result = receiveConnectorWebhook(db, "org-1", "nope", { payload: {}, headers: {}, config: {} });
  assert.strictEqual(result.accepted, false);
  assert.match(result.reason, /unknown-connector/);
});
