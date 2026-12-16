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
        db.executescript((MIGRATIONS / "003_final_modules.sql").read_text(encoding="utf-8"))
        db.executescript((MIGRATIONS / "004_lan_sales.sql").read_text(encoding="utf-8"))
        db.executescript((MIGRATIONS / "005_cash_register.sql").read_text(encoding="utf-8"))
        db.executescript((MIGRATIONS / "006_product_images.sql").read_text(encoding="utf-8"))
        db.executescript((MIGRATIONS / "007_commercial_settings.sql").read_text(encoding="utf-8"))
        db.executescript((MIGRATIONS / "008_remove_salon_financial_account.sql").read_text(encoding="utf-8"))
        db.executescript((MIGRATIONS / "009_unit_conversions.sql").read_text(encoding="utf-8"))
        db.executescript((MIGRATIONS / "010_business_modes_recipes_production.sql").read_text(encoding="utf-8"))

        # Conversión entre unidades: 1 libra = 0.45359237 kg; 1000 g = 1 kg.
        unit_factors = {r["code"]: r["factor_to_base"] for r in db.execute("SELECT code,factor_to_base FROM units_of_measure")}
        assert abs(unit_factors["LB"] - 0.45359237) < 1e-9
        assert abs(unit_factors["G"] - 0.001) < 1e-9
        gram_places = db.execute("SELECT decimal_places FROM units_of_measure WHERE code='G'").fetchone()[0]
        assert gram_places == 3, "Los gramos deben admitir precisión decimal"
        assert abs(100 * unit_factors["LB"] / unit_factors["G"] - 45359.237) < 0.001
        assert db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='recipes'").fetchone()
        assert db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='production_batches'").fetchone()
        assert abs(10 * unit_factors["LB"] - 4.5359237) < 1e-7
        rounded_lb_to_kg = round(unit_factors["LB"] * 1000) / 1000
        assert rounded_lb_to_kg == 0.454, "La conversión de libra a kg debe respetar la precisión de la unidad base"
        assert abs(1000 * unit_factors["G"] - 1) < 1e-9
        db.execute("""INSERT INTO units_of_measure(code,name,abbreviation,unit_type,decimal_places,factor_to_base)
                      VALUES('CUSTOM_SACO_TEST','Saco de 50 kg','saco','WEIGHT',3,50)""")
        custom_factor = db.execute("SELECT factor_to_base FROM units_of_measure WHERE code='CUSTOM_SACO_TEST'").fetchone()[0]
        assert abs(custom_factor / unit_factors["KG"] - 50) < 1e-9, "La equivalencia personalizada no conserva el factor indicado"

        # Flujo completo: 100 lb entran como 45,359237 kg; una receta rinde 10 raciones y consume 2,5 kg (250 g por ración).
        gram_id = db.execute("SELECT id FROM units_of_measure WHERE code='G'").fetchone()[0]
        lb_id = db.execute("SELECT id FROM units_of_measure WHERE code='LB'").fetchone()[0]
        kg_id = db.execute("SELECT id FROM units_of_measure WHERE code='KG'").fetchone()[0]
        portion_id = db.execute("SELECT id FROM units_of_measure WHERE code='UND'").fetchone()[0]
        db.execute("""INSERT INTO inventory_items(name,unit_id,item_type,opening_quantity,current_cost_cents,sale_price_cents)
                      VALUES('Arroz de prueba',?,'INGREDIENT',0,0,0)""", (kg_id,))
        rice_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        rice_kg = 100 * unit_factors['LB'] / unit_factors['KG']
        db.execute("""INSERT INTO inventory_movements(inventory_item_id,movement_type,direction,quantity,unit_cost_cents,movement_date)
                      VALUES(?,'PURCHASE','IN',?,44,'2026-12-16')""", (rice_id, rice_kg))
        db.execute("""INSERT INTO inventory_items(name,unit_id,item_type,opening_quantity,current_cost_cents,sale_price_cents)
                      VALUES('Congrí de prueba',?,'RESALE',0,0,500)""", (portion_id,))
        dish_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO recipes(name,output_item_id,yield_quantity,yield_unit_id)
                      VALUES('Congrí receta de prueba',?,10,?)""", (dish_id, portion_id))
        recipe_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO recipe_ingredients(recipe_id,inventory_item_id,quantity_per_batch,unit_id)
                      VALUES(?,?,2500,?)""", (recipe_id, rice_id, gram_id))
        db.execute("""INSERT INTO production_batches(recipe_id,multiplier,output_quantity,production_date)
                      VALUES(?,1,10,'2026-12-16')""", (recipe_id,))
        rice_stock = db.execute("""SELECT opening_quantity+COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN quantity ELSE -quantity END)
                      FROM inventory_movements WHERE inventory_item_id=?),0) FROM inventory_items WHERE id=?""", (rice_id, rice_id)).fetchone()[0]
        dish_stock = db.execute("""SELECT COALESCE(SUM(CASE direction WHEN 'IN' THEN quantity ELSE -quantity END),0)
                      FROM inventory_movements WHERE inventory_item_id=?""", (dish_id,)).fetchone()[0]
        batch_cost = db.execute("SELECT total_cost_cents FROM production_batches WHERE recipe_id=?", (recipe_id,)).fetchone()[0]
        assert abs(rice_stock - (45.359237 - 2.5)) < 0.001, f"Consumo en gramos incorrecto: {rice_stock}"
        assert dish_stock == 10, f"El producto elaborado no se agregó al inventario: {dish_stock}"
        assert batch_cost == 110, f"Costo de producción incorrecto: {batch_cost}"
        # El costo unitario del plato terminado debe pasar al inventario y a la venta.
        dish_cost = db.execute("SELECT current_cost_cents FROM inventory_items WHERE id=?", (dish_id,)).fetchone()[0]
        assert dish_cost == 11, f"Costo unitario del plato incorrecto: {dish_cost}"
        recipe_cost = db.execute("""SELECT ROUND(SUM(ri.quantity_per_batch*ru.factor_to_base/iu.factor_to_base*ing.current_cost_cents))
            FROM recipe_ingredients ri JOIN inventory_items ing ON ing.id=ri.inventory_item_id
            JOIN units_of_measure iu ON iu.id=ing.unit_id JOIN units_of_measure ru ON ru.id=ri.unit_id
            WHERE ri.recipe_id=?""", (recipe_id,)).fetchone()[0]
        assert recipe_cost == 110, f"El costo actual de la receta no coincide con el lote: {recipe_cost}"
        try:
            db.execute("""INSERT INTO production_batches(recipe_id,multiplier,output_quantity,production_date)
                          VALUES(?,20,200,'2026-12-16')""", (recipe_id,))
            raise AssertionError("La producción permitió consumir más arroz del disponible")
        except sqlite3.IntegrityError as exc:
            assert "EXISTENCIA_INSUFICIENTE" in str(exc)
        assert db.execute("SELECT COUNT(*) FROM production_batches WHERE recipe_id=?", (recipe_id,)).fetchone()[0] == 1
        assert db.execute("""SELECT COALESCE(SUM(CASE direction WHEN 'IN' THEN quantity ELSE -quantity END),0)
                      FROM inventory_movements WHERE inventory_item_id=?""", (dish_id,)).fetchone()[0] == 10

        required = {"useful_movements", "fixed_assets", "liabilities", "liability_payments", "sales", "expenses", "inventory_movements", "lan_sale_requests", "cash_register_sessions", "sales_areas", "tax_rules", "discount_rules", "sale_tax_lines"}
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

        # Prueba integrada de venta LAN: stock, cobro, auditoría e idempotencia.
        db.execute("""INSERT INTO users(username,full_name,password_hash,role,is_active,must_change_password)
                      VALUES('vendedor_test','Vendedor de prueba','hash-de-prueba','CASHIER',1,0)""")
        seller_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO sales(sale_number,sold_at,subtotal_cents,discount_cents,tax_cents,total_cents,status,created_by)
                      VALUES('VTA-RECETA-TEST','2026-12-10T11:00:00',1000,0,0,1000,'DRAFT',?)""", (seller_id,))
        recipe_sale_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO sale_items(sale_id,inventory_item_id,item_name_snapshot,quantity,unit_price_cents,cost_cents,line_discount_cents,line_total_cents)
                      VALUES(?,?,'Congrí de prueba',2,500,0,0,1000)""", (recipe_sale_id, dish_id))
        db.execute("UPDATE sales SET status='COMPLETED' WHERE id=?", (recipe_sale_id,))
        recipe_sale = db.execute("SELECT quantity,unit_price_cents,cost_cents,line_total_cents FROM sale_items WHERE sale_id=?", (recipe_sale_id,)).fetchone()
        assert recipe_sale["cost_cents"] == 11, f"La venta no heredó el costo unitario de producción: {dict(recipe_sale)}"
        recipe_sale_cost = round(recipe_sale["quantity"] * recipe_sale["cost_cents"])
        recipe_sale_profit = recipe_sale["line_total_cents"] - recipe_sale_cost
        assert recipe_sale_cost == 22 and recipe_sale_profit == 978, f"Rentabilidad por plato incorrecta: costo={recipe_sale_cost}, ganancia={recipe_sale_profit}"
        profitability = db.execute("""SELECT SUM(ROUND(CASE WHEN s.subtotal_cents>0 THEN
            (s.total_cents-COALESCE((SELECT SUM(t.tax_cents) FROM sale_tax_lines t WHERE t.sale_id=s.id),0))
            *si.line_total_cents*1.0/s.subtotal_cents ELSE 0 END)) net_revenue_cents,
            SUM(ROUND(si.quantity*si.cost_cents)) cost_cents
            FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE s.id=? GROUP BY si.inventory_item_id,si.item_name_snapshot""",
            (recipe_sale_id,)).fetchone()
        assert profitability["net_revenue_cents"] == 1000 and profitability["cost_cents"] == 22
        assert round((profitability["net_revenue_cents"]-profitability["cost_cents"])/profitability["net_revenue_cents"]*100,1) == 97.8, "El margen del plato vendido no se calculó correctamente"
        dish_stock_after_sale = db.execute("""SELECT opening_quantity+COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN quantity ELSE -quantity END)
                      FROM inventory_movements WHERE inventory_item_id=?),0) FROM inventory_items WHERE id=?""", (dish_id, dish_id)).fetchone()[0]
        assert dish_stock_after_sale == 8, f"La venta no descontó las porciones elaboradas: {dish_stock_after_sale}"
        db.execute("""INSERT INTO inventory_items(name,unit_id,item_type,opening_quantity,current_cost_cents,sale_price_cents,is_active)
                      VALUES('Producto LAN',1,'RESALE',5,50,100,1)""")
        product_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO financial_accounts(name,account_type,opening_balance_cents)
                      VALUES('Caja LAN prueba','CASH',100000)""")
        cash_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO cash_register_sessions(session_number,account_id,opening_cash_cents,opened_at,status)
                      VALUES('CJ-TEST-001',?,50000,strftime('%Y-%m-%dT%H:%M:%f','now'),'OPEN')""", (cash_id,))
        shift_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO sales(sale_number,sold_at,subtotal_cents,discount_cents,tax_cents,total_cents,status,created_by)
                      VALUES('VTA-LAN-TEST','2026-12-10T12:00:00',200,0,0,200,'DRAFT',?)""", (seller_id,))
        sale_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO sale_items(sale_id,inventory_item_id,item_name_snapshot,quantity,unit_price_cents,cost_cents,line_discount_cents,line_total_cents)
                      VALUES(?,?, 'Producto LAN',2,100,0,0,200)""", (sale_id, product_id))
        db.execute("UPDATE sales SET status='COMPLETED' WHERE id=?", (sale_id,))
        db.execute("""INSERT INTO sale_payments(sale_id,account_id,payment_method,amount_cents,paid_at,status,created_by)
                      VALUES(?,?,'CASH',200,'2026-12-10T12:00:00','POSTED',?)""", (sale_id, cash_id, seller_id))
        db.execute("""INSERT INTO lan_sale_requests(request_id,seller_id,sale_id)
                      VALUES('request-lan-test',?,?)""", (seller_id, sale_id))
        stock_after = db.execute("""SELECT opening_quantity+COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN quantity ELSE -quantity END)
                      FROM inventory_movements WHERE inventory_item_id=?),0) FROM inventory_items WHERE id=?""",
                      (product_id, product_id)).fetchone()[0]
        assert stock_after == 3, f"La venta LAN no descontó el inventario: {stock_after}"
        movement_seller = db.execute("""SELECT created_by FROM inventory_movements
                      WHERE origin_table='sale_items' AND origin_id=(SELECT id FROM sale_items WHERE sale_id=?)""",
                      (sale_id,)).fetchone()[0]
        assert movement_seller == seller_id, "El Kardex no conserva el vendedor que registró la venta"
        shift_expected = db.execute("""SELECT s.opening_cash_cents+COALESCE((SELECT SUM(CASE direction WHEN 'IN' THEN amount_cents ELSE -amount_cents END)
                      FROM financial_movements WHERE account_id=s.account_id AND status='POSTED'
                      AND julianday(created_at)>=julianday(s.opened_at)),0)
                      FROM cash_register_sessions s WHERE s.id=?""", (shift_id,)).fetchone()[0]
        assert shift_expected == 50200, f"El turno no calculó el efectivo esperado: {shift_expected}"
        db.execute("""UPDATE cash_register_sessions SET closing_cash_cents=50200,expected_cash_cents=50200,difference_cents=0,
                      closed_at=strftime('%Y-%m-%dT%H:%M:%f','now'),status='CLOSED' WHERE id=?""", (shift_id,))
        assert db.execute("SELECT status FROM cash_register_sessions WHERE id=?", (shift_id,)).fetchone()[0] == "CLOSED"
        assert db.execute("SELECT name FROM sales_areas WHERE name='General' AND is_active=1").fetchone(), "Falta el área General inicial"
        assert db.execute("SELECT COUNT(*) FROM tax_rules").fetchone()[0] == 0, "No deben imponerse tasas fiscales predeterminadas"
        sale_columns = {r["name"] for r in db.execute("PRAGMA table_info(sales)")}
        assert {"area_id", "area_name_snapshot", "discount_rule_id", "discount_name_snapshot"} <= sale_columns, "Faltan snapshots comerciales en ventas"
        db.execute("INSERT INTO tax_rules(name,rate_basis_points,calculation_mode) VALUES('Impuesto añadido',500,'EXCLUSIVE')")
        tax_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("INSERT INTO tax_rules(name,rate_basis_points,calculation_mode) VALUES('IVA incluido',1000,'INCLUSIVE')")
        inclusive_tax_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("INSERT INTO discount_rules(name,discount_type,value,scope) VALUES('Promo prueba','PERCENT',1000,'ALL')")
        discount_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        assert db.execute("SELECT rate_basis_points FROM tax_rules WHERE id=?", (tax_id,)).fetchone()[0] == 500
        assert db.execute("SELECT value FROM discount_rules WHERE id=?", (discount_id,)).fetchone()[0] == 1000

        # Venta de prueba con descuento, impuesto incluido y añadido: 10 000 - 1 000 + 409 = 9 409 centavos.
        area_id = db.execute("SELECT id FROM sales_areas WHERE name='General'").fetchone()[0]
        discounted_base = 10000 - 1000
        included_tax = round(discounted_base * 1000 / (10000 + 1000))
        taxable_base = discounted_base - included_tax
        added_tax = round(taxable_base * 500 / 10000)
        commercial_total = discounted_base + added_tax
        db.execute("""INSERT INTO sales(sale_number,sold_at,subtotal_cents,discount_cents,tax_cents,total_cents,status,
                      area_id,area_name_snapshot,discount_rule_id,discount_name_snapshot)
                      VALUES('VTA-COMM-TEST','2026-12-12T12:00:00',10000,1000,?,?, 'COMPLETED',?,?,?,'Promo prueba')""",
                   (added_tax, commercial_total, area_id, 'General', discount_id))
        commercial_sale_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
        db.execute("""INSERT INTO sale_tax_lines(sale_id,tax_rule_id,tax_name_snapshot,rate_basis_points,calculation_mode,taxable_base_cents,tax_cents)
                      VALUES(?,?, 'IVA incluido',1000,'INCLUSIVE',?,?)""", (commercial_sale_id, inclusive_tax_id, taxable_base, included_tax))
        db.execute("""INSERT INTO sale_tax_lines(sale_id,tax_rule_id,tax_name_snapshot,rate_basis_points,calculation_mode,taxable_base_cents,tax_cents)
                      VALUES(?,?, 'Impuesto añadido',500,'EXCLUSIVE',?,?)""", (commercial_sale_id, tax_id, taxable_base, added_tax))
        saved_sale = db.execute("SELECT subtotal_cents,discount_cents,tax_cents,total_cents,area_name_snapshot,discount_name_snapshot FROM sales WHERE id=?", (commercial_sale_id,)).fetchone()
        assert saved_sale["total_cents"] == 9409 and saved_sale["tax_cents"] == 409, f"Cálculo comercial incorrecto: {dict(saved_sale)}"
        assert db.execute("SELECT SUM(tax_cents) FROM sale_tax_lines WHERE sale_id=?", (commercial_sale_id,)).fetchone()[0] == 1227
        area_report = db.execute("SELECT area_name_snapshot,COUNT(*),SUM(total_cents) FROM sales WHERE status='COMPLETED' AND id=? GROUP BY area_name_snapshot", (commercial_sale_id,)).fetchone()
        tax_report = db.execute("SELECT SUM(t.tax_cents) FROM sale_tax_lines t JOIN sales s ON s.id=t.sale_id WHERE s.id=?", (commercial_sale_id,)).fetchone()[0]
        discount_report = db.execute("SELECT COALESCE(discount_name_snapshot,'Descuento manual'),SUM(discount_cents) FROM sales WHERE id=? AND discount_cents>0 GROUP BY COALESCE(discount_name_snapshot,'Descuento manual')", (commercial_sale_id,)).fetchone()
        assert area_report[0] == 'General' and area_report[1] == 1 and area_report[2] == 9409
        assert tax_report == 1227 and discount_report[0] == 'Promo prueba' and discount_report[1] == 1000
        image_columns = {r["name"] for r in db.execute("PRAGMA table_info(inventory_items)")}
        assert {"image_data", "image_mime", "image_updated_at"} <= image_columns, "Faltan columnas de imágenes de productos"
        sale_audit = db.execute("SELECT user_id FROM audit_log WHERE table_name='sales' AND record_id=? ORDER BY id DESC LIMIT 1",
                                (str(sale_id),)).fetchone()[0]
        assert sale_audit == seller_id, "La auditoría de la venta no identifica al vendedor"
        try:
            db.execute("INSERT INTO lan_sale_requests(request_id,seller_id,sale_id) VALUES('request-lan-test',?,?)",
                       (seller_id, sale_id))
            raise AssertionError("Se permitió repetir el identificador idempotente")
        except sqlite3.IntegrityError:
            pass

        integrity = db.execute("PRAGMA integrity_check").fetchone()[0]
        assert integrity == "ok", f"Integridad SQLite: {integrity}"
        print("OK: migraciones 001–010, conversiones de libras/kg, recetas, costo por lote y por porción, costo transferido a ventas, rentabilidad por plato, control de existencias, áreas, impuestos, descuentos, turnos de caja, imágenes, venta LAN, Kardex, obligaciones e integridad SQLite.")
        return 0
    finally:
        db.close()

if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
