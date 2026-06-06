// Shared upsert helpers used by every integration's `pull`.
//
// The pattern is: each integration yields normalized row objects
// (organization | contact | deal | activity | conversation), and the helper
// in this file turns each into a prepared-statement INSERT…ON CONFLICT that
// honours the (org_id, source, source_id) uniqueness constraint.

import crypto from "node:crypto";

function randomId(prefix) {
  return `${prefix}-${crypto.randomBytes(8).toString("hex")}`;
}

function nowIso() { return new Date().toISOString(); }

/** Upsert a pipeline_organizations row. */
export function upsertOrganization(db, orgId, row) {
  const id = row.id || randomId("pipeline-org");
  db.prepare(`
    INSERT INTO pipeline_organizations (
      id, org_id, name, domain, industry, size, country, phone, website,
      owner_user_id, source, source_id, enrichment, custom_fields,
      created_at, updated_at
    ) VALUES (
      @id, @org_id, @name, @domain, @industry, @size, @country, @phone, @website,
      @owner_user_id, @source, @source_id, @enrichment, @custom_fields,
      @created_at, @updated_at
    )
    ON CONFLICT(org_id, source, source_id) DO UPDATE SET
      name         = excluded.name,
      domain       = excluded.domain,
      industry     = excluded.industry,
      size         = excluded.size,
      country      = excluded.country,
      phone        = excluded.phone,
      website      = excluded.website,
      enrichment   = excluded.enrichment,
      custom_fields= excluded.custom_fields,
      updated_at   = excluded.updated_at
  `).run({
    id,
    org_id: orgId,
    name: row.name || "Unnamed",
    domain: row.domain || null,
    industry: row.industry || null,
    size: row.size || null,
    country: row.country || null,
    phone: row.phone || null,
    website: row.website || null,
    owner_user_id: row.owner_user_id || null,
    source: row.source,
    source_id: row.source_id,
    enrichment: row.enrichment ? JSON.stringify(row.enrichment) : null,
    custom_fields: row.custom_fields ? JSON.stringify(row.custom_fields) : null,
    created_at: row.created_at || nowIso(),
    updated_at: nowIso()
  });
  return id;
}

/** Upsert a pipeline_contacts row. */
export function upsertContact(db, orgId, row) {
  const id = row.id || randomId("pipeline-contact");
  db.prepare(`
    INSERT INTO pipeline_contacts (
      id, org_id, organization_id, first_name, last_name, full_name,
      email, phone, title, linkedin_url, owner_user_id, source, source_id,
      enrichment, lead_score, status, custom_fields, created_at, updated_at
    ) VALUES (
      @id, @org_id, @organization_id, @first_name, @last_name, @full_name,
      @email, @phone, @title, @linkedin_url, @owner_user_id, @source, @source_id,
      @enrichment, @lead_score, @status, @custom_fields, @created_at, @updated_at
    )
    ON CONFLICT(org_id, source, source_id) DO UPDATE SET
      organization_id = excluded.organization_id,
      first_name      = excluded.first_name,
      last_name       = excluded.last_name,
      full_name       = excluded.full_name,
      email           = excluded.email,
      phone           = excluded.phone,
      title           = excluded.title,
      linkedin_url    = excluded.linkedin_url,
      enrichment      = excluded.enrichment,
      lead_score      = excluded.lead_score,
      status          = excluded.status,
      custom_fields   = excluded.custom_fields,
      updated_at      = excluded.updated_at
  `).run({
    id,
    org_id: orgId,
    organization_id: row.organization_id || null,
    first_name: row.first_name || null,
    last_name: row.last_name || null,
    full_name: row.full_name || null,
    email: row.email || null,
    phone: row.phone || null,
    title: row.title || null,
    linkedin_url: row.linkedin_url || null,
    owner_user_id: row.owner_user_id || null,
    source: row.source,
    source_id: row.source_id,
    enrichment: row.enrichment ? JSON.stringify(row.enrichment) : null,
    lead_score: row.lead_score ?? null,
    status: row.status || "enriched",
    custom_fields: row.custom_fields ? JSON.stringify(row.custom_fields) : null,
    created_at: row.created_at || nowIso(),
    updated_at: nowIso()
  });
  return id;
}

/**
 * Upsert a pipeline_deals row in the default pipeline's first stage ("Lead").
 * Most lead-source integrations (Webflow, Pixxi) land here.
 */
export function upsertDealInDefaultPipeline(db, orgId, row, ensureDefaultPipelineFn) {
  const pipelineId = ensureDefaultPipelineFn(orgId);
  const leadStage = db.prepare(`
    SELECT id FROM pipeline_stages
    WHERE org_id = ? AND pipeline_id = ? AND name = 'Lead'
    ORDER BY position LIMIT 1
  `).get(orgId, pipelineId);
  if (!leadStage) {
    // Default pipeline not seeded yet — skip safely.
    return null;
  }
  const id = row.id || randomId("pipeline-deal");
  db.prepare(`
    INSERT INTO pipeline_deals (
      id, org_id, pipeline_id, stage_id, title, value, currency,
      contact_id, organization_id, owner_user_id, source, source_id,
      status, expected_close_at, custom_fields, created_at, updated_at
    ) VALUES (
      @id, @org_id, @pipeline_id, @stage_id, @title, @value, @currency,
      @contact_id, @organization_id, @owner_user_id, @source, @source_id,
      @status, @expected_close_at, @custom_fields, @created_at, @updated_at
    )
    ON CONFLICT(org_id, source, source_id) DO UPDATE SET
      title            = excluded.title,
      value            = excluded.value,
      contact_id       = excluded.contact_id,
      organization_id  = excluded.organization_id,
      owner_user_id    = excluded.owner_user_id,
      expected_close_at= excluded.expected_close_at,
      custom_fields    = excluded.custom_fields,
      updated_at       = excluded.updated_at
  `).run({
    id,
    org_id: orgId,
    pipeline_id: pipelineId,
    stage_id: leadStage.id,
    title: row.title || "New lead",
    value: Number(row.value) || 0,
    currency: row.currency || "AMD",
    contact_id: row.contact_id || null,
    organization_id: row.organization_id || null,
    owner_user_id: row.owner_user_id || null,
    source: row.source,
    source_id: row.source_id,
    status: row.status || "open",
    expected_close_at: row.expected_close_at || null,
    custom_fields: row.custom_fields ? JSON.stringify(row.custom_fields) : null,
    created_at: row.created_at || nowIso(),
    updated_at: nowIso()
  });
  return id;
}

/** Upsert a pipeline_activities row. Used by CloudTalk / Dexatel / Instantly / Closely. */
export function upsertActivity(db, orgId, row) {
  const id = row.id || randomId("pipeline-act");
  db.prepare(`
    INSERT INTO pipeline_activities (
      id, org_id, deal_id, contact_id, owner_user_id, kind, direction,
      subject, body, duration_seconds, recording_url, transcript, status,
      integration_key, external_id, occurred_at, created_at
    ) VALUES (
      @id, @org_id, @deal_id, @contact_id, @owner_user_id, @kind, @direction,
      @subject, @body, @duration_seconds, @recording_url, @transcript, @status,
      @integration_key, @external_id, @occurred_at, @created_at
    )
    ON CONFLICT(org_id, integration_key, external_id) DO UPDATE SET
      kind              = excluded.kind,
      direction         = excluded.direction,
      subject           = excluded.subject,
      body              = excluded.body,
      duration_seconds  = excluded.duration_seconds,
      recording_url     = excluded.recording_url,
      transcript        = excluded.transcript,
      status            = excluded.status,
      occurred_at       = excluded.occurred_at
  `).run({
    id,
    org_id: orgId,
    deal_id: row.deal_id || null,
    contact_id: row.contact_id || null,
    owner_user_id: row.owner_user_id || null,
    kind: row.kind,
    direction: row.direction || null,
    subject: row.subject || null,
    body: row.body || null,
    duration_seconds: row.duration_seconds || null,
    recording_url: row.recording_url || null,
    transcript: row.transcript || null,
    status: row.status || "completed",
    integration_key: row.integration_key,
    external_id: row.external_id,
    occurred_at: row.occurred_at || nowIso(),
    created_at: nowIso()
  });
  return id;
}

/** Upsert a pipeline_conversations + pipeline_messages pair (respond.io / Dexatel / Gmail). */
export function upsertConversation(db, orgId, row) {
  const id = row.id || randomId("pipeline-conv");
  db.prepare(`
    INSERT INTO pipeline_conversations (
      id, org_id, contact_id, deal_id, channel, integration_key,
      external_thread_id, subject, last_message_at, unread_count, status,
      created_at, updated_at
    ) VALUES (
      @id, @org_id, @contact_id, @deal_id, @channel, @integration_key,
      @external_thread_id, @subject, @last_message_at, @unread_count, @status,
      @created_at, @updated_at
    )
    ON CONFLICT(org_id, integration_key, external_thread_id) DO UPDATE SET
      contact_id      = excluded.contact_id,
      deal_id         = excluded.deal_id,
      subject         = excluded.subject,
      last_message_at = excluded.last_message_at,
      unread_count    = excluded.unread_count,
      status          = excluded.status,
      updated_at      = excluded.updated_at
  `).run({
    id,
    org_id: orgId,
    contact_id: row.contact_id || null,
    deal_id: row.deal_id || null,
    channel: row.channel,
    integration_key: row.integration_key,
    external_thread_id: row.external_thread_id,
    subject: row.subject || null,
    last_message_at: row.last_message_at || nowIso(),
    unread_count: row.unread_count || 0,
    status: row.status || "open",
    created_at: row.created_at || nowIso(),
    updated_at: nowIso()
  });
  return id;
}

export function upsertMessage(db, orgId, row) {
  const id = row.id || randomId("pipeline-msg");
  db.prepare(`
    INSERT INTO pipeline_messages (
      id, org_id, conversation_id, direction, body, attachments, external_id, sent_at, created_at
    ) VALUES (
      @id, @org_id, @conversation_id, @direction, @body, @attachments, @external_id, @sent_at, @created_at
    )
    ON CONFLICT(org_id, external_id) DO NOTHING
  `).run({
    id,
    org_id: orgId,
    conversation_id: row.conversation_id,
    direction: row.direction,
    body: row.body || null,
    attachments: row.attachments ? JSON.stringify(row.attachments) : null,
    external_id: row.external_id,
    sent_at: row.sent_at || nowIso(),
    created_at: nowIso()
  });
  return id;
}
