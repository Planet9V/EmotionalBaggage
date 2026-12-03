"use client";

import { useQuery } from "@tanstack/react-query";
import { HardwareStudioShell } from "@/components/hardware-studio/HardwareStudioShell";
import { Card } from "@/components/ui/Card";
import { api, useProject } from "@/lib/client";
import type { TwinscanHealthResult } from "@/lib/twinscan/client";
import type { ViewProps } from "./types";

/**
 * Shipwright Stage 3 (`03 DESIGN → Hardware Studio`) section view.
 *
 * Mounts the full 14-module TwinScan Hardware Studio natively behind Shipwright's
 * authenticated session and binds its active project to Shipwright Envelope v2 sync.
 */
export function HardwareStudioView({ project }: ViewProps) {
  const { select } = useProject();
  const health = useQuery({
    queryKey: ["twinscan-health"],
    queryFn: () => api<TwinscanHealthResult>("/api/integrations/twinscan/health"),
    retry: false,
    staleTime: 60_000,
  });

  if (health.data && !health.data.configured) {
    return (
      <Card variant="flat" className="border-dashed p-6 text-center">
        <p className="text-sm font-medium text-primary">Hardware Engine address not configured</p>
        <p className="mt-1 text-xs text-secondary">
          Configure <span className="font-mono text-primary">TWINSCAN_API_URL</span> or{" "}
          <span className="font-mono text-primary">PLANNER_URL</span> (or save it in Admin) to launch Hardware Studio.
        </p>
      </Card>
    );
  }

  return (
    <div className="dark min-h-[calc(100vh-11rem)]">
      <HardwareStudioShell
        key={project.id}
        shipwrightProjectId={project.id}
        shipwrightProjectName={project.name}
        onSelectShipwrightConcept={select}
      />
    </div>
  );
}
