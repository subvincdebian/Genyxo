import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckoutPage } from "@/pages/checkout";

export const metadata: Metadata = {
  title: "Checkout",
  description: "Choose a Genyxo credit pack and pay securely.",
  robots: { index: false, follow: false },
};

export default function Checkout() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", background: "#0a0c0b" }} />}>
      <CheckoutPage />
    </Suspense>
  );
}
