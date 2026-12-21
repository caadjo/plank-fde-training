import {
  categoryQuerySchema,
  recentRequestSchema,
  requestDetailsSchema,
  requestSummarySchema,
  type RequestSummary,
} from "./request-summary-model";
import { randomUUID } from "node:crypto";
import { io } from "next/cache";
import { z } from "zod";
import { query, type Row } from "./db";
import {
  requestInputSchema,
  workRequestSchema,
  type WorkRequest,
} from "./request-model";
import { requestFiltersSchema, type RequestFilters } from "./requests/filters";

function parseRow(row: Row): WorkRequest {
  return workRequestSchema.parse({
    id: row.id,
    title: row.title,
    details: row.details,
    team: row.team,
    priority: row.priority,
    status: row.status,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : row.created_at,
  });
}

export async function createRequest(input: unknown): Promise<WorkRequest> {
  const data = requestInputSchema.parse(input);
  await io();
  const rows = await query(
    `INSERT INTO requests (id, title, details, team, priority, status)
     VALUES ($1, $2, $3, $4, $5, 'new') RETURNING *`,
    [randomUUID(), data.title, data.details, data.team, data.priority],
  );
  return parseRow(rows[0]);
}

export async function listRequests(
  filters: RequestFilters = {},
): Promise<WorkRequest[]> {
  const { team, status } = requestFiltersSchema.parse(filters);
  await io();
  return (
    await query(
      `SELECT * FROM requests
     WHERE ($1::text IS NULL OR team = $1) AND ($2::text IS NULL OR status = $2)
     ORDER BY created_at DESC, sequence DESC`,
      [team ?? null, status ?? null],
    )
  ).map(parseRow);
}

export async function getRequest(id: string): Promise<WorkRequest | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  await io();
  const rows = await query("SELECT * FROM requests WHERE id = $1", [id]);
  return rows[0] ? parseRow(rows[0]) : undefined;
}

export async function updateRequestStatus(
  id: unknown,
  status: unknown,
): Promise<WorkRequest | null> {
  const data = workRequestSchema
    .pick({ id: true, status: true })
    .parse({ id, status });
  await io();
  const rows = await query(
    "UPDATE requests SET status = $2 WHERE id = $1 RETURNING *",
    [data.id, data.status],
  );
  return rows[0] ? parseRow(rows[0]) : null;
}

export const updateRequest = updateRequestStatus;

/** Same shared request scope as listRequests; no private details are selected. */
export async function requestSummary(): Promise<RequestSummary> {
  await io();
  const rows = await query(`WITH counts AS (
      SELECT count(*)::int AS total,
      count(*) FILTER (WHERE status = 'new')::int AS new,
      count(*) FILTER (WHERE status = 'in_progress')::int AS in_progress,
      count(*) FILTER (WHERE status = 'completed')::int AS completed,
      count(*) FILTER (WHERE team = 'operations')::int AS operations,
      count(*) FILTER (WHERE team = 'finance')::int AS finance,
      count(*) FILTER (WHERE team = 'support')::int AS support,
      count(*) FILTER (WHERE priority = 'low')::int AS low,
      count(*) FILTER (WHERE priority = 'medium')::int AS medium,
      count(*) FILTER (WHERE priority = 'high')::int AS high
      FROM requests
    ), latest AS (
      SELECT id, title, team, priority, status, created_at, sequence FROM requests
      ORDER BY created_at DESC, sequence DESC LIMIT 10
    )
    SELECT counts.*, latest.* FROM counts LEFT JOIN latest ON TRUE
    ORDER BY latest.created_at DESC, latest.sequence DESC`);
  const c = rows[0];
  return requestSummarySchema.parse({
    total: c.total,
    byStatus: {
      new: c.new,
      in_progress: c.in_progress,
      completed: c.completed,
    },
    byTeam: {
      operations: c.operations,
      finance: c.finance,
      support: c.support,
    },
    byPriority: { low: c.low, medium: c.medium, high: c.high },
    latest: rows.filter((row) => row.id !== null).map(parseRecentRow),
  });
}

function parseRecentRow(row: Row) {
  return recentRequestSchema.parse({
    id: row.id,
    title: row.title,
    team: row.team,
    priority: row.priority,
    status: row.status,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : row.created_at,
  });
}

export async function requestCategory(input: unknown) {
  const { group, category } = categoryQuerySchema.parse(input);
  await io();
  const predicate =
    "WHERE ($1 = 'team' AND team = $2) OR ($1 = 'status' AND status = $2) OR ($1 = 'priority' AND priority = $2)";
  const rows = await query(
    `WITH scoped AS (
      SELECT id, title, team, priority, status, created_at, sequence FROM requests ${predicate}
    ), counts AS (
      SELECT count(*)::int AS total FROM scoped
    ), latest AS (
      SELECT * FROM scoped ORDER BY created_at DESC, sequence DESC LIMIT 10
    )
    SELECT counts.*, latest.* FROM counts LEFT JOIN latest ON TRUE
    ORDER BY latest.created_at DESC, latest.sequence DESC`,
    [group, category],
  );
  return requestDetailsSchema.parse({
    total: rows[0].total,
    latest: rows.filter((row) => row.id !== null).map(parseRecentRow),
  });
}
