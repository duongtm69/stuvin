import {
  evaluateAccessControl,
  type EvaluationContext,
} from "../access-control";
import type { NavItemConfig } from "./navigation-data";

/** The same capability filtering applies to drawer, sidebar and every nested link. */
export function visibleNavigation(
  items: NavItemConfig[],
  context: EvaluationContext,
  activeApps: Record<string, boolean>,
  onboardingRemainingCount?: number,
): NavItemConfig[] {
  return items.flatMap((item) => {
    if (item.id === "onboarding" && onboardingRemainingCount === 0) return [];
    if (item.appId && activeApps[item.appId] !== true) return [];
    if (!evaluateAccessControl(item, context).accessible) return [];
    return [
      {
        ...item,
        ...(item.id === "onboarding"
          ? {
              badge:
                typeof onboardingRemainingCount === "number" &&
                onboardingRemainingCount > 0
                  ? {
                      type: "count" as const,
                      value: onboardingRemainingCount,
                      variant: "primary" as const,
                    }
                  : undefined,
            }
          : {}),
        ...(item.children
          ? {
              children: visibleNavigation(
                item.children,
                context,
                activeApps,
                onboardingRemainingCount,
              ),
            }
          : {}),
      },
    ];
  });
}
