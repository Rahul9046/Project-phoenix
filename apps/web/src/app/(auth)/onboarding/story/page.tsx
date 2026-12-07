import type { Metadata } from "next";

import { StoryScreen } from "@/features/auth/screens/StoryScreen";

export const metadata: Metadata = {
  title: "In your own words",
  robots: { index: false, follow: false },
};

export default function StoryPage() {
  return <StoryScreen />;
}
