CREATE TABLE twiggy.restaurants (
  id text PRIMARY KEY CHECK (id ~ '^R[0-9]{3}$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  city text NOT NULL CHECK (city IN ('Bengaluru','Chennai','Pune','Mumbai','Hyderabad','Delhi')),
  cuisine text NOT NULL CHECK (cuisine IN ('South Indian','North Indian','Chinese','Street Food','Healthy','Seafood','Biryani','Desserts')),
  description text NOT NULL CHECK (btrim(description) <> ''),
  lat numeric(10,7) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng numeric(10,7) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  rating numeric(2,1) NOT NULL CHECK (rating BETWEEN 0 AND 5),
  open_hours text NOT NULL CHECK (open_hours ~ '^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-3]):[0-5][0-9]$'),
  is_open boolean NOT NULL,
  price_band integer NOT NULL CHECK (price_band BETWEEN 1 AND 4)
);
CREATE INDEX restaurants_city_open_cuisine_idx ON twiggy.restaurants (city, is_open, cuisine);

CREATE FUNCTION twiggy.valid_allergens(text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog
AS $$
  SELECT (cardinality($1) = 0 OR (array_ndims($1) = 1 AND array_lower($1, 1) = 1))
    AND NOT EXISTS (
      SELECT 1 FROM unnest($1) AS allergen
      WHERE allergen IS NULL OR allergen NOT IN ('dairy','gluten','soy','peanut','tree_nut','egg','shellfish')
    )
    AND cardinality($1) = (SELECT count(DISTINCT allergen) FROM unnest($1) AS allergen)
$$;
REVOKE ALL ON FUNCTION twiggy.valid_allergens(text[]) FROM PUBLIC;

CREATE TABLE twiggy.dishes (
  id text PRIMARY KEY CHECK (id ~ '^D[0-9]{4}$'),
  restaurant_id text NOT NULL REFERENCES twiggy.restaurants (id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (btrim(name) <> ''),
  veg_type text NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')),
  jain_friendly boolean NOT NULL CHECK (NOT jain_friendly OR veg_type = 'veg'),
  spice_level integer NOT NULL CHECK (spice_level BETWEEN 0 AND 5),
  allergens text[] NOT NULL CHECK (twiggy.valid_allergens(allergens)),
  price_paise integer NOT NULL CHECK (price_paise BETWEEN 1 AND 100000),
  prep_minutes integer NOT NULL CHECK (prep_minutes BETWEEN 1 AND 240),
  rating numeric(2,1) NOT NULL CHECK (rating BETWEEN 0 AND 5),
  UNIQUE (restaurant_id, id)
);

CREATE VIEW twiggy.serving_restaurants AS
SELECT id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band
FROM twiggy.restaurants;

CREATE VIEW twiggy.serving_dishes AS
SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price_paise, prep_minutes, rating
FROM twiggy.dishes;

-- The runtime can verify integrity without reading raw injected descriptions or the ledger.
CREATE VIEW twiggy.catalogue_readiness AS
SELECT
  (SELECT count(*)::int FROM twiggy.restaurants) AS restaurants,
  (SELECT count(*)::int FROM twiggy.dishes) AS dishes,
  (SELECT checksum FROM twiggy_meta.migrations WHERE id = 1 AND name = '001_catalogue.sql') AS migration_checksum,
  (SELECT count(*)::int FROM twiggy_meta.migrations) AS migration_count,
  encode(sha256(convert_to(jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id COLLATE "C") FROM twiggy.restaurants r),
    (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.id COLLATE "C") FROM twiggy.dishes d)
  )::text, 'UTF8')), 'hex') AS catalogue_digest;

REVOKE ALL ON ALL TABLES IN SCHEMA twiggy FROM PUBLIC, twiggy_runtime;
REVOKE ALL ON ALL TABLES IN SCHEMA twiggy_meta FROM PUBLIC, twiggy_runtime;
GRANT SELECT ON twiggy.serving_restaurants, twiggy.serving_dishes, twiggy.catalogue_readiness TO twiggy_runtime;
