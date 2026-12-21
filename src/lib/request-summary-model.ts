import { z } from "zod";
import {
  workRequestSchema,
  requestStatuses,
  requestTeams,
  requestPriorities,
} from "./request-model";

export const requestGroups = ["team", "status", "priority"] as const;
export const requestGroupSchema = z.enum(requestGroups);
export type RequestGroup = z.infer<typeof requestGroupSchema>;
export const recentRequestSchema = workRequestSchema.omit({ details: true });
export type RecentRequest = z.infer<typeof recentRequestSchema>;
const count = z.number().int().nonnegative();
export const requestSummarySchema = z.strictObject({
  total: count,
  byStatus: z.record(z.enum(requestStatuses), count),
  byTeam: z.record(z.enum(requestTeams), count),
  byPriority: z.record(z.enum(requestPriorities), count),
  latest: z.array(recentRequestSchema).max(10),
});
export type RequestSummary = z.infer<typeof requestSummarySchema>;
export const groupCategories = {
  team: requestTeams,
  status: requestStatuses,
  priority: requestPriorities,
};
export const categoryQuerySchema = z
  .strictObject({
    group: requestGroupSchema,
    category: z.string(),
  })
  .refine(({ group, category }) =>
    (groupCategories[group] as readonly string[]).includes(category),
  );

export const requestDetailsSchema = z.strictObject({
  total: count,
  latest: z.array(recentRequestSchema).max(10),
});
