-- Run in the application database as its owner after setup or restore.
BEGIN;
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO tsrm_app, tsrm_metrics', current_database()) \gexec
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO tsrm_app, tsrm_metrics;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE tsrm_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Resolve unqualified names in privileged functions against trusted schemas.
DO $$
DECLARE fn regprocedure;
BEGIN
  FOR fn IN SELECT oid::regprocedure FROM pg_proc
            WHERE pronamespace = 'public'::regnamespace AND prosecdef
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public, pg_temp', fn);
  END LOOP;
END $$;

GRANT SELECT ON manual_pages TO tsrm_app;
GRANT INSERT ON page_views, download_events TO tsrm_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON race_times TO tsrm_app;
GRANT EXECUTE ON FUNCTION
  hybrid_search(text, integer, text),
  heartbeat_session(text), upsert_session(text, text, text, text, integer, integer),
  refresh_stats_daily(date), get_stats_metrics(timestamptz), get_stats_content(timestamptz),
  get_stats_visitors(timestamptz), get_live_sessions(), get_hourly_heatmap(timestamptz),
  get_system_metrics(timestamptz), get_download_counts(timestamptz)
TO tsrm_app;
GRANT INSERT ON system_metrics TO tsrm_metrics;
GRANT EXECUTE ON FUNCTION cleanup_system_metrics() TO tsrm_metrics;
COMMIT;
