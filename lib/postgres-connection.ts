const SSLMODE_ALIAS_PATTERN = /([?&])sslmode=(prefer|require|verify-ca)(?=&|$)/i;

export function normalizePostgresConnectionString(connectionString: string): string;
export function normalizePostgresConnectionString(
  connectionString: undefined,
): undefined;
export function normalizePostgresConnectionString(
  connectionString: string | undefined,
): string | undefined;
export function normalizePostgresConnectionString(
  connectionString: string | undefined,
): string | undefined {
  if (!connectionString) {
    return connectionString;
  }

  return connectionString.replace(SSLMODE_ALIAS_PATTERN, "$1sslmode=verify-full");
}
