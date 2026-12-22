export const normalizeDatabaseUrl = (value) => {
  const normalized = value.replace(/^(postgres(?:ql)?:\/\/[^/@]+@)\//, '$1localhost/');
  const url = new URL(normalized);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname) {
    throw new Error('Expected a PostgreSQL URL');
  }
  return normalized;
};

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) {
  try {
    console.log(normalizeDatabaseUrl(process.env.DATABASE_URL || ''));
  } catch {
    console.error('Invalid DATABASE_URL');
    process.exitCode = 1;
  }
}
