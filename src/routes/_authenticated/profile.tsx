import { createFileRoute } from "@tanstack/react-router";

import { ProfilePage } from "@/components/workspace/pages/profile";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/profile")({
  head: () => pageHead("Profile and security", "Your profile and password."),
  component: ProfilePage,
});
