CREATE TABLE twiggy.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('registered','eval')),
  auth_sub uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  disabled_at timestamptz,
  expires_at timestamptz,
  CHECK ((kind = 'registered') = (auth_sub IS NOT NULL)),
  CHECK ((kind = 'eval') = (expires_at IS NOT NULL))
);
CREATE INDEX users_kind_expiry_idx ON twiggy.users (kind,expires_at);

CREATE TABLE twiggy.addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES twiggy.users(id) ON DELETE RESTRICT,
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 160),
  city text NOT NULL CHECK (city IN ('Bengaluru','Chennai','Pune','Mumbai','Hyderabad','Delhi')),
  lat numeric(10,7) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng numeric(10,7) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  simulated boolean NOT NULL,
  archived_at timestamptz,
  version bigint NOT NULL DEFAULT 0 CHECK (version BETWEEN 0 AND 9007199254740991),
  UNIQUE (user_id,id)
);
CREATE FUNCTION twiggy.check_simulated_address() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.simulated AND NOT EXISTS (
    SELECT 1 FROM twiggy.users WHERE id=NEW.user_id AND kind='eval'
  ) THEN
    RAISE check_violation USING MESSAGE = 'Simulated address requires an evaluation owner';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION twiggy.check_simulated_address() FROM PUBLIC;
CREATE TRIGGER address_simulated_check BEFORE INSERT OR UPDATE OF simulated,user_id
ON twiggy.addresses FOR EACH ROW EXECUTE FUNCTION twiggy.check_simulated_address();

CREATE TABLE twiggy.profiles (
  user_id uuid PRIMARY KEY REFERENCES twiggy.users(id) ON DELETE RESTRICT,
  diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens text[] NOT NULL CHECK (twiggy.valid_allergens(allergens)),
  budget_paise integer CHECK (budget_paise BETWEEN 0 AND 100000000),
  address_id uuid,
  version bigint NOT NULL DEFAULT 0 CHECK (version BETWEEN 0 AND 9007199254740991),
  FOREIGN KEY (user_id,address_id) REFERENCES twiggy.addresses(user_id,id) ON DELETE RESTRICT
);
CREATE INDEX profiles_address_idx ON twiggy.profiles (user_id,address_id);

CREATE TABLE twiggy.tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES twiggy.users(id) ON DELETE RESTRICT,
  digest bytea NOT NULL UNIQUE CHECK (octet_length(digest)=32),
  kind text NOT NULL CHECK (kind IN ('external','delegated','eval')),
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL CHECK (expires_at > issued_at),
  revoked_at timestamptz,
  conversation_id uuid,
  CHECK ((kind='delegated') = (conversation_id IS NOT NULL)),
  UNIQUE (user_id,id)
);
CREATE INDEX tokens_expires_idx ON twiggy.tokens (expires_at);

CREATE TABLE twiggy.carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES twiggy.users(id) ON DELETE RESTRICT,
  restaurant_id text REFERENCES twiggy.restaurants(id) ON DELETE RESTRICT,
  constraints jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(constraints)='object'),
  version bigint NOT NULL DEFAULT 0 CHECK (version BETWEEN 0 AND 9007199254740991),
  UNIQUE (user_id,id),
  UNIQUE (id,restaurant_id)
);
CREATE INDEX carts_restaurant_idx ON twiggy.carts (restaurant_id);

CREATE TABLE twiggy.receipts (
  user_id uuid NOT NULL REFERENCES twiggy.users(id) ON DELETE RESTRICT,
  operation text NOT NULL,
  key uuid NOT NULL,
  request_hash bytea NOT NULL CHECK (octet_length(request_hash)=32),
  result jsonb NOT NULL CHECK (jsonb_typeof(result)='object'),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id,operation,key)
);
CREATE INDEX receipts_expires_idx ON twiggy.receipts (expires_at);

REVOKE ALL ON twiggy.users,twiggy.addresses,twiggy.profiles,twiggy.tokens,twiggy.carts,twiggy.receipts FROM PUBLIC;
GRANT SELECT ON twiggy.users,twiggy.addresses,twiggy.profiles,twiggy.tokens,twiggy.carts,twiggy.receipts TO twiggy_runtime;
GRANT INSERT (kind,auth_sub,expires_at), UPDATE (disabled_at) ON twiggy.users TO twiggy_runtime;
GRANT INSERT (user_id,label,city,lat,lng,simulated,version),
      UPDATE (label,city,lat,lng,archived_at,version) ON twiggy.addresses TO twiggy_runtime;
GRANT INSERT (user_id,diet,allergens,budget_paise,address_id,version),
      UPDATE (diet,allergens,budget_paise,address_id,version) ON twiggy.profiles TO twiggy_runtime;
GRANT INSERT (user_id,digest,kind,issued_at,expires_at,conversation_id),
      UPDATE (revoked_at) ON twiggy.tokens TO twiggy_runtime;
GRANT INSERT (user_id), UPDATE (version) ON twiggy.carts TO twiggy_runtime;
GRANT INSERT (user_id,operation,key,request_hash,result,expires_at),
      UPDATE (request_hash,result,expires_at) ON twiggy.receipts TO twiggy_runtime;
GRANT EXECUTE ON FUNCTION twiggy.valid_allergens(text[]) TO twiggy_runtime;

-- Preserve the Phase 00 integrity projection and add the complete migration history.
CREATE OR REPLACE VIEW twiggy.catalogue_readiness AS
SELECT
  (SELECT count(*)::int FROM twiggy.restaurants) AS restaurants,
  (SELECT count(*)::int FROM twiggy.dishes) AS dishes,
  (SELECT checksum FROM twiggy_meta.migrations WHERE id = 1 AND name = '001_catalogue.sql') AS migration_checksum,
  (SELECT count(*)::int FROM twiggy_meta.migrations) AS migration_count,
  encode(sha256(convert_to(jsonb_build_array(
    (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id COLLATE "C") FROM twiggy.restaurants r),
    (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.id COLLATE "C") FROM twiggy.dishes d)
  )::text, 'UTF8')), 'hex') AS catalogue_digest,
  (SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'checksum',checksum) ORDER BY id)
   FROM twiggy_meta.migrations) AS migration_history;
