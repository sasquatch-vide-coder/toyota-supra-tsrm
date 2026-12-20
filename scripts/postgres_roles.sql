-- Run once per cluster as the administrator, before creating or restoring tables.
CREATE ROLE tsrm_owner NOLOGIN;
CREATE ROLE tsrm_app LOGIN CONNECTION LIMIT 24;
CREATE ROLE tsrm_metrics LOGIN CONNECTION LIMIT 2;
ALTER ROLE tsrm_app SET statement_timeout = '10s';
ALTER ROLE tsrm_metrics SET statement_timeout = '10s';
ALTER ROLE tsrm_app SET search_path = pg_catalog, public, pg_temp;
ALTER ROLE tsrm_metrics SET search_path = pg_catalog, public, pg_temp;
