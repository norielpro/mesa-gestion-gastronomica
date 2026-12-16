-- Migración 9: unidades convertibles y unidades personalizadas.
ALTER TABLE units_of_measure ADD COLUMN factor_to_base REAL NOT NULL DEFAULT 1 CHECK (factor_to_base > 0);
UPDATE units_of_measure SET factor_to_base=0.001 WHERE code IN ('G','ML');
INSERT OR IGNORE INTO units_of_measure(code,name,abbreviation,unit_type,decimal_places,factor_to_base) VALUES
 ('LB','Libra','lb','WEIGHT',3,0.45359237);
