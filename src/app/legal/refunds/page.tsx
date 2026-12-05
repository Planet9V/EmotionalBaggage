import { LegalPageShell } from "@/components/legal/LegalPageShell";
import { publicPageMetadata } from "@/components/welcome/meta";
import { getLegalPolicy } from "@/lib/legal/policies";

const policy = getLegalPolicy("refunds");

/**
 * Generates request-aware metadata for the Shipwright Refund Policy page.
 *
 * @returns Next.js page metadata with canonical path `/legal/refunds`.
 */
export const generateMetadata = () =>
  publicPageMetadata({
    title: `${policy.title} · Shipwright`,
    description: policy.description,
    path: policy.path,
  });

/**
 * Public Server Component rendering Shipwright's Refund Policy (`/legal/refunds`).
 *
 * @returns Rendered legal page shell for Refund Policy.
 */
export default function RefundsPage() {
  return <LegalPageShell policy={policy} />;
}
