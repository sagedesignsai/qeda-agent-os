/** @qeda/db-core schema slice: correspondence */

// ─── Correspondence ───────────────────────────────────────────────────────────

/**
 * contacts – one organisation or person you correspond with.
 *
 * `project_id` is nullable like every other table's, so a contact is reusable
 * across projects and exists as a project lens rather than a container. A person
 * hangs off an organisation via `parent_id` (one hop only — a deeper tree is a
 * data-modelling problem this system does not have).
 *
 * Nothing here is ever written without the user having seen it: rows arrive from
 * the reviewed grid in the Harvest flow, so `source` records provenance and
 * `confidence` records how sure the extractor was, and neither is authoritative.
 */
export const CREATE_CONTACTS = `
CREATE TABLE IF NOT EXISTS contacts (
  id         TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  kind       TEXT NOT NULL DEFAULT 'organisation'
             CHECK(kind IN ('organisation','person')),
  name       TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT '',
  parent_id  TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  notes      TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_contacts_project ON contacts(project_id);
CREATE INDEX IF NOT EXISTS idx_contacts_parent  ON contacts(parent_id);
`;

/**
 * contact_channels – one way of reaching a contact, with its own state.
 *
 * The row exists because "verify all contact information" is a data problem, not
 * a checkbox: a phone number can be correct while the email bounces, and a body
 * that only accepts portal submissions has neither. `verified` is therefore per
 * channel, and it is only ever set by a user action or a real bounce — an
 * extracted value is `unverified` no matter how confident the extractor was.
 *
 * `value` is normalised on write for the kinds where two spellings are the same
 * address (email lowercased, phone reduced to digits), so the `(kind, value)`
 * index is a usable duplicate key.
 */
export const CREATE_CONTACT_CHANNELS = `
CREATE TABLE IF NOT EXISTS contact_channels (
  id          TEXT PRIMARY KEY,
  contact_id  TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL
              CHECK(kind IN ('email','phone','portal','postal','social','manual')),
  value       TEXT NOT NULL,
  label       TEXT NOT NULL DEFAULT '',
  verified    TEXT NOT NULL DEFAULT 'unverified'
              CHECK(verified IN ('unverified','verified','bounced')),
  verified_at INTEGER,
  source      TEXT NOT NULL DEFAULT 'manual'
              CHECK(source IN ('manual','harvest','import')),
  confidence  REAL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_contact_channels_contact ON contact_channels(contact_id);
CREATE INDEX IF NOT EXISTS idx_contact_channels_lookup  ON contact_channels(kind, value);
`;

/**
 * correspondence_messages – the content of one outbound (or logged) item, before it
 * fans out.
 *
 * A message is a *record*, not a send. It carries what was said and what went with
 * it; the per-recipient truth lives in `message_recipients`. Splitting them is the
 * modelling decision the whole system rests on: one letter to seven bodies is one
 * message and seven recipients, not seven messages.
 *
 * NOT named `messages`: that table is the persisted chat transcript (`session_id`,
 * `parts_json`), and `CREATE TABLE IF NOT EXISTS` would have made this file's DDL a
 * silent no-op on every real install — no error, just a correspondence table that
 * does not exist while the chat one answers the queries. The pair of traps is worth
 * naming for the next person: the table needs a distinct name, and so does the
 * `export const` holding its DDL, because two exports under one identifier leave the
 * later one winning inside this module — which handed `MIGRATION_STATEMENTS` the chat
 * table's SQL and never this one's.
 */
export const CREATE_CORRESPONDENCE_MESSAGES = `
CREATE TABLE IF NOT EXISTS correspondence_messages (
  id         TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  subject    TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_correspondence_messages_project ON correspondence_messages(project_id, updated_at);
`;

/**
 * message_attachments – what went with the message.
 *
 * Two kinds because both are real: a composed document (an in-app row, linked by
 * id) and a file on disk (the .odt and photo evidence a lawyer actually sends).
 * Storing the path rather than the bytes keeps the database out of the file-copy
 * business; `label` is what the recipient will see the attachment called.
 */
export const CREATE_MESSAGE_ATTACHMENTS = `
CREATE TABLE IF NOT EXISTS message_attachments (
  id          TEXT PRIMARY KEY,
  message_id  TEXT NOT NULL REFERENCES correspondence_messages(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK(kind IN ('document','file')),
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  path        TEXT,
  label       TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_message_attachments_message ON message_attachments(message_id);
`;

/**
 * message_recipients – the per-recipient state machine. This table IS the system.
 *
 * One row per body on one message, each with its own clock, because that is the
 * reality every existing product models badly: five organisations are contacted in
 * parallel and reply on their own schedules, and "the status" of the letter is not
 * a single value.
 *
 *   dispatch_state – how far the sending got. `sent` on a `manual` or `postal`
 *                    channel means the user told us they sent it, which is all this
 *                    system can ever know without owning delivery.
 *   reply_state    – what came back. `not_expected` is not a failure state: a
 *                    demand letter to a regulator is not awaiting a chat reply.
 *   deadline_class – statutory / contractual / tactical. A missed 14-day statutory
 *                    window and a missed "call them Tuesday" must not look alike.
 *   response_due_at – ALWAYS an absolute timestamp, never a duration. This is what
 *                    keeps the model restart-correct: a clock is a date, so it means
 *                    the same thing whether or not the app was running.
 *
 * `channel_kind` is copied from the channel at dispatch time rather than joined,
 * because how something was sent is a historical fact and the channel record is
 * allowed to change (or be deleted) afterwards.
 */
export const CREATE_MESSAGE_RECIPIENTS = `
CREATE TABLE IF NOT EXISTS message_recipients (
  id                 TEXT PRIMARY KEY,
  message_id         TEXT NOT NULL REFERENCES correspondence_messages(id) ON DELETE CASCADE,
  contact_id         TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  channel_id         TEXT REFERENCES contact_channels(id) ON DELETE SET NULL,
  channel_kind       TEXT NOT NULL DEFAULT 'manual'
                     CHECK(channel_kind IN ('email','phone','portal','postal','social','manual')),
  dispatch_state     TEXT NOT NULL DEFAULT 'queued'
                     CHECK(dispatch_state IN ('queued','sent','failed','withdrawn')),
  reply_state        TEXT NOT NULL DEFAULT 'awaiting'
                     CHECK(reply_state IN ('awaiting','replied','no_response','not_expected')),
  sent_at            INTEGER,
  replied_at         INTEGER,
  response_due_at    INTEGER,
  deadline_class     TEXT NOT NULL DEFAULT 'tactical'
                     CHECK(deadline_class IN ('statutory','contractual','tactical')),
  external_ref       TEXT NOT NULL DEFAULT '',
  notes              TEXT NOT NULL DEFAULT '',
  escalation_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  created_at         INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at         INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_recipients_message ON message_recipients(message_id);
CREATE INDEX IF NOT EXISTS idx_recipients_contact ON message_recipients(contact_id);
CREATE INDEX IF NOT EXISTS idx_recipients_due     ON message_recipients(response_due_at)
  WHERE response_due_at IS NOT NULL AND reply_state = 'awaiting';
`;

/**
 * correspondence_events – the append-only log of what actually happened.
 *
 * Every state change writes one of these, and nothing ever updates or deletes one.
 * That is deliberate for two reasons: it is the audit trail a legal dispute needs
 * ("we wrote to them on this date"), and it is the table a v2 hash-chain would run
 * over, so adding tamper-evidence later needs new columns rather than a backfill of
 * history that was never kept.
 */
export const CREATE_CORRESPONDENCE_EVENTS = `
CREATE TABLE IF NOT EXISTS correspondence_events (
  id           TEXT PRIMARY KEY,
  project_id   TEXT REFERENCES projects(id) ON DELETE SET NULL,
  recipient_id TEXT REFERENCES message_recipients(id) ON DELETE CASCADE,
  message_id   TEXT REFERENCES correspondence_messages(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,
  detail       TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_correspondence_events_recipient
  ON correspondence_events(recipient_id, created_at);
CREATE INDEX IF NOT EXISTS idx_correspondence_events_project
  ON correspondence_events(project_id, created_at);
`;

// ─── Sequences ────────────────────────────────────────────────────────────────

/**
 * sequences – an ordered plan: wait, chase, escalate.
 *
 * The founding case is a demand letter followed by a 14-day wait, then chasing
 * whichever bodies stayed quiet. Expressed as prose (which is how the original
 * research notebook held it) it is a plan nobody can act on or be reminded by;
 * expressed as ordered steps it is something a runner can refuse to invent.
 */
export const CREATE_SEQUENCES = `
CREATE TABLE IF NOT EXISTS sequences (
  id          TEXT PRIMARY KEY,
  project_id  TEXT REFERENCES projects(id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_sequences_project ON sequences(project_id);
`;

/**
 * sequence_steps – the plan, in order.
 *
 * `config_json` holds per-kind settings (a wait's days, an escalate's priority) so
 * adding a step kind is a data change rather than another migration.
 */
export const CREATE_SEQUENCE_STEPS = `
CREATE TABLE IF NOT EXISTS sequence_steps (
  id          TEXT PRIMARY KEY,
  sequence_id TEXT NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  kind        TEXT NOT NULL
              CHECK(kind IN ('wait','branch','escalate','task','stop')),
  title       TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_sequence_steps_sequence ON sequence_steps(sequence_id, position);
`;

/**
 * sequence_runs – one execution of a plan, against one dispatched message.
 *
 * `last_seen_at` is the load-bearing column. It records the last moment the app was
 * open and advancing this run, which is the only way to answer "did this step come
 * due while nobody was watching?" — the question that decides whether the runner may
 * fire a step on its own. There is deliberately no `next_fire_at`: what is stored is
 * each step's absolute `not_before`, so a restart cannot shift a deadline.
 */
export const CREATE_SEQUENCE_RUNS = `
CREATE TABLE IF NOT EXISTS sequence_runs (
  id              TEXT PRIMARY KEY,
  sequence_id     TEXT NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,
  project_id      TEXT REFERENCES projects(id) ON DELETE SET NULL,
  message_id      TEXT REFERENCES correspondence_messages(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'running'
                  CHECK(status IN ('running','completed','stalled','stopped')),
  current_step_id TEXT REFERENCES sequence_steps(id) ON DELETE SET NULL,
  last_seen_at    INTEGER,
  started_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  finished_at     INTEGER,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_sequence_runs_status  ON sequence_runs(status);
CREATE INDEX IF NOT EXISTS idx_sequence_runs_message ON sequence_runs(message_id);
`;

/**
 * sequence_step_runs – what happened to each step of a run.
 *
 * `late_sec` is recorded for every fired step, even an on-time one (as zero), so the
 * record can answer "was this done when it was supposed to be" rather than only "was
 * it done".
 */
export const CREATE_SEQUENCE_STEP_RUNS = `
CREATE TABLE IF NOT EXISTS sequence_step_runs (
  id         TEXT PRIMARY KEY,
  run_id     TEXT NOT NULL REFERENCES sequence_runs(id) ON DELETE CASCADE,
  step_id    TEXT NOT NULL REFERENCES sequence_steps(id) ON DELETE CASCADE,
  status     TEXT NOT NULL DEFAULT 'pending'
             CHECK(status IN ('pending','waiting','stalled','fired','skipped')),
  not_before INTEGER,
  fired_at   INTEGER,
  late_sec   INTEGER,
  detail     TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_sequence_step_runs_run ON sequence_step_runs(run_id);
`;
