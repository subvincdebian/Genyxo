/**
 * NOWPayments sends no IPN for an invoice nobody started paying, so such an
 * order would stay PENDING forever. After this long it is shown as unpaid; a
 * late "finished" IPN still credits it.
 */
export const STALE_ORDER_MS = 24 * 60 * 60 * 1000;
