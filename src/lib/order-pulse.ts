export type ReservationTier = "starter" | "studio" | "fleet";
export type ReservationStatus = "draft" | "syncing" | "confirmed" | "failed";

export interface ReservationForm {
  email: string;
  tier: ReservationTier;
  quantity: number;
  deliveryRegion: string;
  notes: string;
}

export interface ReservationTicket {
  id: string;
  email: string;
  tier: ReservationTier;
  quantity: number;
  deliveryRegion: string;
  notes: string;
  status: ReservationStatus;
  total: number;
  position: number;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface PulseLog {
  id: string;
  label: string;
  detail: string;
  status: ReservationStatus;
  createdAt: string;
}

export const ORDER_PULSE_STORAGE_KEY = "order-pulse-reservation-v1";

export const TIERS: Array<{
  key: ReservationTier;
  label: string;
  price: number;
  capacity: string;
  accent: string;
}> = [
  {
    key: "starter",
    label: "Starter crate",
    price: 48,
    capacity: "single desk kit",
    accent: "soft",
  },
  {
    key: "studio",
    label: "Studio stack",
    price: 128,
    capacity: "team launch pack",
    accent: "warm",
  },
  {
    key: "fleet",
    label: "Fleet bundle",
    price: 312,
    capacity: "multi-site rollout",
    accent: "deep",
  },
];

export const REGIONS = [
  "North America",
  "Europe",
  "Asia Pacific",
  "Remote pickup",
] as const;

export const PRODUCT_SIGNALS = [
  { label: "Static shell", value: "visible first" },
  { label: "Reserve action", value: "optimistic" },
  { label: "Sync outcome", value: "retryable" },
] as const;

export const DEFAULT_FORM: ReservationForm = {
  email: "",
  tier: "studio",
  quantity: 1,
  deliveryRegion: "North America",
  notes: "",
};

export function getTier(tier: ReservationTier) {
  return TIERS.find((item) => item.key === tier) ?? TIERS[1];
}

export function getReservationTotal(form: Pick<ReservationForm, "tier" | "quantity">): number {
  return getTier(form.tier).price * form.quantity;
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

export function makeTicket(form: ReservationForm, existingCount: number): ReservationTicket {
  const now = new Date().toISOString();

  return {
    id: `pulse-${Date.now().toString(36)}`,
    email: form.email.trim(),
    tier: form.tier,
    quantity: form.quantity,
    deliveryRegion: form.deliveryRegion,
    notes: form.notes.trim(),
    status: "syncing",
    total: getReservationTotal(form),
    position: 41 + existingCount,
    attempts: 1,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeLog(
  label: string,
  detail: string,
  status: ReservationStatus,
): PulseLog {
  return {
    id: `pulse-log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    detail,
    status,
    createdAt: new Date().toISOString(),
  };
}

export function validateReservation(form: ReservationForm): string | null {
  if (!form.email.trim()) {
    return "Email is required for the reservation receipt.";
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) {
    return "Use a valid email address.";
  }

  if (form.quantity < 1 || form.quantity > 9) {
    return "Quantity must stay between 1 and 9.";
  }

  return null;
}

export function formatTime(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

export async function simulateReservationSync(shouldFail: boolean) {
  await new Promise((resolve) => setTimeout(resolve, 920));

  if (shouldFail) {
    throw new Error("Reservation sync failed in demo mode. The local receipt stayed visible.");
  }

  return {
    syncedAt: new Date().toISOString(),
  };
}

export function saveTickets(tickets: ReservationTicket[]) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(ORDER_PULSE_STORAGE_KEY, JSON.stringify(tickets));
}

export function loadTickets(): ReservationTicket[] {
  if (typeof window === "undefined") {
    return [];
  }

  const raw = window.localStorage.getItem(ORDER_PULSE_STORAGE_KEY);

  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw) as ReservationTicket[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
