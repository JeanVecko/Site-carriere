import { canRelay } from "./relay";

export const API_BASE = (
  process.env.NEXT_PUBLIC_CARRIERES_API_URL ||
  (process.env.NODE_ENV === "production"
    ? "https://carrieres-rdc-api.onrender.com/api"
    : "http://localhost:10000/api")
).replace(/\/$/, "");

export type Announcement = {
  id?: number | string;
  _id?: string;
  slug?: string | null; // adresse lisible attribuée par l’API (/offre/comptable-senior)
  title: string;
  company: string;
  location: string;
  description: string;
  category?: string;
  type?: string;
  date?: string;
  created_at?: string;
  media?: AnnouncementMedia[];
  media_count?: number;
  has_cover?: boolean;
  media_version?: string; // empreinte des pièces jointes : change quand une image est remplacée
  views?: number;
  apply_clicks?: number;
  saves?: number; // candidats qui ont sauvegardé l'offre (« Mes offres »)
  public_until?: string | null;
  hidden?: boolean;
  contract_type?: string;
  deadline?: string | null;
  apply_contact?: string;
  source_url?: string;
  salary?: string;
  author_email?: string;
  organization_id?: number | string | null; // espace recruteur auquel l'offre est rattachée
  report_sent_at?: string | null; // bilan final envoyé par e-mail au recruteur
  featured?: boolean; // offre « à la une » aujourd'hui (en tête des listes, badge doré)
  featured_from?: string | null;
  featured_until?: string | null; // dernier jour à la une (inclus)
  featured_request_days?: number | null; // demande du recruteur en attente de paiement
  verified?: boolean; // organisation vérifiée (badge « Vérifiée »)
  open_reports?: number; // signalements de visiteurs non traités (admin)
  company_slug?: string | null; // page publique de l'entreprise (/entreprises/[slug]), si sa fiche est publiée
  filled_at?: string | null; // poste déclaré pourvu par le recruteur (offre retirée du site)
  extension_request_days?: number | null; // prolongation demandée par le recruteur, à valider
  featured_requested_at?: string | null;
  organization_name?: string;
  on_site_apply?: boolean; // entreprise partenaire : candidature directement sur le site (formulaire + CV)
};

// Espace recruteur ouvert par l'administrateur (société + contact).
// Fiche d'une entreprise (page /entreprises/[slug]).
export type CompanyProfile = { description: string; sector: string; city: string; website: string };
export type CompanySummary = {
  slug: string;
  name: string;
  sector: string | null;
  city: string | null;
  verified: boolean;
  has_logo: boolean;
  logo_version: string | null;
  open_offers: number;
};
export type Company = CompanyProfile & {
  slug: string;
  name: string;
  verified: boolean;
  has_logo: boolean;
  logo_version: string | null;
  created_at: string;
  total_offers: number;
  first_offer_at: string | null;
  offers: Announcement[];
};
export const companyHref = (slug: string) => `/entreprises/${slug}`;
// Logo servi par le site (/logos/…), gardé en cache : l'adresse change avec le logo.
export const companyLogoUrl = (company: { slug: string; logo_version: string | null }) =>
  `/logos/${encodeURIComponent(company.slug)}${company.logo_version ? `?v=${company.logo_version}` : ""}`;

// Offre préparée par un recruteur, publiée seulement après validation par l'administrateur.
export type Submission = {
  id: number | string;
  organization_id: number | string;
  organization_name: string;
  verified: boolean;
  submitter_email: string;
  status: "pending" | "publishing" | "published" | "rejected";
  reject_reason: string;
  announcement_id: number | string | null;
  created_at: string;
  decided_at: string | null;
  title: string;
  category: string;
  company: string;
  location: string;
  description: string;
  contract_type: string;
  deadline: string | null;
  apply_contact: string;
  salary: string;
  media: Array<{ name: string; type: string }>;
  media_count: number;
};

// Demande de prolongation d'une offre par son recruteur (appliquée après validation de l'administrateur).
// Fiche d'entreprise proposée par un recruteur, à valider.
export type PendingProfile = {
  id: number | string;
  slug: string;
  name: string;
  verified: boolean;
  published: CompanyProfile | null;
  draft: CompanyProfile;
  submitted_at: string;
  submitter_email: string;
  draft_has_logo: boolean;
  logo_changed: boolean;
};

export type ExtensionRequest = {
  id: number | string;
  announcement_id: number | string;
  days: number;
  status: "pending" | "approved" | "rejected";
  reject_reason: string;
  submitter_email: string;
  created_at: string;
  decided_at: string | null;
  new_deadline: string | null;
  title: string;
  company: string;
  views: number;
  apply_clicks: number;
  deadline: string | null;
  organization_name: string;
  verified: boolean;
};

export type Recruiter = {
  id: number | string;
  name: string;
  slug?: string;
  has_profile?: boolean; // page entreprise publiée
  profile_pending?: boolean; // fiche proposée par le recruteur, à valider
  account_status: string;
  auto_reports?: boolean; // bilan envoyé automatiquement le lendemain de la date limite
  verified_at?: string | null; // organisation vérifiée par l'administrateur
  verification_note?: string;
  created_at: string;
  user_id?: number | string | null;
  email?: string | null;
  contact?: string;
  activated_at?: string | null;
  last_login_at?: string | null;
  offers: number;
  views: number;
  applies: number;
  applications_enabled?: boolean; // candidatures reçues sur le site, dans l'espace recruteur
  applications?: number; // candidatures reçues (chiffre seulement)
  recommended?: number; // dont candidats recommandés par Carrières RDC
};

// Candidature reçue sur le site (espace recruteur). Le CV se télécharge à part, avec le jeton du recruteur.
export type ApplicationStatus = "nouvelle" | "preselectionnee" | "entretien" | "retenue" | "non_retenue";
export const APPLICATION_STATUSES: Array<{ value: ApplicationStatus; label: string }> = [
  { value: "nouvelle", label: "Nouvelle" },
  { value: "preselectionnee", label: "Présélectionnée" },
  { value: "entretien", label: "Entretien" },
  { value: "retenue", label: "Retenue" },
  { value: "non_retenue", label: "Non retenue" },
];
export type JobApplication = {
  id: number | string;
  announcement_id: number | string;
  offer_title: string;
  source: "candidat" | "carrieres";
  full_name: string;
  email: string;
  phone: string;
  message: string;
  recommendation: string;
  cv_name: string;
  cv_size: number;
  has_cv: boolean;
  status: ApplicationStatus;
  recruiter_note: string;
  seen_at: string | null;
  updated_at: string | null;
  created_at: string;
  education_level: number | null; // niveau d'études déclaré (années après le Diplôme d'État)
  experience_years: number | null; // années d'expérience déclarées
  match_score: number | null; // score du tri automatique (null : CV non lisible, à lire soi-même)
  match_details: MatchDetail[] | null;
  text_extracted: boolean;
  last_message_kind?: MessageKind | null; // dernier message envoyé au candidat depuis l'espace
  last_message_at?: string | null;
};

// Messages prêts aux candidats ; « status » : statut que prend la candidature à l'envoi.
export type MessageKind = "entretien" | "preselection" | "retenue" | "refus" | "autre";
export const MESSAGE_KINDS: Array<{ value: MessageKind; label: string; status: string }> = [
  { value: "entretien", label: "Invitation à un entretien", status: "Entretien" },
  { value: "preselection", label: "Candidature présélectionnée", status: "Présélectionnée" },
  { value: "retenue", label: "Candidature retenue", status: "Retenue" },
  { value: "refus", label: "Réponse négative", status: "Non retenue" },
  { value: "autre", label: "Message libre", status: "" },
];

// Tri automatique des candidatures : critères de l'offre et détail du score.
export type MatchDetail = { label: string; ok: true | false | "partial" | null; required?: boolean };
export type MatchCriterion =
  | { type: "education"; value: number; required: boolean }
  | { type: "experience"; value: number; required: boolean }
  | { type: "skill" | "language"; value: string; required: boolean };
export const EDUCATION_LEVELS = [
  { value: 0, label: "Diplôme d’État (D6)" },
  { value: 3, label: "Graduat ou Licence LMD (Bac+3)" },
  { value: 5, label: "Licence ancien système ou Master (Bac+5)" },
  { value: 8, label: "Doctorat" },
];
export const educationLabel = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : EDUCATION_LEVELS.find((level) => level.value === value)?.label || `Bac+${value}`;
// Groupes du tri : 95 %, 85 %, 75 %, 70 %, les autres, puis les CV que la machine ne peut pas lire.
export const MATCH_GROUPS = [
  { id: "95", label: "95 % et plus", min: 95 },
  { id: "85", label: "De 85 à 94 %", min: 85 },
  { id: "75", label: "De 75 à 84 %", min: 75 },
  { id: "70", label: "De 70 à 74 %", min: 70 },
  { id: "autres", label: "Les autres (moins de 70 %)", min: 0 },
  { id: "illisible", label: "CV à lire vous-même (score non calculable)", min: -1 },
] as const;
export function matchGroup(score: number | null | undefined): (typeof MATCH_GROUPS)[number]["id"] {
  if (score === null || score === undefined) return "illisible";
  return MATCH_GROUPS.find((group) => group.min >= 0 && score >= group.min)?.id || "autres";
}

export type AnnouncementMedia = {
  name: string;
  type: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  dataUrl: string;
};

export type ContactMessage = {
  name: string;
  email: string;
  subject: string;
  message: string;
  id?: number | string;
  date?: string;
  created_at?: string;
  reply?: string | null; // réponse envoyée par e-mail depuis le panneau admin
  replied_at?: string | null;
  read_at?: string | null; // message ouvert dans le panneau admin
};

// Adresse d'une pièce jointe (index) ou de la vignette ("cover"). Le « ?v= » change quand l'image est remplacée :
// sans lui, le navigateur réafficherait l'ancienne image gardée en cache (jusqu'à 24 h).
export function mediaUrl(item: Pick<Announcement, "id" | "media" | "media_version">, file: number | "cover"): string {
  let version = item.media_version || "";
  if (!version && item.media?.length) {
    let hash = 0;
    for (const entry of item.media) {
      const data = entry.dataUrl || "";
      hash = (hash * 31 + data.length) >>> 0;
      for (let i = 0; i < data.length; i += 997) hash = (hash * 31 + data.charCodeAt(i)) >>> 0;
    }
    version = hash.toString(36);
  }
  // Servie par le site (/fichiers/…), qui la garde en cache : l'API et la base ne sont sollicitées qu'une fois par version.
  return `/fichiers/${item.id}/${file}${version ? `?v=${version}` : ""}`;
}

// Session du recruteur : gardée dans le navigateur (tous les onglets) pendant 30 jours au plus.
export const RECRUITER_TOKEN_KEY = "carrieres-recruteur-token";
export function recruiterHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  let token: string | null = null;
  try {
    token = localStorage.getItem(RECRUITER_TOKEN_KEY);
  } catch {
    token = null;
  }
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function adminHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const token = sessionStorage.getItem("carrieres-admin-token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// Connexion mobile instable ou serveur qui redémarre : nouvel essai après 2 s, puis après 5 s.
const RETRY_DELAYS = [2000, 5000];

// Vrai dès qu'un envoi a réussi par le site alors que l'API était injoignable : on ne retente plus l'adresse directe.
let useRelay = false;

// L'API est-elle joignable directement ? Sinon, l'envoi raté n'a pas pu lui parvenir : le refaire ne crée pas de doublon.
async function apiReachable(): Promise<boolean> {
  try {
    await fetch(`${API_BASE}/health`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    return true;
  } catch {
    return false;
  }
}

// `retry` : à activer seulement pour un envoi sans risque de doublon. Les lectures (GET) sont toujours réessayées.
export async function apiRequest<T = unknown>(
  path: string,
  { retry, ...options }: RequestInit & { retry?: boolean } = {}
): Promise<T> {
  const canRetry =
    typeof window !== "undefined" && (retry ?? (options.method || "GET").toUpperCase() === "GET");
  const relayable = typeof window !== "undefined" && canRelay(options.method || "GET", path);
  let viaRelay = relayable && useRelay;
  let response: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await fetch(viaRelay ? `/api/relais${path}` : `${API_BASE}${path}`, {
        ...options,
        headers: { "Content-Type": "application/json", ...(options.headers || {}) },
        // Réseau qui bloque sans répondre : on n'attend pas plus de 15 s avant de passer par le site.
        ...(relayable && canRetry && !viaRelay && !options.signal ? { signal: AbortSignal.timeout(15000) } : {}),
      });
      if (viaRelay) useRelay = true;
      break;
    } catch {
      if (relayable && !viaRelay && !options.signal?.aborted && (canRetry || !(await apiReachable()))) {
        viaRelay = true;
        continue;
      }
      if (canRetry && !options.signal?.aborted && attempt < RETRY_DELAYS.length) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[attempt]));
        continue;
      }
      throw new Error(
        "La connexion a échoué. Vérifiez votre connexion Internet, puis réessayez dans une minute."
      );
    }
  }

  const contentType = response.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  let data: unknown = null;
  if (response.status !== 204 && isJson) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const serverError = (data as { error?: string } | null)?.error;
    if (serverError) throw new Error(serverError);
    // Réponse HTML (404 Next.js / Express) au lieu de JSON : API pas à jour ou mauvaise URL
    if (!isJson)
      throw new Error(
        `L'API ne répond pas correctement (${response.status}). Vérifiez que la version déployée de l'API est à jour.`
      );
    throw new Error(`Erreur serveur (${response.status}). Veuillez réessayer plus tard.`);
  }
  return data as T;
}

export function escapeHtml(value: unknown): string {
  return String(value).replace(
    /[&<>'"]/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#39;",
        '"': "&quot;",
      })[character] || character
  );
}

export function categoryFor(item: Announcement): string {
  return (
    item.category ||
    (item.type === "Emploi" ? "Offre d’emploi" : item.type === "Appel d’offre" ? "Appel d’offre" : "Annonce")
  );
}

// Coordonnées affichées dans le pied de page (le téléphone n'apparaît que s'il est renseigné).
export const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "carrieresrdc@gmail.com";
export const CONTACT_PHONE = process.env.NEXT_PUBLIC_CONTACT_PHONE || "+243 898 887 099";

// Réseaux où les offres sont aussi publiées (à renseigner dans les variables d'environnement).
// Un réseau sans lien (chaîne vide) n'est pas affiché.
export const TIKTOK_URL = process.env.NEXT_PUBLIC_TIKTOK_URL || "https://www.tiktok.com/@carrieresrdc";
export const FACEBOOK_URL = process.env.NEXT_PUBLIC_FACEBOOK_URL || "https://web.facebook.com/people/Carri%C3%A8res-RDC/61595124292252/";
export const LINKEDIN_URL = process.env.NEXT_PUBLIC_LINKEDIN_URL || "https://www.linkedin.com/company/carri%C3%A8res-rdc/";
export const WHATSAPP_CHANNEL_URL =
  process.env.NEXT_PUBLIC_WHATSAPP_CHANNEL_URL || "https://whatsapp.com/channel/0029VbC3FGn7z4kbQ6ZEck0Q";

// Tarifs de la mise « à la une » (paiement hors du site, par Mobile Money ou virement).
export const FEATURED_PLANS = [
  { days: 7, price: 10 },
  { days: 14, price: 18 },
  { days: 30, price: 30 },
];

export const CONTRACT_TYPES =["CDI", "CDD", "Stage", "Consultance", "Temps partiel", "Intérim", "Bénévolat", "Autre"];
// Pour une annonce (formation, événement…), le champ « type » décrit la nature de l'annonce, pas un contrat.
export const ANNOUNCE_TYPES = ["Formation", "Séminaire / Conférence", "Événement", "Bourse d’études", "Concours", "Avis / Communiqué", "Autre"];

// Bloc « Carrières RDC en chiffres » : seuls les chiffres que l'administrateur a choisi de montrer sont présents.
export type PublicStats = { enabled: boolean; views?: number; applies?: number; offers?: number; cities?: number };
export type PublicStatsSettings = { enabled: boolean; views: boolean; applies: boolean; offers: boolean; cities: boolean };

// Page /formations : les annonces de type « Formation » et « Séminaire / Conférence ».
export const TRAINING_TYPES = ["Formation", "Séminaire / Conférence"];
export const isTraining = (item: Announcement) => item.category === "Annonce" && TRAINING_TYPES.includes(item.contract_type || "");

// Vocabulaire propre à chaque catégorie (formulaire d'administration et page publique) :
// une formation ou un événement ne se « postule » pas et n'a pas de « salaire ».
export type CategoryTerms = {
  typeLabel: string;
  types: string[];
  priceLabel: string;
  pricePlaceholder: string;
  deadlineLabel: string;
  orgLabel: string;
  titlePlaceholder: string;
  descriptionLabel: string;
  descriptionHeading: string;
  contactLegend: string;
  contactLabel: string;
  contactPlaceholder: string;
  action: string; // bouton principal
  actionPhrase: string; // « pour postuler »
  actionSub: string;
  noContact: string;
  noun: string; // « offre », « annonce »…
  similarTitle: string;
  applyText: Record<"web" | "email" | "whatsapp" | "phone", string>;
};

const JOB_TERMS: CategoryTerms = {
  typeLabel: "Type de contrat",
  types: CONTRACT_TYPES,
  priceLabel: "Salaire",
  pricePlaceholder: "Ex. 800 USD / mois",
  deadlineLabel: "Date limite",
  orgLabel: "Employeur",
  titlePlaceholder: "Ex. Comptable senior",
  descriptionLabel: "Résumé de l’offre * (missions, profil, documents demandés)",
  descriptionHeading: "Description du poste",
  contactLegend: "Candidature et source",
  contactLabel: "Comment postuler",
  contactPlaceholder: "E-mail, lien ou adresse de dépôt",
  action: "Postuler",
  actionPhrase: "pour postuler",
  actionSub: "Les candidatures sont envoyées directement à l’organisation.",
  noContact: "Les modalités de candidature figurent dans la description ou le document joint.",
  noun: "offre",
  similarTitle: "Offres similaires",
  applyText: {
    web: "Accéder à la candidature",
    email: "Envoyer ma candidature par e-mail",
    whatsapp: "Postuler sur WhatsApp",
    phone: "Appeler pour postuler",
  },
};

const CATEGORY_TERMS: Record<string, CategoryTerms> = {
  "Offre d’emploi": JOB_TERMS,
  "Appel d’offre": {
    ...JOB_TERMS,
    descriptionHeading: "Description de l’appel d’offre",
    action: "Soumissionner",
    actionPhrase: "pour soumissionner",
    noun: "appel d’offres",
    similarTitle: "Appels d’offres similaires",
  },
  Annonce: {
    typeLabel: "Type d’annonce",
    types: ANNOUNCE_TYPES,
    priceLabel: "Frais de participation",
    pricePlaceholder: "Ex. 200 USD — ou Gratuit",
    deadlineLabel: "Date limite d’inscription",
    orgLabel: "Organisateur",
    titlePlaceholder: "Ex. Formation : facture normalisée et TVA en RDC",
    descriptionLabel: "Description * (programme, public concerné, dates, horaires, lieu)",
    descriptionHeading: "Description de l’annonce",
    contactLegend: "Inscription et source",
    contactLabel: "Inscription / contact",
    contactPlaceholder: "Téléphone, e-mail ou lien d’inscription",
    action: "S’inscrire",
    actionPhrase: "pour s’inscrire",
    actionSub: "Contactez directement l’organisateur pour vous inscrire ou vous renseigner.",
    noContact: "Les modalités figurent dans la description ou l’affiche jointe.",
    noun: "annonce",
    similarTitle: "Annonces similaires",
    applyText: {
      web: "S’inscrire en ligne",
      email: "Écrire à l’organisateur",
      whatsapp: "Contacter sur WhatsApp",
      phone: "Appeler l’organisateur",
    },
  },
};

export function termsFor(category?: string | null): CategoryTerms {
  return CATEGORY_TERMS[category || ""] || JOB_TERMS;
}

export function slugify(value: string): string {
  return decodeEntities(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70);
}

// Début d'adresse selon la catégorie de la publication.
export const DETAIL_BASES: Record<string, string> = {
  "Offre d’emploi": "/offre",
  Annonce: "/annonce",
  "Appel d’offre": "/appel-offre",
};

// Adresse publique d'une publication, lisible par les moteurs de recherche :
// /offre/comptable-kinshasa, /annonce/formation-…, /appel-offre/recherche-de-transporteurs-… (« -2 » si le titre existe déjà).
// Sans adresse connue (ancienne donnée), format /offre/12-titre : la page redirige alors vers l'adresse lisible.
export function detailHref(item: { id?: number | string; _id?: string; slug?: string | null; title?: string; category?: string | null }): string {
  const base = DETAIL_BASES[item.category || ""] || "/offre";
  if (item.slug) return `${base}/${encodeURIComponent(item.slug)}`;
  const id = String(item.id ?? item._id ?? "");
  const slug = item.title ? slugify(item.title) : "";
  return `${base}/${encodeURIComponent(slug ? `${id}-${slug}` : id)}`;
}

export function formatDate(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

// Date relative courte : « aujourd’hui », « hier », « il y a 3 jours »…
export function timeAgo(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (days <= 0) return "Aujourd’hui";
  if (days === 1) return "Hier";
  if (days < 7) return `Il y a ${days} jours`;
  if (days < 30) return `Il y a ${Math.floor(days / 7)} semaine${days >= 14 ? "s" : ""}`;
  return formatDate(value);
}

// Nombre de jours restants avant la date limite (négatif si dépassée), ou null sans date limite.
export function daysLeft(deadline?: string | null): number | null {
  if (!deadline) return null;
  const end = new Date(`${deadline}T23:59:59`).getTime();
  return Math.ceil((end - Date.now()) / 86_400_000) - 1;
}

// Initiale et teinte stable pour l'avatar d'un employeur.
export function companyAvatar(name?: string): { initial: string; tone: number } {
  const text = decodeEntities(name || "?").trim();
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return { initial: (text.charAt(0) || "?").toUpperCase(), tone: hash % 5 };
}

// Une offre est expirée le lendemain de sa date limite.
export function isExpired(item: { deadline?: string | null }): boolean {
  if (!item.deadline) return false;
  return new Date(`${item.deadline}T23:59:59`).getTime() < Date.now();
}

// Transforme le champ « comment postuler » en lien cliquable : un lien web (même écrit dans une phrase, ou
// commençant par « www. ») s'ouvre tel quel ; une adresse e-mail ouvre la messagerie avec l'objet pré-rempli.
// Renvoie null s'il n'y a ni lien ni e-mail (adresse de dépôt physique, par exemple).
export function applyLink(contact?: string, offerTitle?: string): string | null {
  return applyTarget(contact, offerTitle)?.href ?? null;
}

export type ApplyTarget = { href: string; kind: "web" | "email" | "whatsapp" | "phone" };

// Numéro congolais (+243 / 00243 / 0, suivi de 9 chiffres commençant par 8 ou 9) → « 243XXXXXXXXX ».
function congoPhone(text: string): string | null {
  for (const match of text.matchAll(/(?:\+|00)?[\d][\d\s.\-()]{7,}\d/g)) {
    let digits = match[0].replace(/\D/g, "");
    if (digits.startsWith("00")) digits = digits.slice(2);
    if (digits.length === 10 && digits.startsWith("0")) digits = `243${digits.slice(1)}`;
    if (digits.length === 9 && /^[89]/.test(digits)) digits = `243${digits}`;
    if (/^243[89]\d{8}$/.test(digits)) return digits;
  }
  return null;
}

// Détermine où mène le bouton « Postuler » : lien web, e-mail, WhatsApp ou appel téléphonique.
export function applyTarget(contact?: string, offerTitle?: string, category?: string | null): ApplyTarget | null {
  const isNotice = category === "Annonce";
  const value = String(contact || "").trim();
  const title = offerTitle ? decodeEntities(offerTitle) : "";
  const url = value.match(/\bhttps?:\/\/[^\s<>"']+/i)?.[0] ?? value.match(/\bwww\.[^\s<>"']+\.[a-z]{2,}[^\s<>"']*/i)?.[0];
  if (url) {
    const clean = url.replace(/[).,;:!?]+$/, "");
    const href = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    return { href, kind: /^https?:\/\/(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\//i.test(href) ? "whatsapp" : "web" };
  }
  const email = value.match(/[^\s<>()"',;:]+@[^\s<>()"',;:]+\.[a-z]{2,}/i)?.[0];
  if (email) {
    const subject = title ? `?subject=${encodeURIComponent(`${isNotice ? "Inscription" : "Candidature"} – ${title}`)}` : "";
    return { href: `mailto:${email}${subject}`, kind: "email" };
  }
  const phone = congoPhone(value);
  if (phone) {
    // « WhatsApp » mentionné : conversation WhatsApp avec un message pré-rempli ; sinon, appel téléphonique.
    if (/whats\s?app/i.test(value)) {
      const message = isNotice
        ? `Bonjour, je souhaite avoir des informations sur${title ? ` « ${title} »` : " votre annonce"} vue sur Carrières RDC.`
        : `Bonjour, je souhaite postuler à l’offre${title ? ` « ${title} »` : ""} vue sur Carrières RDC.`;
      return { href: `https://wa.me/${phone}?text=${encodeURIComponent(message)}`, kind: "whatsapp" };
    }
    return { href: `tel:+${phone}`, kind: "phone" };
  }
  return null;
}

// Certaines anciennes publications ont été enregistrées avec des entités HTML (&#39;, &amp;…).
export function decodeEntities(value: unknown): string {
  return String(value ?? "")
    // Lettres « stylisées » copiées depuis LinkedIn / Facebook (𝗔𝗻𝗮𝗹𝘆𝘀𝘁𝗲, 𝑇𝑒𝑥𝑡𝑒…) → lettres normales,
    // sinon elles s'affichent en carrés dans les aperçus et Google ne les lit pas comme des mots.
    .replace(/[\u{1D400}-\u{1D7FF}]/gu, (char) => char.normalize("NFKC"))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function paragraphs(value: string): string[] {
  // Les ** du gras (éditeur de description) ne doivent pas apparaître dans les résumés ni chez Google.
  return decodeEntities(value)
    .replace(/\*\*/g, "")
    .split(/\n+|(?<=;)\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}
