#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testFile = "test/crm-tube.test.js";
const expectedTestCount = 5;
const testNamePattern = "verifyWebhookSignature|receiveConnectorWebhook";
const requiredTitles = [
  "verifyWebhookSignature returns ok=true when no secret is configured (fail-open)",
  "verifyWebhookSignature rejects a tampered dexatel body when a secret is set",
  "verifyWebhookSignature covers every documented provider",
  "receiveConnectorWebhook dedups duplicate deliveries by (event_id, payload_hash)",
  "receiveConnectorWebhook returns accepted=false for unknown connectors",
];
const forbiddenSentinels = [
  "the-quick-brown-fox",
  "different-secret",
  "sid=",
  "change-me-now",
  "ARMOSPHERA_ONE_DB=",
  "A1_PLATFORM_TOKEN",
  "OPENROUTER_API_KEY",
];

function testEnv(env, tempRoot) {
  return {
    CI: "1",
    NODE_ENV: "test",
    ARMOSPHERA_ONE_ALLOW_EGRESS: "0",
    ARMOSPHERA_ONE_EGRESS_ALLOWLIST: "",
    A1_STUDIO_DATA_DIR: path.join(tempRoot, "data"),
    ARMOSPHERA_ONE_DATA_DIR: path.join(tempRoot, "data"),
    A1_STUDIO_SQLITE: path.join(tempRoot, "armosphera-one.db"),
    ARMOSPHERA_ONE_DB: path.join(tempRoot, "armosphera-one.db"),
    ARMOSPHERA_ONE_LAWS_DB: path.join(tempRoot, "laws.sqlite"),
    A1_PLATFORM_TOKEN: "",
    OPENROUTER_API_KEY: "",
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    PATH: env.PATH || "",
    TMPDIR: env.TMPDIR || "",
    TMP: env.TMP || "",
    TEMP: env.TEMP || "",
    SystemRoot: env.SystemRoot || "",
    ComSpec: env.ComSpec || "",
    PATHEXT: env.PATHEXT || "",
  };
}

function validateTapReport(reportPath) {
  if (!existsSync(reportPath)) return "missing Node TAP report";
  const tap = readFileSync(reportPath, "utf8");
  if (!tap.includes(`1..${expectedTestCount}`)) {
    return `missing TAP plan 1..${expectedTestCount}`;
  }
  if (/^not ok\s+\d+/m.test(tap)) return "TAP report contains failing tests";
  if (/^ok\s+\d+\s+-\s+.+#\s*(SKIP|TODO)\b/im.test(tap)) {
    return "TAP report contains skipped or TODO tests";
  }
  if (new RegExp(`#\\s+(fail|cancelled|skipped|todo)\\s+[1-9]`).test(tap)) {
    return "TAP summary contains non-passing tests";
  }
  const okTitles = Array.from(tap.matchAll(/^ok\s+\d+\s+-\s+(.+)$/gm), (match) => match[1].trim());
  if (okTitles.length !== expectedTestCount) {
    return `expected ${expectedTestCount} passing tests, got ${okTitles.length}`;
  }
  const titleSet = new Set(okTitles);
  for (const title of requiredTitles) {
    if (!titleSet.has(title)) return `missing expected test title: ${title}`;
  }
  return "";
}

function findSentinelLeak(...parts) {
  const output = parts.filter(Boolean).join("\n");
  return forbiddenSentinels.find((sentinel) => output.includes(sentinel)) || "";
}

function hmacSha256(secret, body) {
  return crypto.createHmac("sha256", secret).update(body).digest("hex");
}

function sha1(body) {
  return crypto.createHash("sha1").update(body).digest("hex");
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function runSupplementalContractProbes() {
  const { verifyWebhookSignature, receiveConnectorWebhook } = await import(pathToFileURL(path.join(repoRoot, "server/crm-tube/sync.js")).href);
  const rawBody = "{\"hello\":\"world\"}";
  const secret = "configured-webhook-secret";
  const signatureCases = [
    { key: "dexatel", header: "x-dexatel-signature", good: hmacSha256(secret, rawBody), bad: hmacSha256("bad-secret", rawBody) },
    { key: "webflow", header: "x-webflow-signature", good: hmacSha256(secret, rawBody), bad: hmacSha256("bad-secret", rawBody) },
    { key: "instantly", header: "x-instantly-hmac-sha256", good: hmacSha256(secret, rawBody), bad: hmacSha256("bad-secret", rawBody) },
    { key: "closely", header: "x-closely-signature", good: hmacSha256(secret, rawBody), bad: hmacSha256("bad-secret", rawBody) },
    { key: "cloudtalk", header: "x-cloudtalk-signature", good: sha1(rawBody + secret), bad: sha1(rawBody + "bad-secret") },
    { key: "respond-io", header: "x-respond-signature", good: hmacSha256(secret, rawBody), bad: hmacSha256("bad-secret", rawBody) },
  ];
  for (const item of signatureCases) {
    const good = verifyWebhookSignature(item.key, rawBody, { [item.header]: item.good }, { webhookSecret: secret });
    expect(good.ok === true, `${item.key} should accept the configured-secret signature`);
    const missing = verifyWebhookSignature(item.key, rawBody, {}, { webhookSecret: secret });
    expect(missing.ok === false, `${item.key} should reject a missing configured-secret signature`);
    const bad = verifyWebhookSignature(item.key, rawBody, { [item.header]: item.bad }, { webhookSecret: secret });
    expect(bad.ok === false, `${item.key} should reject a mismatched configured-secret signature`);
  }
  const makeGood = verifyWebhookSignature("make", rawBody, { "x-make-secret": secret }, { webhookSecret: secret });
  expect(makeGood.ok === true, "make should accept matching x-make-secret");
  const makeAliasGood = verifyWebhookSignature("make", rawBody, { "x-tube-secret": secret }, { webhookSecret: secret });
  expect(makeAliasGood.ok === true, "make should accept matching x-tube-secret");
  const makeMissing = verifyWebhookSignature("make", rawBody, {}, { webhookSecret: secret });
  expect(makeMissing.ok === false, "make should reject a missing configured secret header");
  const makeBad = verifyWebhookSignature("make", rawBody, { "x-make-secret": "bad-secret" }, { webhookSecret: secret });
  expect(makeBad.ok === false, "make should reject a mismatched configured secret header");

  const db = createWebhookDbShim();
  db.rows.tube_integrations.push({
    id: "int-1",
    org_id: "org-1",
    connector_key: "dexatel",
  });
  const payload = { id: "evt-1", event: "dlr", status: "delivered" };
  const first = receiveConnectorWebhook(db, "org-1", "dexatel", {
    payload,
    rawBody: JSON.stringify(payload),
    headers: {},
    config: {},
  });
  expect(first.accepted === true && first.dedup === false, "first delivery should be accepted and non-deduped");
  expect(db.rows.tube_integration_events.length === 1, "first delivery should persist exactly one integration event");
  expect(db.rows.tube_audit_log.length === 1, "first delivery should persist exactly one audit event");
  const second = receiveConnectorWebhook(db, "org-1", "dexatel", {
    payload,
    rawBody: JSON.stringify(payload),
    headers: {},
    config: {},
  });
  expect(second.accepted === true && second.dedup === true, "duplicate delivery should be accepted and deduped");
  expect(db.rows.tube_integration_events.length === 1, "duplicate delivery must not persist another integration event");
  expect(db.rows.tube_audit_log.length === 1, "duplicate delivery must not persist another audit event");
  const beforeUnknownEvents = db.rows.tube_integration_events.length;
  const beforeUnknownAudit = db.rows.tube_audit_log.length;
  const unknown = receiveConnectorWebhook(db, "org-1", "nope", {
    payload: { id: "evt-unknown" },
    rawBody: "{\"id\":\"evt-unknown\"}",
    headers: {},
    config: {},
  });
  expect(unknown.accepted === false, "unknown connector should not be accepted");
  expect(db.rows.tube_integration_events.length === beforeUnknownEvents, "unknown connector must not persist integration events");
  expect(db.rows.tube_audit_log.length === beforeUnknownAudit, "unknown connector must not persist audit events");
}

function createWebhookDbShim() {
  const rows = {
    tube_integrations: [],
    tube_integration_events: [],
    tube_audit_log: [],
  };
  return {
    rows,
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      return {
        get(...args) {
          if (/FROM tube_integrations WHERE org_id = \? AND connector_key = \?/i.test(normalized)) {
            return rows.tube_integrations.find((row) => row.org_id === args[0] && row.connector_key === args[1]) || null;
          }
          if (/FROM tube_integration_events/i.test(normalized)) {
            return rows.tube_integration_events.find((row) =>
              row.org_id === args[0]
              && row.integration_id === args[1]
              && row.event_id === args[2]
              && row.payload_hash === args[3]
            ) || null;
          }
          return null;
        },
        run(...args) {
          if (/INSERT INTO tube_integration_events/i.test(normalized)) {
            rows.tube_integration_events.push({
              id: args[0],
              org_id: args[1],
              integration_id: args[2],
              event_id: args[3],
              event_type: args[4],
              payload_hash: args[5],
              payload: args[6],
              received_at: args[7],
            });
            return { changes: 1 };
          }
          if (/INSERT INTO tube_audit_log/i.test(normalized)) {
            rows.tube_audit_log.push({
              org_id: args[0],
              target_id: args[1],
              payload: args[2],
              occurred_at: args[3],
            });
            return { changes: 1 };
          }
          return { changes: 0 };
        },
      };
    },
  };
}

let tempRoot = "";
let result = { status: 1, stdout: "", stderr: "", error: null };
let reportError = "";
let leakDetected = false;

try {
  tempRoot = mkdtempSync(path.join(os.tmpdir(), "a1-suite-crm-tube-webhook-"));
  const reportPath = path.join(tempRoot, "crm-tube-webhook.tap");
  const args = [
    "--test",
    "--test-concurrency=4",
    "--test-timeout=60000",
    `--test-name-pattern=${testNamePattern}`,
    "--test-reporter=tap",
    `--test-reporter-destination=${reportPath}`,
    testFile,
  ];
  result = spawnSync(process.execPath, args, {
    cwd: repoRoot,
    encoding: "utf8",
    env: testEnv(process.env, tempRoot),
    shell: false,
  });
  reportError = validateTapReport(reportPath);
  const leak = findSentinelLeak(
    existsSync(reportPath) ? readFileSync(reportPath, "utf8") : "",
    result.stdout,
    result.stderr,
  );
  if (leak) {
    leakDetected = true;
    reportError = "secret sentinel leaked in eval output";
  }
  if (!reportError) {
    await runSupplementalContractProbes();
  }
} catch (error) {
  reportError = error && error.message ? error.message : String(error);
} finally {
  if (tempRoot) rmSync(tempRoot, { recursive: true, force: true });
}

const failed = result.error || result.status !== 0 || reportError;
console.log(`failing_checks=${failed ? 1 : 0}`);

if (reportError) {
  console.error(`report_validation_error=${reportError}`);
}
if (!leakDetected && result.stdout) process.stdout.write(result.stdout);
if (!leakDetected && result.stderr) process.stderr.write(result.stderr);

if (result.error) {
  console.error(result.error.message);
}
process.exitCode = failed ? 1 : 0;
