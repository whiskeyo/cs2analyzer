/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { hydrateTutorialReplay } from "@/lib/tutorial/single-demo/hydrate";
import {
  PATH_BRANCH_MERGE_DISTANCE,
  PATH_BRANCH_MIN_SHARE,
  PATH_BRANCH_STEP_DISTANCE,
} from "@/lib/shared/constants";
import { useMatchPaths } from "./useMatchPaths";

const knobs = {
  mergeDistance: PATH_BRANCH_MERGE_DISTANCE,
  stepDistance: PATH_BRANCH_STEP_DISTANCE,
  minShare: PATH_BRANCH_MIN_SHARE,
};

describe("useMatchPaths", () => {
  it("memoizes the Overall tree until the side or player filter changes", () => {
    const replay = hydrateTutorialReplay();
    const { result, rerender } = renderHook(
      (props: { selected: number | null }) =>
        useMatchPaths({
          replay,
          selected: props.selected,
          enabled: true,
          ...knobs,
        }),
      { initialProps: { selected: null as number | null } },
    );

    const first = result.current.overlay;
    expect(first?.branches[0]?.label).toBe("100% (10/10)");
    rerender({ selected: null });
    expect(result.current.overlay).toBe(first);

    act(() => {
      result.current.setSide("T");
    });
    expect(result.current.side).toBe("T");
    expect(result.current.overlay).not.toBe(first);
    expect(result.current.overlay?.trails.length).toBe(10);

    rerender({ selected: 0 });
    expect(result.current.overlay?.trails.length).toBe(2);
  });

  it("returns no overlay when disabled", () => {
    const { result } = renderHook(() =>
      useMatchPaths({
        replay: hydrateTutorialReplay(),
        selected: null,
        enabled: false,
        ...knobs,
      }),
    );
    expect(result.current.overlay).toBeNull();
  });
});
