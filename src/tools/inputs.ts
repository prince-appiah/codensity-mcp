import { z } from "zod";

const SLUG_PATTERN = /^[a-z0-9-]+$/;
const FEATURE_KEY_PATTERN = /^[a-z0-9-_]+$/;

export const workspaceSlug = z.string().regex(SLUG_PATTERN).max(60).describe("Workspace slug, from list_workspaces");

export const projectSlug = z.string().regex(SLUG_PATTERN).max(60).describe("Project slug, from list_projects");

export const featureKey = z.string().regex(FEATURE_KEY_PATTERN).max(100).describe("Feature key, from list_features");

export const days = z.number().int().min(1).max(365).default(30).describe("Number of days to look back");
