type IdentityColumn = 'npm' | 'nim' | 'id' | 'user_id';

/** Keep user-controlled identifiers outside the PostgREST filter grammar. */
export function identityFilter(...fields: ReadonlyArray<readonly [IdentityColumn, string]>): string {
  if (!fields.length || fields.some(([, value]) => !/^[A-Za-z0-9_-]{1,80}$/.test(value))) {
    throw new Error('Identitas pengguna tidak valid.');
  }
  return fields.map(([column, value]) => `${column}.eq.${value}`).join(',');
}
