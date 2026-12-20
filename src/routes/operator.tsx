import { createFileRoute, redirect } from "@tanstack/react-router";

// Preserve old bookmarks without loading the retired bot UI or processor.
export const Route = createFileRoute("/operator")({
  beforeLoad: () => { throw redirect({ to: "/editor", replace: true }); },
});
