// Suivi des partenaires et des conventions (admin → Partenaires). Rien de tout cela n'est public.

export type PartnerStage = "prospect" | "contacte" | "discussion" | "signe" | "refus";
export type PartnerCurrency = "USD" | "CDF";
export type PartnerBilling = "mensuel" | "trimestriel" | "semestriel" | "annuel" | "unique";

export type Partner = {
  id: number;
  name: string;
  organization_id: number | null;
  organization_name?: string | null;
  stage: PartnerStage;
  contact_name: string;
  contact_role: string;
  phone: string;
  email: string;
  next_action: string;
  next_action_on: string | null;
  formula: string;
  amount: number | null;
  currency: PartnerCurrency;
  billing: PartnerBilling;
  starts_on: string | null;
  ends_on: string | null;
  created_at: string;
  updated_at: string;
  offers?: number;
  views?: number;
  applies?: number;
  last_note?: string | null;
  last_note_at?: string | null;
};
export type PartnerNote = { id: number; body: string; created_at: string };
export type PartnerDetail = Partner & { notes: PartnerNote[] };

export type PartnerReport = {
  partner: Partner;
  from: string;
  to: string;
  totals: { published: number; offers: number; views: number; applies: number };
  offers: Array<{ id: number; slug: string | null; title: string; location: string; created_at: string; deadline: string | null; views: number; applies: number }>;
};

export const PARTNER_STAGES: Array<{ id: PartnerStage; label: string }> = [
  { id: "prospect", label: "Prospect" },
  { id: "contacte", label: "Contacté" },
  { id: "discussion", label: "En discussion" },
  { id: "signe", label: "Convention signée" },
  { id: "refus", label: "Refus" },
];
export const stageLabel = (stage: PartnerStage) => PARTNER_STAGES.find((item) => item.id === stage)?.label || stage;

export const PARTNER_BILLING: Array<{ id: PartnerBilling; label: string; per: string }> = [
  { id: "mensuel", label: "Mensuel", per: "par mois" },
  { id: "trimestriel", label: "Trimestriel", per: "par trimestre" },
  { id: "semestriel", label: "Semestriel", per: "par semestre" },
  { id: "annuel", label: "Annuel", per: "par an" },
  { id: "unique", label: "Paiement unique", per: "" },
];
export const billingPer = (billing: PartnerBilling) => PARTNER_BILLING.find((item) => item.id === billing)?.per || "";

// Date d'entrée en vigueur des conventions : la publication est offerte jusqu'au 31 décembre 2026.
export const CONVENTION_START = "2027-01-01";

export function formatMoney(amount: number | null | undefined, currency: PartnerCurrency = "USD") {
  if (amount === null || amount === undefined) return "";
  const value = amount.toLocaleString("fr-FR", { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return currency === "USD" ? `${value} $` : `${value} FC`;
}

// Jour au format AAAA-MM-JJ, à l'heure de Kinshasa.
export function todayKinshasa(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Kinshasa" });
}
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export type PartnerReminder = { partner: Partner; kind: "action" | "expiry"; day: string; late: number; text: string };

// Relances prévues aujourd'hui ou en retard, et conventions qui se terminent dans les 30 jours.
export function partnerReminders(partners: Partner[], today = todayKinshasa()): PartnerReminder[] {
  const items: PartnerReminder[] = [];
  for (const partner of partners) {
    if (partner.next_action_on && partner.stage !== "refus" && partner.next_action_on <= today) {
      items.push({ partner, kind: "action", day: partner.next_action_on, late: daysBetween(partner.next_action_on, today), text: partner.next_action || "Relance prévue" });
    }
    if (partner.stage === "signe" && partner.ends_on) {
      const left = daysBetween(today, partner.ends_on);
      if (left >= 0 && left <= 30) items.push({ partner, kind: "expiry", day: partner.ends_on, late: -left, text: left === 0 ? "La convention se termine aujourd’hui" : `La convention se termine dans ${left} jour${left > 1 ? "s" : ""}` });
    }
  }
  return items.sort((a, b) => a.day.localeCompare(b.day));
}

export type PartnerDocKind = "bilan" | "proposition" | "facture";
export const partnerDocHref = (id: number, doc: PartnerDocKind) => `/admin/partenaire?id=${id}&doc=${doc}`;
