CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS order_number_seq START 1001;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION next_order_number() RETURNS text AS $$
  SELECT 'LS-' || to_char(now(), 'YY') || '-' || lpad(nextval('order_number_seq')::text, 6, '0');
$$ LANGUAGE sql;
