CREATE TABLE twiggy.conversations (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES twiggy.users(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'Ready' CHECK (state IN
    ('Ready','Clarify','Browse','Editing','Review','Extra','Placing','Tracking','CancelReview')),
  context jsonb NOT NULL DEFAULT '{}' CHECK (
    jsonb_typeof(context)='object' AND octet_length(context::text)<=32768),
  version bigint NOT NULL DEFAULT 0 CHECK (version BETWEEN 0 AND 9007199254740991),
  confirmation_id uuid,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (user_id,id),
  FOREIGN KEY (user_id,confirmation_id) REFERENCES twiggy.confirmations(user_id,id)
);
CREATE INDEX conversations_recent_idx ON twiggy.conversations(user_id,updated_at DESC);
CREATE INDEX conversations_confirmation_idx ON twiggy.conversations(user_id,confirmation_id);

ALTER TABLE twiggy.tokens
  ADD CONSTRAINT tokens_conversation_fk FOREIGN KEY (user_id,conversation_id)
    REFERENCES twiggy.conversations(user_id,id),
  ADD CONSTRAINT tokens_delegated_lifetime CHECK (
    kind<>'delegated' OR expires_at=issued_at+interval '10 minutes'),
  ADD UNIQUE (user_id,conversation_id,id);
CREATE UNIQUE INDEX tokens_live_conversation_idx ON twiggy.tokens(user_id,conversation_id)
  WHERE kind='delegated' AND revoked_at IS NULL;

CREATE TABLE twiggy.turns (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES twiggy.users(id) ON DELETE RESTRICT,
  conversation_id uuid NOT NULL,
  request_id uuid NOT NULL,
  request_hash bytea NOT NULL CHECK (octet_length(request_hash)=32),
  input text NOT NULL CHECK (char_length(input)<=2000),
  action jsonb CHECK (jsonb_typeof(action)='object' AND octet_length(action::text)<=1024),
  base_version bigint NOT NULL CHECK (base_version BETWEEN 0 AND 9007199254740991),
  result jsonb CHECK (jsonb_typeof(result)='object' AND octet_length(result::text)<=16384),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed','unknown')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_until timestamptz NOT NULL,
  credential_id uuid,
  source_credential_id uuid,
  placement_confirmation_id uuid,
  order_id uuid,
  CHECK (lease_until>created_at AND lease_until<=created_at+interval '35 seconds'),
  CHECK (status<>'pending' OR result IS NULL),
  UNIQUE (user_id,id),
  UNIQUE (user_id,request_id),
  UNIQUE (user_id,conversation_id,id,request_id),
  FOREIGN KEY (user_id,conversation_id) REFERENCES twiggy.conversations(user_id,id) ON DELETE CASCADE,
  FOREIGN KEY (user_id,conversation_id,credential_id)
    REFERENCES twiggy.tokens(user_id,conversation_id,id),
  FOREIGN KEY (user_id,source_credential_id) REFERENCES twiggy.tokens(user_id,id),
  FOREIGN KEY (user_id,placement_confirmation_id) REFERENCES twiggy.confirmations(user_id,id),
  FOREIGN KEY (user_id,order_id) REFERENCES twiggy.orders(user_id,id)
);
CREATE UNIQUE INDEX turns_pending_conversation_idx ON twiggy.turns(conversation_id)
  WHERE status='pending';
CREATE INDEX turns_history_idx ON twiggy.turns(user_id,conversation_id,created_at DESC,id);
CREATE INDEX turns_credential_idx ON twiggy.turns(user_id,conversation_id,credential_id);
CREATE INDEX turns_source_credential_idx ON twiggy.turns(user_id,source_credential_id);
CREATE INDEX turns_placement_idx ON twiggy.turns(user_id,placement_confirmation_id);
CREATE INDEX turns_order_idx ON twiggy.turns(user_id,order_id);

CREATE TABLE twiggy.calls (
  user_id uuid NOT NULL,
  turn_id uuid NOT NULL,
  id uuid NOT NULL,
  seq smallint NOT NULL CHECK (seq BETWEEN 1 AND 8),
  tool text NOT NULL CHECK (tool IN ('search_restaurants','get_menu','add_to_cart','view_cart',
    'preview_order','place_order','track_order','cancel_order','update_cart_item',
    'remove_cart_item','swap_cart_item','set_cart_limits')),
  elapsed_ms integer CHECK (elapsed_ms BETWEEN 0 AND 35000),
  code text CHECK (char_length(code)<=80 AND code ~ '^[A-Z][A-Z0-9_]*$'),
  PRIMARY KEY (user_id,turn_id,id),
  UNIQUE (turn_id,seq),
  FOREIGN KEY (user_id,turn_id) REFERENCES twiggy.turns(user_id,id) ON DELETE CASCADE
);

ALTER TABLE twiggy.confirmations ADD UNIQUE (user_id,id,credential_id);
CREATE TABLE twiggy.genie_approvals (
  user_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  turn_id uuid NOT NULL,
  request_id uuid NOT NULL,
  credential_id uuid NOT NULL,
  confirmation_id uuid,
  order_id uuid,
  stage text NOT NULL CHECK (stage IN ('first','extra','cancel')),
  prompt_ref uuid NOT NULL,
  displayed_version bigint NOT NULL CHECK (displayed_version BETWEEN 1 AND 9007199254740991),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((stage='cancel')=(order_id IS NOT NULL) AND (stage='cancel')=(confirmation_id IS NULL)),
  PRIMARY KEY (user_id,request_id),
  UNIQUE (user_id,prompt_ref),
  UNIQUE (user_id,confirmation_id,stage),
  FOREIGN KEY (user_id,conversation_id,turn_id,request_id)
    REFERENCES twiggy.turns(user_id,conversation_id,id,request_id),
  FOREIGN KEY (user_id,confirmation_id,credential_id)
    REFERENCES twiggy.confirmations(user_id,id,credential_id),
  FOREIGN KEY (user_id,conversation_id,credential_id)
    REFERENCES twiggy.tokens(user_id,conversation_id,id),
  FOREIGN KEY (user_id,order_id) REFERENCES twiggy.orders(user_id,id)
);
CREATE INDEX genie_approvals_turn_idx ON twiggy.genie_approvals(user_id,conversation_id,turn_id,request_id);
CREATE INDEX genie_approvals_credential_idx ON twiggy.genie_approvals(user_id,conversation_id,credential_id);
CREATE INDEX genie_approvals_order_idx ON twiggy.genie_approvals(user_id,order_id);

CREATE TABLE twiggy.genie_daily_usage (
  day date PRIMARY KEY DEFAULT ((clock_timestamp() AT TIME ZONE 'UTC')::date),
  tokens bigint NOT NULL CHECK (tokens>=0),
  spend_microusd bigint NOT NULL CHECK (spend_microusd>=0)
);

REVOKE ALL ON twiggy.conversations,twiggy.turns,twiggy.calls,twiggy.genie_approvals,
  twiggy.genie_daily_usage FROM PUBLIC;
GRANT SELECT ON twiggy.conversations,twiggy.turns,twiggy.calls,twiggy.genie_approvals,
  twiggy.genie_daily_usage TO twiggy_runtime;
GRANT INSERT (id,user_id) ON twiggy.conversations TO twiggy_runtime;
GRANT UPDATE (state,context,version,confirmation_id,updated_at) ON twiggy.conversations TO twiggy_runtime;
GRANT INSERT (id,user_id,conversation_id,request_id,request_hash,input,action,base_version,created_at,lease_until,source_credential_id)
  ON twiggy.turns TO twiggy_runtime;
GRANT UPDATE (status,result,credential_id,placement_confirmation_id,order_id)
  ON twiggy.turns TO twiggy_runtime;
GRANT INSERT (user_id,turn_id,id,seq,tool), UPDATE (elapsed_ms,code) ON twiggy.calls TO twiggy_runtime;
GRANT INSERT (user_id,conversation_id,turn_id,request_id,credential_id,confirmation_id,order_id,
  stage,prompt_ref,displayed_version) ON twiggy.genie_approvals TO twiggy_runtime;
GRANT INSERT (tokens,spend_microusd), UPDATE (tokens,spend_microusd)
  ON twiggy.genie_daily_usage TO twiggy_runtime;
