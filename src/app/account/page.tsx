import type { Metadata } from "next";
import { BillingCard } from "./BillingCard";
import { ChangePassword } from "./ChangePassword";

export const metadata: Metadata = { title: "Account · Shipwright" };

export default function Page() {
  return (
    <>
      <ChangePassword />
      <BillingCard />
    </>
  );
}
