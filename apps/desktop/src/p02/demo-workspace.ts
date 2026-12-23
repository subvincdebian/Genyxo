// Only the explicit fixture entry imports this module. Nothing here is a live account, file or model.
export const demoWorkspace = {
  projects: ["Storefront", "Reports"],
  models: ["Gemini 3.5 Flash-Lite", "Gemini 3.5 Flash", "Gemini 2.5 Flash"],
  files: ["March report.md", "orders.csv", "total.ts"],
  branches: ["main", "review"],
  pinned: "March sales report",
  codeTask: "Fix duplicate orders",
  person: "Francisco",
  credits: "0",
  metrics: { cpu: 58, ram: 6.4, total: 16 },
  contents: [
    "March sales report\n\nNet sales: 620 after excluding one duplicate.",
    "Order,Status,Total\nA-101,Paid,300\nA-102,Paid,120\nA-102,Paid,120\nA-103,Paid,200",
    "// Preview only\nconst unique = new Map(orders.map(order => [order.id, order]));",
  ],
};
