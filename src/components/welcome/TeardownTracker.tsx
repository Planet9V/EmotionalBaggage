"use client";

import { useEffect } from "react";
import { trackOnce } from "@/components/welcome/early/track";

/**
 * Emits a one-time `teardown_view` funnel event when a public build teardown page mounts.
 *
 * @param props Component props.
 * @param props.slug Public teardown slug recorded with the event.
 * @returns Null because this component only reports telemetry.
 */
export function TeardownTracker({ slug }: { slug: string }) {
  useEffect(() => {
    trackOnce(`teardown:${slug}`, "teardown_view", { slug }, "teardown-hero");
  }, [slug]);

  return null;
}
