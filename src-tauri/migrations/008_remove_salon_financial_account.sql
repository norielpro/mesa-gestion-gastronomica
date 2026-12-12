-- "Salón" es un área física de venta, no una cuenta financiera.
-- Se desactiva la cuenta mal clasificada sin borrar movimientos ni referencias históricas.
UPDATE financial_accounts
SET is_active = 0,
    updated_at = strftime('%Y-%m-%dT%H:%M:%f','now')
WHERE lower(trim(name)) IN ('salon','salón')
  AND is_active = 1;
