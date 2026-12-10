import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckoutPage } from "@/pages/checkout";

export const metadata: Metadata = {
  title: "Checkout · Genyxo",
  description: "Choose a Genyxo credit pack and pay securely.",
  robots: { index: false, follow: false },
};

export default function Checkout() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", background: "#050908" }} />}>
      <CheckoutPage />
    </Suspense>
  );
}
