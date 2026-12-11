import Link from "next/link";
import { TRIAL_DAYS } from "@kims-planner/core";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PremiumBadge } from "./premium-badge";

/**
 * Shown instead of a Premium feature to free users (PRM-1): what the feature
 * does and how to get it. Reused by every Premium feature.
 */
export function UpgradePrompt({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  /** Extra actions, e.g. a link back to the user's event. */
  children?: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col items-start gap-4 bg-ivory p-6 sm:p-8" data-testid="upgrade-prompt">
      <PremiumBadge />
      <h2 className="font-serif text-2xl text-plum">{title}</h2>
      <p className="text-sm text-cloak">{description}</p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/pricing">Try Premium free for {TRIAL_DAYS} days</Link>
        </Button>
        {children}
      </div>
    </Card>
  );
}
