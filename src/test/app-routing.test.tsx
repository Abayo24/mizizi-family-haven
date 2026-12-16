import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("matches the public, auth and workspace pages", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const paths = [
      "/index",
      "/auth",
      "/dashboard",
      "/members",
      "/contributions",
      "/welfare",
      "/events",
      "/tasks",
      "/finance",
      "/governance",
      "/documents",
      "/notifications",
      "/my",
      "/settings",
      "/activity",
      "/profile",
      "/new-workspace",
      "/auth/callback",
      "/auth/update-password",
      "/privacy",
      "/terms",
      "/join/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    ];

    for (const path of paths) {
      expect(router.matchRoutes(path).at(-1)?.routeId, path).not.toBe(rootRouteId);
    }
  });
});

describe("safeRedirect", async () => {
  const { safeRedirect } = await import("@/lib/redirect");
  it("keeps in-app paths", () => {
    expect(safeRedirect("/join/abc")).toBe("/join/abc");
    expect(safeRedirect("/members?status=active")).toBe("/members?status=active");
  });
  it("rejects external, protocol-relative and auth-loop destinations", () => {
    for (const value of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "javascript:alert(1)",
      "/auth",
      "/auth/callback",
      undefined,
      42,
    ]) {
      expect(safeRedirect(value)).toBe("/dashboard");
    }
  });
});
