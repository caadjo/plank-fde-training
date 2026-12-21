/** Idempotent startup schema, shared by PostgreSQL and PGlite. */
export const schema = [
  `CREATE TABLE IF NOT EXISTS requests (
    sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    id uuid PRIMARY KEY,
    title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 120),
    details text NOT NULL DEFAULT '' CHECK (length(details) <= 5000),
    team text NOT NULL CHECK (team IN ('operations', 'finance', 'support')),
    priority text NOT NULL CHECK (priority IN ('low', 'medium', 'high')),
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'in_progress', 'completed')),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS requests_created_idx ON requests (created_at DESC, sequence DESC)`,
  `CREATE INDEX IF NOT EXISTS requests_filters_idx ON requests (team, status)`,
  `CREATE TABLE IF NOT EXISTS notes (
    id uuid PRIMARY KEY,
    body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS memories (
    visitor text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('preference', 'entity', 'case')),
    text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (visitor, text)
  )`,
] as const;
