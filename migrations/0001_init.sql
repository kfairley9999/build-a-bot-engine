-- Build-A-Bot engine schema. Every row is scoped by tenant_id; every query filters by it.
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  config TEXT NOT NULL,
  pw_hash TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  state TEXT NOT NULL,
  ip_hash TEXT,
  page TEXT,
  user_agent TEXT,
  turns INTEGER NOT NULL DEFAULT 0,
  lead_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_conv_tenant ON conversations(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content TEXT NOT NULL,
  meta TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, id);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  answers TEXT NOT NULL DEFAULT '{}',
  temperature TEXT NOT NULL DEFAULT 'warm',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','booked','closed','spam')),
  qualified INTEGER NOT NULL DEFAULT 0,
  handoff INTEGER NOT NULL DEFAULT 0,
  owner_notified_at TEXT,
  followup_sent_at TEXT,
  notify_log TEXT,
  page TEXT,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_leads_tenant ON leads(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS emails (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  lead_id TEXT,
  kind TEXT NOT NULL,
  to_addr TEXT NOT NULL,
  reply_to TEXT,
  from_name TEXT,
  subject TEXT NOT NULL,
  text_body TEXT NOT NULL,
  html_body TEXT NOT NULL,
  status TEXT NOT NULL,
  provider TEXT,
  detail TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_emails_status ON emails(status, created_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_usage (
  tenant_id TEXT NOT NULL,
  day TEXT NOT NULL,
  turns INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, day)
);
