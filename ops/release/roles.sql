\set ON_ERROR_STOP on
-- Require certificate and hostname verification in libpq before any write.
\connect -reuse-previous=on 'sslmode=verify-full gssencmode=disable'
\set release_expected_host ''
\getenv release_expected_host RELEASE_DATABASE_HOST
BEGIN;
-- Neon terminates verified client TLS at its proxy, including on direct endpoints.
SELECT current_database() = 'twiggy_release'
  AND current_user = :'USER'
  AND current_setting('server_version_num')::int BETWEEN 170000 AND 179999
  AND CASE WHEN :'HOST' LIKE '%.neon.tech' THEN
    :'HOST' = :'release_expected_host'
      AND :'PORT' = '5432' AND :'HOST' ~ '^ep-[a-z0-9-]+[.](c-[0-9]+[.])?[a-z0-9-]+[.](aws|azure|gcp)[.]neon[.]tech$'
      AND split_part(:'HOST', '.', 1) NOT LIKE '%-pooler'
    ELSE EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl)
  END
  AND to_regnamespace('twiggy_guard') IS NULL AS release_target_verified,
  :'HOST' LIKE '%.neon.tech' AS release_uses_neon
\gset
\if :release_target_verified
\else
DO $$ BEGIN RAISE EXCEPTION 'Expected dedicated PostgreSQL 17 release database over verified TLS'; END $$;
\endif

DO $release$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'twiggy_migrator') THEN
    CREATE ROLE twiggy_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'twiggy_runtime') THEN
    CREATE ROLE twiggy_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles r WHERE rolname IN ('twiggy_migrator', 'twiggy_runtime')
      AND (NOT rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls
           OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid))
  ) THEN RAISE EXCEPTION 'Expected restricted release roles'; END IF;
END
$release$;
GRANT twiggy_migrator TO CURRENT_USER;
REVOKE ALL ON DATABASE twiggy_release FROM PUBLIC, twiggy_migrator, twiggy_runtime;
GRANT CONNECT ON DATABASE twiggy_release TO twiggy_migrator, twiggy_runtime;
REVOKE ALL ON SCHEMA public FROM PUBLIC, twiggy_migrator, twiggy_runtime;
COMMIT;

\if :release_uses_neon
\echo 'Initialize Neon passwords using the guarded managed-role procedure in docs/12-DEPLOYMENT.md.'
\else
-- psql encrypts these interactively entered passwords before sending them to standalone PostgreSQL.
SET password_encryption = 'scram-sha-256';
\password twiggy_migrator
\password twiggy_runtime
\endif
