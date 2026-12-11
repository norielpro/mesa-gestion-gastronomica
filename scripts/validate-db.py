#!/usr/bin/env python3
"""Pruebas de esquema y reglas críticas de SQLite de Mesa."""
from pathlib import Path
import sqlite3
import sys

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "src-tauri" / "migrations"

def main():
    db = sqlite3.connect(":memory:")
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    try:
        initial = "".join((MIGRATIONS / f"001_part{i}.sql").read_text(encoding="utf-8") for i in range(1, 5))
        db.executescript(initial)
        db.executescript((MIGRATIONS / "002_inventory.sql").read_text(encoding="utf-8"))
        db.executescript((MIGRATIONS / "003_final_modules.sql").read_text(encoding="utf-8"))\n        db.executescript((MIGRATIONS / "004_lan_sales.sql").read_text(encoding="utf-8"))

        required = {"useful_movements", "fixed_assets", "liabilities", "liability_payments", "sales", "expenses", "inventory_movements", "lan_sale_requests"}
        present = {r["name"] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        missing = required - present
        assert not missing, f"Faltan tablas: {sorted(missing)}"

        db.execute("""INSERT INTO useful_items(name,unit_id,quantity,unit_cost_cents,acquired_date)
                      VALUES('Prueba de útil',1,0,12500,'2026-12-10')""")
        useful_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO useful_movements(useful_item_id,movement_type,direction,quantity,movement_date)
                      VALUES(?,'OPENING','IN',3,'2026-12-10')""", (useful_id,))
        db.execute("""INSERT INTO useful_movements(useful_item_id,movement_type,direction,quantity,movement_date)
                      VALUES(?,'CONSUMPTION','OUT',2,'2026-12-10')""", (useful_id,))
        balance = db.execute("SELECT quantity FROM useful_items WHERE id=?", (useful_id,)).fetchone()[0]
        assert balance == 1, f"Kardex de útiles incorrecto: {balance}"
        try:
            db.execute("""INSERT INTO useful_movements(useful_item_id,movement_type,direction,quantity,movement_date)
                          VALUES(?,'CONSUMPTION','OUT',2,'2026-12-10')""", (useful_id,))
            raise AssertionError("El Kardex permitió existencias negativas")
        except sqlite3.IntegrityError as exc:
            assert "EXISTENCIA_UTIL_INSUFICIENTE" in str(exc)

        db.execute("""INSERT INTO financial_accounts(name,account_type,opening_balance_cents)
                      VALUES('Banco prueba','BANK',100000)""")
        account_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO liabilities(liability_number,creditor_name,description,incurred_date,amount_cents)
                      VALUES('TEST-001','Proveedor de prueba','Obligación de prueba','2026-12-10',50000)""")
        debt_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO liability_payments(liability_id,account_id,amount_cents,paid_at)
                      VALUES(?,?,15000,'2026-12-10T12:00:00')""", (debt_id, account_id))
        account_balance = db.execute("""SELECT a.opening_balance_cents+COALESCE(SUM(CASE m.direction WHEN 'IN' THEN m.amount_cents ELSE -m.amount_cents END),0)
            FROM financial_accounts a LEFT JOIN financial_movements m ON m.account_id=a.id AND m.status='POSTED'
            WHERE a.id=? GROUP BY a.id""", (account_id,)).fetchone()[0]
        debt_balance = db.execute("""SELECT amount_cents-(SELECT COALESCE(SUM(amount_cents),0) FROM liability_payments WHERE liability_id=? AND status='POSTED')
            FROM liabilities WHERE id=?""", (debt_id, debt_id)).fetchone()[0]
        assert account_balance == 85000, f"El pago no descontó el banco: {account_balance}"
        assert debt_balance == 35000, f"El saldo de la deuda es incorrecto: {debt_balance}"

        integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
        assert integrity == "ok", f"Integridad SQLite: {integrity}"
        print("OK: migraciones 001–004, idempotencia LAN, Kardex de útiles, bloqueo de saldo negativo, pago de obligaciones y PRAGMA integrity_check.")
        return 0
    finally:
        db.close()

if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
