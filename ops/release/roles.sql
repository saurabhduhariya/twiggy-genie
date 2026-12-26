\set ON_ERROR_STOP on
BEGIN;
DO $release$
BEGIN
  IF current_database() <> 'twiggy_release'
    OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
    OR NOT EXISTS (SELECT 1 FROM pg_stat_ssl WHERE pid = pg_backend_pid() AND ssl)
    OR to_regnamespace('twiggy_guard') IS NOT NULL
  THEN RAISE EXCEPTION 'Expected dedicated PostgreSQL 17 release database over TLS'; END IF;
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

-- psql encrypts these interactively entered passwords before sending them to PostgreSQL.
SET password_encryption = 'scram-sha-256';
\password twiggy_migrator
\password twiggy_runtime
