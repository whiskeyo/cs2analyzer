import type { PathBranch, PathSample } from "./pathBranches";
import type { HabitsTrail } from "./seriesOverlay";

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

function distToSegment(point: PathSample, a: PathSample, b: PathSample): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(point.x, point.y, a.x, a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
  return dist(point.x, point.y, a.x + t * dx, a.y + t * dy);
}

function nearestBranchDistance(point: PathSample, branches: readonly PathBranch[]): number {
  let best = Infinity;
  for (const branch of branches) {
    for (let i = 1; i < branch.points.length; i++) {
      const a = branch.points[i - 1];
      const b = branch.points[i];
      if (!a || !b) continue;
      best = Math.min(best, distToSegment(point, a, b));
    }
  }
  return best;
}

/**
 * Trail heads farther than `mergeDistance` from every visible Overall branch.
 * Rare forks below min share still draw arrows, so those runs look uncounted.
 */
export function uncoveredTrailHeads(
  trails: readonly HabitsTrail[],
  branches: readonly PathBranch[],
  mergeDistance: number,
): number {
  if (branches.length === 0) return 0;
  let hidden = 0;
  for (const trail of trails) {
    if (trail.survivedAt) continue;
    const head = trail.points.at(-1);
    if (!head) continue;
    if (nearestBranchDistance(head, branches) > mergeDistance) hidden += 1;
  }
  return hidden;
}
