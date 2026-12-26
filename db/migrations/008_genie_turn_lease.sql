-- Existing turn deadlines remain intact. The evaluator may reserve a longer
-- bounded lease, while the ordinary server still reserves at most 35 seconds.
ALTER TABLE twiggy.turns
  DROP CONSTRAINT turns_check,
  ADD CONSTRAINT turns_lease_window CHECK (
    lease_until > created_at AND lease_until <= created_at + interval '68 seconds'
  );
