/** Identifica una base: servidor (dirección, puerto y arranque), base y usuario. La usan
 * target-main.ts (node-postgres) y scripts/restore.sh (psql), que deben dar la misma línea. */
export const TARGET_QUERY = `SELECT current_database(), current_user,
  coalesce(host(inet_server_addr()), 'socket'), coalesce(inet_server_port(), 0),
  pg_postmaster_start_time()::text,
  (SELECT oid FROM pg_database WHERE datname = current_database())`;
