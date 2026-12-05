import { LegalPageShell } from "@/components/legal/LegalPageShell";
import { publicPageMetadata } from "@/components/welcome/meta";
import { getLegalPolicy } from "@/lib/legal/policies";

const policy = getLegalPolicy("terms");

/**
 * Generates request-aware metadata for the Shipwright Terms of Service page.
 *
 * @returns Next.js page metadata with canonical path `/legal/terms`.
 */
export const generateMetadata = () =>
  publicPageMetadata({
    title: `${policy.title} · Shipwright`,
    description: policy.description,
    path: policy.path,
  });

/**
 * Public Server Component rendering Shipwright's Terms of Service (`/legal/terms`).
 *
 * @returns Rendered legal page shell for Terms of Service.
 */
export default function TermsPage() {
  return <LegalPageShell policy={policy} />;
}
