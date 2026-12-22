// Mirrors PACKS in apps/backend/src/payment/payment.service.ts. The server
// prices the invoice from its own table; this one only shows the choice.
export interface CreditPack {
  readonly id: number;
  readonly name: string;
  readonly price: number;
  readonly credits: number;
  readonly image: string;
  readonly popular?: boolean;
}

export const CREDIT_PACKS: readonly CreditPack[] = [
  { id: 1, name: "Start AI", price: 3.99, credits: 750, image: "/images/startai.jpg" },
  { id: 2, name: "AI Explorer", price: 9.99, credits: 2000, image: "/images/aiexplorer.jpg", popular: true },
  { id: 3, name: "Pro Creator", price: 24.99, credits: 5000, image: "/images/procreatorai.jpg" },
  { id: 4, name: "AI Master", price: 49.99, credits: 10000, image: "/images/aimaster.jpg" },
  { id: 5, name: "Power Credits", price: 99.99, credits: 20000, image: "/images/unlimitedpower.jpg" },
  { id: 6, name: "Titan Credits", price: 219.99, credits: 45000, image: "/images/aititan.jpg" },
];

export const DEFAULT_PACK_ID = 2;

export function findPack(id: unknown): CreditPack | undefined {
  const value = Number(id);
  return CREDIT_PACKS.find((pack) => pack.id === value);
}
