import { Suspense } from "react";
import type { Metadata } from "next";
import { CheckoutPage } from "@/pages/checkout";

export const metadata: Metadata = {
  title: "Checkout",
  description: "Choose a Genyxo credit pack, see the total price and pay. Credits do not expire and work with every paid model.",
  robots: { index: false, follow: false },
};

export default function Checkout() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", background: "#0a0c0b" }} />}>
      <CheckoutPage />
    </Suspense>
  );
}
