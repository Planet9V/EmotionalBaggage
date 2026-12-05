import { NextResponse } from "next/server";
import { adminRoute } from "@/lib/admin/guard";
import { listAllSubscriptions } from "@/lib/billing/subscriptions";

/**
 * Platform-admin endpoint returning recent Stripe subscription records for Admin -> Payments.
 */
export const GET = adminRoute(
  async () => {
    const subscribers = await listAllSubscriptions(100);
    return NextResponse.json({ subscribers });
  },
  { platformAdmin: true }
);
