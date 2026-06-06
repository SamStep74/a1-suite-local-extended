// A1 CRM Pipeline — connector registry
//
// Mirrors the existing `INTEGRATION_CONNECTOR_DEFINITIONS` pattern from
// `server/app.js` but is **scoped** to the new Pipeline module so we can extend
// the card model with Pipeline-specific capabilities (pull / push / webhook
// handlers) without bloating the global connector table.
//
// Pipedrive is intentionally absent from this list — per the spec, Pipedrive
// is a *reference pattern* for the Pipeline module itself, not a connector.

import apollo from "./integrations/apollo.js";
import cloudtalk from "./integrations/cloudtalk.js";
import respondIo from "./integrations/respond-io.js";
import surfe from "./integrations/surfe.js";
import dexatel from "./integrations/dexatel.js";
import makeIntegration from "./integrations/make.js";
import webflow from "./integrations/webflow.js";
import closely from "./integrations/closely.js";
import instantly from "./integrations/instantly.js";
import pixxi from "./integrations/pixxi.js";

/**
 * The single source of truth for the 10 connector cards.
 * The UI in `web/src/crm-pipeline/IntegrationsGrid.jsx` iterates this list.
 *
 * @type {ReadonlyArray<ConnectorDefinition>}
 */
export const PIPELINE_CONNECTORS = Object.freeze([
  apollo,
  cloudtalk,
  respondIo,
  surfe,
  dexatel,
  makeIntegration,
  webflow,
  closely,
  instantly,
  pixxi
]);

/** Find a connector definition by its stable key. */
export function getPipelineConnector(key) {
  if (typeof key !== "string") return null;
  const normalized = key.trim().toLowerCase();
  return PIPELINE_CONNECTORS.find(c => c.key === normalized) || null;
}

/** Group connectors by category for the Integrations tab. */
export function getPipelineConnectorsByCategory() {
  const byCategory = new Map();
  for (const connector of PIPELINE_CONNECTORS) {
    const list = byCategory.get(connector.category) || [];
    list.push(connector);
    byCategory.set(connector.category, list);
  }
  return [...byCategory.entries()]
    .map(([category, connectors]) => ({ category, connectors }))
    .sort((a, b) => a.category.localeCompare(b.category));
}

/**
 * @typedef {Object} ConnectorDefinition
 * @property {string} key              - stable id (e.g. "apollo")
 * @property {string} displayName      - human label
 * @property {string} category         - "Lead intelligence" | "Messaging" | ...
 * @property {string} provider         - upstream vendor
 * @property {string} authType         - "api-key" | "oauth2" | "bot-token" | "service-token"
 * @property {string} description      - one-line shown on the card
 * @property {string[]} capabilities   - normalized action names
 * @property {string} dataBoundary     - sovereignty statement (mirrors base suite)
 * @property {string} rebuildPolicy    - "external-provider-boundary" (mirrors base suite)
 * @property {string} hostAllowlist    - egress host(s) needed for the connector
 * @property {string[]} docs           - relative paths to per-integration .md
 * @property {Function} [pull]         - optional, see per-integration file
 * @property {Function} [push]         - optional
 * @property {Function} [handleWebhook] - optional
 * @property {Function} [healthCheck]  - optional; defaults to a no-op ping
 */
