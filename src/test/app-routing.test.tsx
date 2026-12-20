import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { Route as TelegramRoute } from "@/routes/telegram";
import { Route as OperatorRoute } from "@/routes/operator";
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

  it("allows website editing without a sign-in route guard", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const matches = router.matchRoutes("/");
    expect(matches.at(-1)?.routeId).toBe("/");
    for (const match of matches) expect(router.routesById[match.routeId]?.options.beforeLoad).toBeUndefined();
  });

  it.each([TelegramRoute, OperatorRoute])("redirects retired bot entry points to the video editor", route => {
    const beforeLoad = route.options.beforeLoad;
    expect(typeof beforeLoad).toBe("function");
    if (!beforeLoad) throw new Error("Missing legacy redirect");
    let result: unknown;
    try { Reflect.apply(beforeLoad, undefined, []); } catch (error) { result = error; }
    expect(result).toMatchObject({ options: { to: "/editor", replace: true } });
  });
});
