import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeDatabaseUrl } from './terminum-url.mjs';

test('normalizes the attached socket URL without decoding credentials or the query', () => {
  assert.equal(
    normalizeDatabaseUrl('postgresql://app:p%40ss@/bookings?host=/cloudsql/local:test:pg'),
    'postgresql://app:p%40ss@localhost/bookings?host=/cloudsql/local:test:pg',
  );
});

test('leaves an ordinary PostgreSQL URL intact', () => {
  const url = 'postgres://app:local-test@db.internal:5432/bookings?sslmode=require';
  assert.equal(normalizeDatabaseUrl(url), url);
});

test('rejects a non-PostgreSQL URL', () => {
  assert.throws(() => normalizeDatabaseUrl('https://example.test'));
});
