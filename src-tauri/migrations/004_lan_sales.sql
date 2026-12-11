-- Idempotencia para ventas recibidas desde teléfonos por la red local.
CREATE TABLE IF NOT EXISTS lan_sale_requests (
  request_id TEXT PRIMARY KEY,
  seller_id INTEGER NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  sale_id INTEGER NOT NULL UNIQUE REFERENCES sales(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%f','now'))
);
CREATE INDEX IF NOT EXISTS idx_lan_sale_requests_seller ON lan_sale_requests(seller_id, created_at);
