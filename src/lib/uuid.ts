const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Postgres raises on a malformed uuid, so ids are checked before querying. */
export const isUuid = (value: string): boolean => UUID.test(value);
