-- Runtime has SELECT-only serving views. PostgreSQL row locking also requires
-- UPDATE privilege, so confine it to this lock-only definer function.
CREATE FUNCTION twiggy.lock_cart_catalogue(dish_ids text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  IF dish_ids IS NULL OR cardinality(dish_ids) > 3000
     OR EXISTS (SELECT 1 FROM unnest(dish_ids) AS dish_id
                WHERE dish_id IS NULL OR dish_id !~ '^D[0-9]{4}$') THEN
    RAISE invalid_parameter_value USING MESSAGE = 'Invalid catalogue lock identifiers';
  END IF;

  -- Lock D identifiers before R identifiers, each in deterministic ASCII order.
  PERFORM d.id FROM twiggy.serving_dishes d
    WHERE d.id = ANY(dish_ids) ORDER BY d.id COLLATE "C" FOR SHARE OF d;
  PERFORM r.id FROM twiggy.serving_restaurants r
    WHERE r.id IN (
      SELECT d.restaurant_id FROM twiggy.serving_dishes d WHERE d.id = ANY(dish_ids)
    ) ORDER BY r.id COLLATE "C" FOR SHARE OF r;
END;
$$;

REVOKE ALL ON FUNCTION twiggy.lock_cart_catalogue(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION twiggy.lock_cart_catalogue(text[]) TO twiggy_runtime;
