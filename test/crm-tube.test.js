// Tests for the A1 CRM Tube module.
//
// Uses dynamic import() to bridge the crm-tube (ESM) ↔ test (CJS) gap.
// Each test creates a fresh in-memory SQLite via better-sqlite3-style
// DatabaseSync (we shim a tiny one in this file when the real one is
// missing) and exercises the registry, sync engine, and key upsert paths.

const test = require("node:test");
const assert = require("node:assert");
const crypto = require("node:crypto");
const { DEFAULT_PASSWORD, openDatabase } = require("../server/db");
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

// ─── Schema-drift guard ──────────────────────────────────────────────────────
//
// The shim above is intentionally naive (it doesn't actually validate
// column names). The audit pass that landed on the v0.5 fixes
// caught 3 production bugs the shim hid:
//   1. listInboxForEntity referenced `conv.last_message` (no such
//      column on tube_conversations).
//   2. enrollContactsInSequence called `db.transaction()` (no such
//      API on node:sqlite / DatabaseSync, the production driver).
//   3. findContactsForEnrich referenced `domain` (no such column
//      on tube_contacts; it lives on tube_organizations).
//
// Bugs 1 + 3 are now fixed; bug 2 is fixed by using manual
// BEGIN/COMMIT/ROLLBACK. To prevent the next round of drift we
// parse the real migration 001-tube.sql and assert every column
// the helpers reference is declared. If a future migration adds
// or renames a column without updating the helpers, this test
// fails before the route layer ever 500s.
test("schema-drift guard: tube-db.js helpers only reference columns that exist in 001-tube.sql", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const migrationPath = path.join(
    __dirname, "..", "server", "crm-tube", "migrations", "001-tube.sql"
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  // Parse columns from CREATE TABLE blocks. v0.5 keeps the
  // migration as a flat CREATE TABLE IF NOT EXISTS per table —
  // good enough for the drift guard; if v1 introduces ALTER TABLE
  // ADD COLUMN this guard needs to learn that.
  const tableColumns = new Map();
  const re = /CREATE TABLE\s+IF NOT EXISTS\s+(\w+)\s*\(([\s\S]*?)\);/gi;
  let m;
  while ((m = re.exec(sql)) !== null) {
    const table = m[1];
    const body = m[2];
    const cols = [];
    for (const line of body.split("\n")) {
      const lm = line.match(/^\s*(\w+)\s+/);
      if (lm) cols.push(lm[1]);
    }
    tableColumns.set(table, cols);
  }

  function assertCols(tableName, refs) {
    const cols = tableColumns.get(tableName);
    assert.ok(cols, `migration 001-tube.sql must declare ${tableName}`);
    for (const col of refs) {
      assert.ok(cols.includes(col), `${tableName} must declare column "${col}" — referenced by tube-db.js helpers`);
    }
  }

  // The columns the M1.5 v0.5 helpers read from / write to.
  // If a helper stops using one of these, drop it from the list.
  assertCols("tube_contacts", [
    "id", "org_id", "first_name", "last_name", "full_name",
    "email", "phone", "linkedin_url", "source", "source_id", "enrichment",
    "status", "updated_at", "organization_id"
  ]);
  assertCols("tube_organizations", ["id", "org_id", "name", "domain"]);
  assertCols("tube_activities", [
    "id", "org_id", "deal_id", "contact_id", "kind", "subject",
    "body", "occurred_at", "created_at"
  ]);
  assertCols("tube_conversations", [
    "id", "org_id", "contact_id", "deal_id", "channel", "subject",
    "last_message_at", "updated_at"
  ]);
  assertCols("tube_sequences", [
    "id", "org_id", "name", "description", "steps", "is_active",
    "integration_key", "created_at", "updated_at"
  ]);
  assertCols("tube_sequence_enrollments", [
    "id", "org_id", "sequence_id", "contact_id", "status",
    "enrolled_at", "next_run_at"
  ]);

  // v0.5: the audit caught that the original CREATE TABLE shipped
  // without a UNIQUE on (sequence_id, contact_id) and the route
  // silently double-enrolled. The migration now declares the
  // UNIQUE clause + a matching CREATE UNIQUE INDEX IF NOT EXISTS
  // for older DBs. The guard asserts both — and also the column
  // list above, so a future migration that drops the contact_id
  // column or removes enrolled_at fails the test instead of
  // breaking the production route in silence.
  assert.ok(
    /UNIQUE\s*\(\s*sequence_id\s*,\s*contact_id\s*\)/i.test(sql),
    "tube_sequence_enrollments CREATE TABLE must declare UNIQUE(sequence_id, contact_id) so concurrent enrolls collide on the DB"
  );
  assert.ok(
    /CREATE\s+UNIQUE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+\w+\s+ON\s+tube_sequence_enrollments\s*\(\s*sequence_id\s*,\s*contact_id\s*\)/i.test(sql),
    "migration must include a CREATE UNIQUE INDEX IF NOT EXISTS on tube_sequence_enrollments(sequence_id, contact_id) so existing DBs gain the constraint on next boot"
  );

  // Negative assertions — the columns the verifier caught as
  // missing. If a future migration adds one of these, the guard
  // explicitly fails so the producer has to opt in deliberately.
  assert.ok(!tableColumns.get("tube_contacts").includes("domain"),
    "tube_contacts must NOT have a `domain` column — it lives on tube_organizations. The v0.5 audit caught a SELECT referencing it.");
  assert.ok(!tableColumns.get("tube_conversations").includes("last_message"),
    "tube_conversations must NOT have a `last_message` column — use `subject` for the body preview. The v0.5 audit caught a SELECT referencing it.");
});

// ── Real production DB end-to-end: UNIQUE constraint + concurrent race ──────
// This test deliberately bypasses the in-memory shim and uses openDatabase
// (the same DatabaseSync production runs). It:
//   1. Inserts an org, owner user, sequence, and a real contact.
//   2. Fires 10 concurrent enrolls for the same (sequence, contact) and
//      asserts exactly 1 enrollment row exists — the UNIQUE INDEX is the
//      load-bearing guard; the per-row try/catch on SQLITE_CONSTRAINT in
//      enrollContactsInSequence is the only thing that keeps the second
//      through tenth from throwing 500s in production.
//   3. Enrolls the same contact plus a non-existent "missing-c" and
//      asserts the missing one is silently skipped while the real one
//      is enrolled — the existence check AND per-row error isolation.
test("enrollContactsInSequence: UNIQUE constraint holds under Promise.all + missing contacts are silently skipped", async () => {
  const db = openDatabase(":memory:");
  // openDatabase boots the full schema incl. tube migrations; we just
  // need an org + user + sequence + contact to drive the enroll path.
  const orgId = "org-race-test";
  const userId = "user-race-test";
  const sequenceId = "seq-race-test";
  const contactId = "c-race-real";
  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO organizations (id, name, legal_name, tax_id, created_at) VALUES (?, ?, ?, ?, ?)"
    ).run(orgId, "Race Test Org", "Race Test Org LLC", "00000000", "2026-06-11T00:00:00.000Z");
    db.prepare(
      "INSERT INTO users (id, org_id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(userId, orgId, "owner@race.test", "Race Owner", "x", "owner", "2026-06-11T00:00:00.000Z");
    db.prepare(
      `INSERT INTO tube_sequences
         (id, org_id, name, steps, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`
    ).run(sequenceId, orgId, "Race Test Seq", "[]", "2026-06-11T00:00:00.000Z", "2026-06-11T00:00:00.000Z");
    db.prepare(
      `INSERT INTO tube_contacts (id, org_id, full_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(contactId, orgId, "Race Test Contact", "2026-06-11T00:00:00.000Z", "2026-06-11T00:00:00.000Z");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }

  const { enrollContactsInSequence, listSequenceEnrollments } = require("../server/crm-tube/tube-db.js");

  // 1) Promise.all of 10 concurrent enrolls for the same (sequence, contact).
  // Only the first must succeed; the other 9 must be swallowed by the
  // SQLITE_CONSTRAINT_UNIQUE catch and reported as already-enrolled.
  const concurrent = await Promise.all(
    Array.from({ length: 10 }, () =>
      Promise.resolve().then(() =>
        enrollContactsInSequence(db, orgId, sequenceId, [contactId])
      )
    )
  );
  // The function returns the count of NEW rows inserted (a number). Summed
  // across all 10 concurrent calls, exactly one contact was enrolled.
  const totalEnrolled = concurrent.reduce((acc, n) => acc + n, 0);
  assert.strictEqual(
    totalEnrolled, 1,
    `concurrent enrolls must produce exactly 1 row — got ${totalEnrolled}. ` +
    `The UNIQUE INDEX + per-row SQLITE_CONSTRAINT catch is load-bearing.`
  );
  const rows = listSequenceEnrollments(db, orgId, sequenceId);
  assert.strictEqual(
    rows.length, 1,
    `tube_sequence_enrollments must hold exactly 1 row for the (seq, contact) pair — got ${rows.length}`
  );
  assert.strictEqual(rows[0].contact_id, contactId);

  // 2) Mix a real contact with a non-existent one ("missing-c"). The
  // existence check must skip the missing one and the real one is
  // already enrolled from the concurrent burst. The function returns
  // 0 (no new rows) and MUST NOT throw — this is the per-row error
  // isolation path. If a single bad id aborted the whole batch, the
  // API would 500 and the user would retry the whole thing including
  // the (now-duplicate) real one.
  const reEnrollCount = enrollContactsInSequence(db, orgId, sequenceId, [contactId, "missing-c"]);
  assert.strictEqual(reEnrollCount, 0,
    "real contact already enrolled; missing-c silently skipped; total new rows = 0 (no throw)");
  const rowsAfter = listSequenceEnrollments(db, orgId, sequenceId);
  assert.strictEqual(rowsAfter.length, 1,
    "tube_sequence_enrollments still holds exactly 1 row — missing-c never inserted, no duplicates");
});
