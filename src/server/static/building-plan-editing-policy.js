import { normalizeBuildingPlanEditingPolicy } from 'form0-core/building-plan';

/**
 * Where the CLI's building plan editing differs from core's defaults. The CLI copies custom
 * answers to split pieces without asking, as web and mobile do (2026-12-09); core sessions still
 * start with copying off, and the CLI Settings can turn it off again.
 */
export const CLI_BUILDING_PLAN_EDITING_DEFAULTS = Object.freeze({
  copyCustomAnswersAutomatically: true,
});

/** The CLI's editing policy: its defaults under what Settings stored. Throws on invalid values. */
export function cliBuildingPlanEditingPolicy(stored = {}) {
  return normalizeBuildingPlanEditingPolicy({ ...CLI_BUILDING_PLAN_EDITING_DEFAULTS, ...stored });
}
