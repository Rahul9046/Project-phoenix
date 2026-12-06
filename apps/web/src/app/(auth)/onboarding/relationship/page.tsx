import type { Metadata } from "next";

import { readExpandedEligibility } from "@/features/auth/expanded-eligibility";
import { RelationshipScreen } from "@/features/auth/screens/RelationshipScreen";

export const metadata: Metadata = {
  title: "Your chapter",
  robots: { index: false, follow: false },
};

/*
 * The switch is read on the server and handed down, rather than fetched by the
 * screen.
 *
 * The screen is a client component behind `useAuthGuard`, so a fetch there
 * would land after the first paint -- and a fourth option appearing a moment
 * after the other three, on the one screen where the choice is consequential,
 * is a worse experience than a slightly later render. It also keeps
 * `expanded_eligibility_active()` on the server, where a failure can fail
 * closed quietly.
 */
export default async function RelationshipPage() {
  const expansionActive = await readExpandedEligibility();
  return <RelationshipScreen expansionActive={expansionActive} />;
}
