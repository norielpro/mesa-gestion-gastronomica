-- Imágenes comprimidas de productos almacenadas en SQLite para servirlas por Wi-Fi local.
ALTER TABLE inventory_items ADD COLUMN image_data BLOB;
ALTER TABLE inventory_items ADD COLUMN image_mime TEXT;
ALTER TABLE inventory_items ADD COLUMN image_updated_at TEXT;
