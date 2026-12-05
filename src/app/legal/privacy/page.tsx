import { LegalPageShell } from "@/components/legal/LegalPageShell";
import { publicPageMetadata } from "@/components/welcome/meta";
import { getLegalPolicy } from "@/lib/legal/policies";

const policy = getLegalPolicy("privacy");

/**
 * Generates request-aware metadata for the Shipwright Privacy Policy page.
 *
 * @returns Next.js page metadata with canonical path `/legal/privacy`.
 */
export const generateMetadata = () =>
  publicPageMetadata({
    title: `${policy.title} · Shipwright`,
    description: policy.description,
    path: policy.path,
  });

/**
 * Public Server Component rendering Shipwright's Privacy Policy (`/legal/privacy`).
 *
 * @returns Rendered legal page shell for Privacy Policy.
 */
export default function PrivacyPage() {
  return <LegalPageShell policy={policy} />;
}
