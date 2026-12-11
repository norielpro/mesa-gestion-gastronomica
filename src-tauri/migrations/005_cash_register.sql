-- Turnos de caja: apertura y arqueo físico por cuenta de efectivo.
CREATE TABLE IF NOT EXISTS cash_register_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_number TEXT NOT NULL UNIQUE,
  account_id INTEGER NOT NULL REFERENCES financial_accounts(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  opened_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  opening_cash_cents INTEGER NOT NULL DEFAULT 0 CHECK (opening_cash_cents >= 0),
  opened_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  closed_at TEXT,
  closing_cash_cents INTEGER CHECK (closing_cash_cents IS NULL OR closing_cash_cents >= 0),
  expected_cash_cents INTEGER,
  difference_cents INTEGER,
  closed_by INTEGER REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now')),
  CHECK ((status='OPEN' AND closed_at IS NULL AND closing_cash_cents IS NULL) OR
         (status='CLOSED' AND closed_at IS NOT NULL AND closing_cash_cents IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cash_register_one_open_per_account
ON cash_register_sessions(account_id) WHERE status='OPEN';
CREATE INDEX IF NOT EXISTS idx_cash_register_sessions_date
ON cash_register_sessions(opened_at,status);
