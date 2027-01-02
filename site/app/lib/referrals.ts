// Demandes des recruteurs et commissions des partenaires (admin → Demandes). Montants en centimes de dollar.
export type RequestStatus = "pending" | "validated" | "invoiced" | "refused";
export type CommissionStatus = "aucune" | "calculee" | "a_regler" | "reglee" | "annulee" | "a_deduire";
export type RecruiterPlan = "publication" | "abonnement";

export type RecruiterPayment = {
  id: number | string;
  kind: RecruiterPlan;
  month_index: number | null;
  amount: number;
  taxes: number;
  fees: number;
  refunded: number;
  rate: number;
  commission: number;
  settled: number;
  status: CommissionStatus;
  paid_on: string;
  settled_on: string | null;
  reference: string;
};
export type RecruiterRequest = {
  id: number | string;
  source: string;
  partner_name: string;
  first_click_at: string | null;
  company: string;
  contact_name: string;
  email: string;
  phone: string;
  job_title: string;
  details: string;
  plan: RecruiterPlan;
  status: RequestStatus;
  attributed: boolean;
  decision_note: string;
  created_at: string;
  known: string[];
  payments: RecruiterPayment[];
};
export type ReferralStatement = {
  source: string;
  partner: string;
  from: string;
  to: string;
  clicks: number;
  received: number;
  attributed: number;
  publications: number;
  months: number;
  commission: number;
  due: number;
  open: number;
  to_approve: number;
  settled: number;
};

// Page privée du partenaire (/suivi-partenaire) : aucune coordonnée, aucune référence de paiement.
export type PartnerCompany = {
  name: string;
  plan: RecruiterPlan;
  registered_at: string;
  status: "pending" | "validated" | "paid" | "excluded";
  commission: number;
  payments: { kind: RecruiterPlan; month_index: number | null; paid_on: string; base: number; rate: number; commission: number; status: CommissionStatus }[];
};
export type PartnerOverview = { partner: string; clicks: number; companies: PartnerCompany[]; commission: number; settled: number; due: number };
export type PartnerAccess = { active: boolean; created_at: string | null; url?: string };

export const MIN_SETTLEMENT = 2000; // solde inférieur à 20 USD : reporté au relevé suivant
export const PLAN_LABELS: Record<RecruiterPlan, string> = { publication: "Une publication", abonnement: "Abonnement mensuel" };
export const COMMISSION_LABELS: Record<CommissionStatus, string> = {
  aucune: "Sans commission",
  calculee: "Commission calculée",
  a_regler: "Commission à régler",
  reglee: "Commission réglée",
  annulee: "Commission annulée",
  a_deduire: "À déduire du prochain relevé",
};
export function requestLabel(request: RecruiterRequest): string {
  if (request.payments.some((payment) => payment.refunded < payment.amount)) return "Annonce payée";
  return { pending: "En attente de validation", validated: "Employeur validé", invoiced: "En attente de paiement", refused: "Demande refusée" }[request.status];
}
export const usd = (cents: number) =>
  `${(cents / 100).toLocaleString("fr-FR", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}\u00a0$`;
