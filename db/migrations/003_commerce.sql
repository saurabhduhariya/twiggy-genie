CREATE TABLE twiggy.cart_items (
  cart_id uuid NOT NULL,
  restaurant_id text NOT NULL,
  dish_id text NOT NULL,
  qty integer NOT NULL CHECK (qty BETWEEN 1 AND 50),
  PRIMARY KEY (cart_id,dish_id),
  FOREIGN KEY (cart_id,restaurant_id) REFERENCES twiggy.carts(id,restaurant_id) ON DELETE CASCADE,
  FOREIGN KEY (restaurant_id,dish_id) REFERENCES twiggy.dishes(restaurant_id,id) ON DELETE RESTRICT
);
CREATE INDEX cart_items_dish_idx ON twiggy.cart_items (restaurant_id,dish_id);

CREATE TABLE twiggy.confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES twiggy.users(id) ON DELETE RESTRICT,
  cart_id uuid NOT NULL,
  cart_version bigint NOT NULL CHECK (cart_version BETWEEN 0 AND 9007199254740991),
  profile_version bigint NOT NULL CHECK (profile_version BETWEEN 0 AND 9007199254740991),
  address_id uuid NOT NULL,
  address_version bigint NOT NULL CHECK (address_version BETWEEN 0 AND 9007199254740991),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  hash bytea NOT NULL CHECK (octet_length(hash)=32),
  total_paise integer NOT NULL CHECK (total_paise BETWEEN 1 AND 5000000),
  channel text NOT NULL CHECK (channel IN ('web','delegated','external','eval')),
  credential_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
  invalidated_at timestamptz,
  approved_at timestamptz,
  extra_at timestamptz,
  consumed_at timestamptz,
  UNIQUE (user_id,id),
  FOREIGN KEY (user_id,cart_id) REFERENCES twiggy.carts(user_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (user_id,address_id) REFERENCES twiggy.addresses(user_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (user_id,credential_id) REFERENCES twiggy.tokens(user_id,id) ON DELETE RESTRICT,
  CHECK ((channel='web') = (credential_id IS NULL)),
  CHECK (extra_at IS NULL OR (approved_at IS NOT NULL AND total_paise > 200000 AND extra_at >= approved_at))
);
CREATE INDEX confirmations_cart_version_idx ON twiggy.confirmations (cart_id,cart_version);
CREATE INDEX confirmations_owner_cart_idx ON twiggy.confirmations (user_id,cart_id);
CREATE INDEX confirmations_address_idx ON twiggy.confirmations (user_id,address_id);
CREATE INDEX confirmations_credential_idx ON twiggy.confirmations (user_id,credential_id);

CREATE TABLE twiggy.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES twiggy.users(id) ON DELETE RESTRICT,
  confirmation_id uuid NOT NULL UNIQUE,
  placed_at timestamptz NOT NULL,
  total_paise integer NOT NULL CHECK (total_paise BETWEEN 1 AND 5000000),
  delivery jsonb NOT NULL CHECK (jsonb_typeof(delivery)='object'),
  restaurant jsonb NOT NULL CHECK (jsonb_typeof(restaurant)='object'),
  eta_minutes integer NOT NULL CHECK (eta_minutes > 0),
  status text NOT NULL CHECK (status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
  next_due timestamptz,
  duration_seconds integer NOT NULL CHECK (duration_seconds > 0),
  UNIQUE (user_id,id),
  FOREIGN KEY (user_id,confirmation_id) REFERENCES twiggy.confirmations(user_id,id) ON DELETE RESTRICT,
  CHECK ((status IN ('DELIVERED','CANCELLED')) = (next_due IS NULL))
);
CREATE INDEX orders_owner_history_idx ON twiggy.orders (user_id,placed_at DESC,id);
CREATE INDEX orders_due_idx ON twiggy.orders (next_due,id) WHERE next_due IS NOT NULL;

CREATE TABLE twiggy.order_items (
  order_id uuid NOT NULL REFERENCES twiggy.orders(id) ON DELETE RESTRICT,
  dish_id text NOT NULL CHECK (dish_id ~ '^D[0-9]{4}$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  qty integer NOT NULL CHECK (qty BETWEEN 1 AND 50),
  unit_paise integer NOT NULL CHECK (unit_paise BETWEEN 1 AND 100000),
  facts jsonb NOT NULL CHECK (jsonb_typeof(facts)='object'),
  PRIMARY KEY (order_id,dish_id)
);

CREATE TABLE twiggy.events (
  order_id uuid NOT NULL REFERENCES twiggy.orders(id) ON DELETE RESTRICT,
  seq integer NOT NULL CHECK (seq >= 1),
  status text NOT NULL CHECK (status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL,
  PRIMARY KEY (order_id,seq),
  UNIQUE (order_id,status)
);

-- The receipt table, owner/operation/key primary key, retention index and
-- scoped upsert grants were installed by 002. Preserve its existing records.
REVOKE ALL ON twiggy.cart_items,twiggy.confirmations,twiggy.orders,twiggy.order_items,twiggy.events FROM PUBLIC;
GRANT UPDATE (restaurant_id,constraints) ON twiggy.carts TO twiggy_runtime;
GRANT SELECT, DELETE ON twiggy.cart_items TO twiggy_runtime;
GRANT INSERT (cart_id,restaurant_id,dish_id,qty), UPDATE (qty) ON twiggy.cart_items TO twiggy_runtime;

-- Phase 02 runtime permissions: immutable snapshot fields and append-only
-- order lines/events. No runtime deletes of confirmations or history.
GRANT SELECT ON twiggy.confirmations,twiggy.orders,twiggy.order_items,twiggy.events TO twiggy_runtime;
GRANT INSERT (user_id,cart_id,cart_version,profile_version,address_id,address_version,snapshot,hash,total_paise,channel,credential_id,created_at,expires_at),
      UPDATE (invalidated_at,approved_at,extra_at,consumed_at) ON twiggy.confirmations TO twiggy_runtime;
GRANT INSERT (user_id,confirmation_id,placed_at,total_paise,delivery,restaurant,eta_minutes,status,next_due,duration_seconds),
      UPDATE (status,next_due) ON twiggy.orders TO twiggy_runtime;
GRANT INSERT (order_id,dish_id,name,qty,unit_paise,facts) ON twiggy.order_items TO twiggy_runtime;
GRANT INSERT (order_id,seq,status,occurred_at,recorded_at) ON twiggy.events TO twiggy_runtime;
