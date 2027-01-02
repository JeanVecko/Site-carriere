"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "@/app/components/Link";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarClock,
  CircleCheck,
  CirclePlus,
  Eye,
  FileText,
  FileUp,
  Inbox,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  Reply,
  Search,
  Send,
  Trash2,
  TriangleAlert,
  Archive,
  CalendarPlus,
  Pencil,
  ChevronDown,
  FileBarChart,
  Building2,
  Share2,
  MailCheck,
  Star,
  ClipboardCheck,
  ClipboardPen,
  PartyPopper,
  BookOpenText,
  Handshake,
  CalendarDays,
  GraduationCap,
} from "lucide-react";
import AdminPublicStats from "./AdminPublicStats";
import {
  Announcement,
  termsFor,
  FEATURED_PLANS,
  ContactMessage,
  Recruiter,
  Submission,
  ExtensionRequest,
  PendingProfile,
  adminHeaders,
  apiRequest,
  decodeEntities,
  detailHref,
  formatDate,
  isExpired,
} from "../lib/api";
import { PublicationsChart, TopViewsChart } from "./AdminCharts";
import { ActivityChart, CategoryDonut } from "./AdminActivity";
import "../tableau-bord.css";
import AdminRecruiters from "./AdminRecruiters";
import AdminSurvey from "./AdminSurvey";
import AdminSubmissions from "./AdminSubmissions";
import AdminShareKit from "./AdminShareKit";
import AdminGreetings from "./AdminGreetings";
import AdminArticles from "./AdminArticles";
import AdminPartners from "./AdminPartners";
import AdminRequests from "./AdminRequests";
import AdminSocial, { PosterPreset, SocialToday } from "./AdminSocial";
import { AdminThemeButton } from "./ThemeToggle";
import { filesToMedia } from "../lib/media";
import { confirmDialog } from "./Dialogs";
import DescriptionEditor from "./DescriptionEditor";

const TOKEN_KEY = "carrieres-admin-token";
const AUTH_EVENT = "carrieres-admin-auth";

type Section = "dashboard" | "submissions" | "publish" | "offers" | "tenders" | "expired" | "recruiters" | "requests" | "partners" | "articles" | "greetings" | "social" | "survey" | "messages";

const SECTIONS: Array<{ id: Section; label: string; icon: typeof LayoutDashboard }> = [
  { id: "dashboard", label: "Tableau de bord", icon: LayoutDashboard },
  { id: "submissions", label: "À valider", icon: ClipboardCheck },
  { id: "publish", label: "Publier", icon: CirclePlus },
  { id: "offers", label: "Offres publiées", icon: BriefcaseBusiness },
  { id: "tenders", label: "Appels d’offres", icon: FileText },
  { id: "expired", label: "Offres expirées", icon: Archive },
  { id: "recruiters", label: "Recruteurs", icon: Building2 },
  { id: "requests", label: "Demandes", icon: ClipboardPen },
  { id: "partners", label: "Partenaires", icon: Handshake },
  { id: "articles", label: "Conseils", icon: BookOpenText },
  { id: "greetings", label: "Souhaits", icon: PartyPopper },
  { id: "social", label: "Publications", icon: CalendarDays },
  { id: "survey", label: "Formations", icon: GraduationCap },
  { id: "messages", label: "Messages", icon: Inbox },
];

// Jeton admin lu dans sessionStorage, sans décalage entre le rendu serveur et le navigateur.
// Rubrique ouverte gardée dans l'adresse (/admin#offres, /admin#modifier-36…) :
// un rechargement de la page rouvre la même rubrique, au même endroit.
const SECTION_HASHES: Record<Section, string> = {
  dashboard: "",
  submissions: "a-valider",
  publish: "publier",
  offers: "offres",
  tenders: "appels-offres",
  expired: "expirees",
  recruiters: "recruteurs",
  requests: "demandes",
  partners: "partenaires",
  articles: "conseils",
  greetings: "souhaits",
  social: "publications",
  survey: "formations",
  messages: "messages",
};
const SCROLL_KEY = "carrieres-admin-scroll";
// Offres expirées déjà vues dans la rubrique « Offres expirées » (le badge ne compte que les nouvelles).
const SEEN_EXPIRED_KEY = "carrieres-admin-seen-expired";

function readLocation(): { section: Section; editId: string | null } {
  const hash = window.location.hash.replace(/^#/, "");
  const edit = /^modifier-(.+)$/.exec(hash);
  if (edit) return { section: "publish", editId: decodeURIComponent(edit[1]) };
  const section = (Object.keys(SECTION_HASHES) as Section[]).find((key) => SECTION_HASHES[key] === hash);
  return { section: section || "dashboard", editId: null };
}

// Les appels d’offres ont leur propre rubrique ; « Offres publiées » garde les emplois et les annonces.
const isTender = (item: { category?: string | null }) => item.category === "Appel d’offre";
const listSection = (category?: string | null): Section => (isTender({ category }) ? "tenders" : "offers");

// Libellés selon la catégorie choisie dans le formulaire.
const CATEGORY_WORDING: Record<string, { publish: string; edit: string; button: string; published: string; updated: string }> = {
  "Offre d’emploi": {
    publish: "Publier une offre d’emploi",
    edit: "Modifier une offre d’emploi",
    button: "Publier l’offre",
    published: "Offre d’emploi publiée avec succès.",
    updated: "Offre d’emploi modifiée avec succès.",
  },
  Annonce: {
    publish: "Publier une annonce",
    edit: "Modifier une annonce",
    button: "Publier l’annonce",
    published: "Annonce publiée avec succès.",
    updated: "Annonce modifiée avec succès.",
  },
  "Appel d’offre": {
    publish: "Publier un appel d’offres",
    edit: "Modifier un appel d’offres",
    button: "Publier l’appel d’offres",
    published: "Appel d’offres publié avec succès.",
    updated: "Appel d’offres modifié avec succès.",
  },
};
function wordingFor(category?: string | null) {
  return CATEGORY_WORDING[category || ""] || CATEGORY_WORDING["Offre d’emploi"];
}

// Demande au site de rafraîchir immédiatement ses pages (sinon elles attendent le rafraîchissement du matin).
function refreshPublicSite() {
  void fetch("/api/revalidate", { method: "POST", headers: adminHeaders() }).catch(() => undefined);
}

function subscribeToken(callback: () => void) {
  window.addEventListener(AUTH_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(AUTH_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}
function readToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
function setToken(token: string | null) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // stockage indisponible
  }
  window.dispatchEvent(new Event(AUTH_EVENT));
}

// Hébergement : dates fixes. Après chaque renouvellement du domaine (Hostinger), mettre à jour DOMAIN_EXPIRES.
const HOSTING_LABEL = "Hébergement lancé le 8 novembre 2026 · Cloudflare depuis le 7 décembre 2026";
const DOMAIN_EXPIRES = "2027-11-08";
const DOMAIN_EXPIRES_LABEL = "8 novembre 2027";
// Moins de 60 jours avant l’expiration : rappel en orange (calculé au chargement de l’admin, qui ne s’affiche que dans le navigateur).
const DOMAIN_SOON = typeof window !== "undefined" && Date.parse(DOMAIN_EXPIRES) - Date.now() < 60 * 24 * 3600 * 1000;

// Date de la dernière mise en ligne (construction du site), à l'heure de Kinshasa.
const BUILD_COMMIT = process.env.NEXT_PUBLIC_BUILD_COMMIT || "";
const BUILD_LABEL = (() => {
  const value = process.env.NEXT_PUBLIC_BUILD_TIME;
  if (!value) return "";
  const date = new Date(value);
  const day = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Kinshasa", day: "numeric", month: "long", year: "numeric" }).format(date);
  const time = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Kinshasa", hour: "2-digit", minute: "2-digit" }).format(date).replace(":", " h ");
  return `${day} à ${time}`;
})();

export default function AdminContent() {
  const token = useSyncExternalStore(subscribeToken, readToken, () => null);
  const hydrated = useSyncExternalStore(() => () => {}, () => true, () => false);

  if (!hydrated) return <div className="adm-loading" aria-hidden="true" />;
  return token ? <Dashboard /> : <LoginScreen />;
}

/* ===================== Connexion ===================== */

function LoginScreen() {
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState(false);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setFeedback("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await apiRequest<{ token: string; role?: string }>("/auth/login", {
        method: "POST",
        body: JSON.stringify(data),
      });
      if (result.role !== "admin") throw new Error("Identifiants incorrects.");
      setToken(result.token);
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Identifiants incorrects ou serveur indisponible.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="adm-login">
      <div className="adm-login-card">
        <div className="adm-login-brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo statique */}
          <img src="/LOGO/Logo.png" alt="" />
          <div>
            <strong>Carrières RDC</strong>
            <span>Espace d’administration</span>
          </div>
        </div>
        <h1>Connexion</h1>
        <p className="adm-muted">Accès réservé à l’administrateur du site.</p>
        <form className="adm-form" onSubmit={handleLogin}>
          <label className="adm-field">
            <span>Adresse e-mail</span>
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <label className="adm-field">
            <span>Mot de passe</span>
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {feedback && (
            <p className="adm-alert adm-alert-error" role="alert">
              <TriangleAlert size={16} /> {feedback}
            </p>
          )}
          <button className="adm-btn adm-btn-primary adm-btn-block" type="submit" disabled={pending}>
            <Lock size={16} /> {pending ? "Connexion…" : "Se connecter"}
          </button>
        </form>
        <Link className="adm-login-back" href="/">
          ← Retour au site
        </Link>
      </div>
    </div>
  );
}

/* ===================== Tableau de bord ===================== */

function Dashboard() {
  // Rendu seulement dans le navigateur (après hydratation) : l'adresse peut être lue dès le départ.
  const [initialLocation] = useState(readLocation);
  const [section, setSection] = useState<Section>(initialLocation.section);
  // Publication à rouvrir en modification après rechargement (#modifier-36), une fois les données chargées.
  const pendingEditId = useRef<string | null>(initialLocation.editId);
  // Position de défilement à restaurer après rechargement, une fois les données affichées.
  const pendingScroll = useRef<number | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  // Consultations et clics des offres supprimées (et corrections) : ajoutés aux totaux du tableau de bord.
  const [archive, setArchive] = useState<StatsArchive | null>(null);
  const refreshArchive = useCallback(() => {
    apiRequest<StatsArchive>("/admin/stats/archive", { headers: adminHeaders() })
      .then(setArchive)
      .catch(() => {});
  }, []);
  const [recruiters, setRecruiters] = useState<Recruiter[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [extending, setExtending] = useState<Announcement | null>(null);
  const [sharing, setSharing] = useState<Announcement | null>(null);
  // Affiche demandée depuis le calendrier des publications : Souhaits s'ouvre sur ce jour et ce thème.
  const [posterPreset, setPosterPreset] = useState<PosterPreset | null>(null);
  const [featuring, setFeaturing] = useState<Announcement | null>(null);
  const [editing, setEditing] = useState<Announcement | null>(null);
  // Offres préparées par les recruteurs, et celle en cours de vérification dans le formulaire de publication.
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [reviewing, setReviewing] = useState<Submission | null>(null);
  const [extensions, setExtensions] = useState<ExtensionRequest[]>([]);
  const [profiles, setProfiles] = useState<PendingProfile[]>([]);
  // Catégorie choisie dans le formulaire de publication (pour le titre de la page).
  const [formCategory, setFormCategory] = useState("Offre d’emploi");
  const [seenExpired, setSeenExpired] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(SEEN_EXPIRED_KEY) || "[]") as string[];
    } catch {
      return [];
    }
  });

  const logout = useCallback(() => setToken(null), []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [offers, inbox, partners, proposals, prolongations, pages] = await Promise.all([
        apiRequest<Announcement[]>("/admin/announcements", { headers: adminHeaders() }),
        apiRequest<ContactMessage[]>("/messages", { headers: adminHeaders() }),
        // Liste vide si l'API déployée ne connaît pas encore les espaces recruteur
        apiRequest<Recruiter[]>("/admin/recruiters", { headers: adminHeaders() }).catch(() => [] as Recruiter[]),
        apiRequest<Submission[]>("/admin/submissions", { headers: adminHeaders() }).catch(() => [] as Submission[]),
        apiRequest<ExtensionRequest[]>("/admin/extensions", { headers: adminHeaders() }).catch(() => [] as ExtensionRequest[]),
        apiRequest<PendingProfile[]>("/admin/profiles", { headers: adminHeaders() }).catch(() => [] as PendingProfile[]),
      ]);
      setAnnouncements(offers);
      setMessages(inbox);
      setRecruiters(partners);
      setSubmissions(proposals);
      setExtensions(prolongations);
      setProfiles(pages);
      refreshArchive();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Impossible de charger les données.";
      // Session expirée : retour à l'écran de connexion.
      if (/session|authentification|superadmin/i.test(message)) return logout();
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, [logout, refreshArchive]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadAll(), 0);
    return () => window.clearTimeout(timer);
  }, [loadAll]);

  // Rubrique (et publication en cours de modification) écrite dans l'adresse, sans ajouter d'historique.
  useEffect(() => {
    const hash = editing ? `modifier-${encodeURIComponent(String(editing.id))}` : SECTION_HASHES[section];
    if (pendingEditId.current) return; // pas avant d'avoir rouvert la publication demandée
    const url = `${window.location.pathname}${window.location.search}${hash ? `#${hash}` : ""}`;
    if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(null, "", url);
  }, [section, editing]);

  // Position de défilement : mémorisée pour la rubrique ouverte, restaurée après un rechargement.
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) || "null") as { hash: string; y: number } | null;
      if (saved && saved.hash === window.location.hash) pendingScroll.current = saved.y;
    } catch {
      // stockage indisponible
    }
    const saveNow = () => {
      try {
        sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ hash: window.location.hash, y: Math.round(window.scrollY) }));
      } catch {
        // stockage indisponible
      }
    };
    let timer = 0;
    const save = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(saveNow, 150);
    };
    window.addEventListener("scroll", save, { passive: true });
    window.addEventListener("pagehide", saveNow); // juste avant le rechargement
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", save);
      window.removeEventListener("pagehide", saveNow);
    };
  }, []);

  // Après le premier chargement des données : rouvre la publication en modification et le défilement.
  useEffect(() => {
    if (loading) return;
    if (pendingEditId.current) {
      const item = announcements.find((entry) => String(entry.id) === pendingEditId.current);
      pendingEditId.current = null;
      if (item) setEditing(item);
      else setSection("offers"); // publication supprimée entre-temps
    }
    if (pendingScroll.current != null) {
      const y = pendingScroll.current;
      pendingScroll.current = null;
      window.setTimeout(() => window.scrollTo({ top: y, left: 0, behavior: "instant" }), 0);
    }
  }, [loading, announcements]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Demandes de recruteurs à valider (badge du menu) ; tenu à jour par la rubrique « Demandes » quand elle est ouverte.
  const [pendingRequests, setPendingRequests] = useState(0);
  useEffect(() => {
    let active = true;
    apiRequest<{ status: string }[]>("/admin/recruiter-requests", { headers: adminHeaders() })
      .then((rows) => active && setPendingRequests(rows.filter((item) => item.status === "pending").length))
      .catch(() => {}); // sans conséquence : seul le badge manque
    return () => {
      active = false;
    };
  }, []);

  const stats = useMemo(() => {
    // Même règle que les listes « Offres publiées », « Appels d’offres » et « Offres expirées » : les compteurs correspondent toujours.
    const open = announcements.filter((item) => offerStatus(item) === "open");
    const expired = announcements.filter((item) => offerStatus(item) !== "open");
    const openTenders = open.filter(isTender).length;
    const openJobs = open.filter((item) => item.category === "Offre d’emploi").length;
    return {
      openJobs,
      openTenders,
      openOthers: open.length - openJobs - openTenders,
      expired: expired.length,
      expiredTenders: expired.filter(isTender).length,
      hidden: announcements.filter((item) => item.hidden).length,
      views: announcements.reduce((total, item) => total + Number(item.views || 0), 0) + (archive?.views || 0),
      applies: announcements.reduce((total, item) => total + Number(item.apply_clicks || 0), 0) + (archive?.applies || 0),
      messages: messages.length,
      unread: messages.filter((message) => !message.read_at).length,
      // Offres expirées pas encore vues dans la rubrique « Offres expirées » (mémorisé dans ce navigateur).
      newExpired: announcements.filter((item) => offerStatus(item) !== "open" && !seenExpired.includes(String(item.id))).length,
    };
  }, [announcements, messages, seenExpired, archive]);

  // Rubrique « Offres expirées » ouverte : toutes les offres expirées affichées sont considérées comme vues.
  useEffect(() => {
    if (section !== "expired" || loading) return;
    const ids = announcements.filter((item) => offerStatus(item) !== "open").map((item) => String(item.id));
    if (ids.every((id) => seenExpired.includes(id))) return;
    const timer = window.setTimeout(() => {
      setSeenExpired(ids);
      try {
        localStorage.setItem(SEEN_EXPIRED_KEY, JSON.stringify(ids));
      } catch {
        // stockage indisponible
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [section, loading, announcements, seenExpired]);

  // Message ouvert : marqué comme lu (aussitôt à l'écran, puis enregistré sur le serveur).
  function markRead(message: ContactMessage) {
    if (message.read_at) return;
    const now = new Date().toISOString();
    setMessages((list) => list.map((entry) => (entry.id === message.id ? { ...entry, read_at: now } : entry)));
    apiRequest(`/messages/${message.id}/read`, { method: "PATCH", headers: adminHeaders() }).catch(() => {
      // sans conséquence : il sera de nouveau compté comme non lu au prochain chargement
    });
  }

  async function deleteAnnouncement(item: Announcement) {
    if (!(await confirmDialog({ tone: "danger", title: "Supprimer cette publication ?", message: `« ${decodeEntities(item.title)} » sera supprimée définitivement. Ses consultations et ses clics restent comptés dans vos totaux.`, confirmLabel: "Supprimer" }))) return;
    try {
      await apiRequest(`/announcements/${item.id}`, { method: "DELETE", headers: adminHeaders() });
      setAnnouncements((list) => list.filter((entry) => entry.id !== item.id));
      refreshArchive();
      refreshPublicSite();
      setToast({ type: "success", text: "Publication supprimée." });
    } catch (error) {
      setToast({ type: "error", text: error instanceof Error ? error.message : "Suppression impossible." });
    }
  }

  // Mise « à la une » (ou retrait) d'une offre jusqu'à une date incluse.
  // Offre déclarée pourvue par erreur : remise en ligne (si sa date limite n'est pas dépassée).
  async function unfill(item: Announcement) {
    if (!(await confirmDialog({ tone: "info", title: "Remettre l’offre en ligne ?", message: `« ${decodeEntities(item.title)} » réapparaîtra sur le site (si sa date limite n’est pas dépassée).`, confirmLabel: "Remettre en ligne" }))) return;
    try {
      await apiRequest(`/admin/announcements/${item.id}/filled`, { method: "PATCH", headers: adminHeaders(), body: JSON.stringify({ filled: false }) });
      refreshPublicSite();
      setToast({ type: "success", text: "Offre remise en ligne." });
      await loadAll();
    } catch (error) {
      setToast({ type: "error", text: error instanceof Error ? error.message : "Modification impossible." });
    }
  }

  // Signalements de visiteurs vérifiés et traités par l'administrateur.
  async function resolveReports(item: Announcement) {
    if (!(await confirmDialog({ tone: "info", title: "Signalements traités ?", message: `Les signalements de « ${decodeEntities(item.title)} » seront marqués comme traités. Ils restent consultables dans Messages.`, confirmLabel: "Marquer comme traités" }))) return;
    try {
      await apiRequest(`/admin/announcements/${item.id}/reports/resolve`, { method: "PATCH", headers: adminHeaders() });
      setAnnouncements((list) => list.map((entry) => (entry.id === item.id ? { ...entry, open_reports: 0 } : entry)));
      setToast({ type: "success", text: "Signalements marqués comme traités." });
    } catch (error) {
      setToast({ type: "error", text: error instanceof Error ? error.message : "Modification impossible." });
    }
  }

  async function saveFeatured(item: Announcement, until: string | null) {
    const result = await apiRequest<{ warning?: string; active_featured?: number }>(`/admin/announcements/${item.id}/featured`, {
      method: "PATCH",
      headers: adminHeaders(),
      body: JSON.stringify({ until }),
    });
    setFeaturing(null);
    refreshPublicSite();
    setToast(
      result.warning
        ? { type: "error", text: result.warning }
        : { type: "success", text: until ? `« À la une » jusqu’au ${formatDate(until)}.` : "Offre retirée de la une." }
    );
    await loadAll();
  }

  async function sendReport(item: Announcement) {
    const recruiter = recruiters.find((entry) => String(entry.id) === String(item.organization_id));
    const final = offerStatus(item) !== "open";
    const question = final
      ? `Envoyer le bilan final de « ${decodeEntities(item.title)} » à ${recruiter?.email || "son recruteur"} ?`
      : `Envoyer le point de diffusion de « ${decodeEntities(item.title)} » (offre en cours) à ${recruiter?.email || "son recruteur"} ?`;
    if (!(await confirmDialog({ tone: "info", title: final ? "Envoyer le bilan final ?" : "Envoyer le point de diffusion ?", message: question, confirmLabel: "Envoyer" }))) return;
    try {
      const result = await apiRequest<{ to: string }>(`/admin/announcements/${item.id}/send-report`, {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({ final }),
      });
      setToast({ type: "success", text: `Bilan envoyé à ${result.to}.` });
      if (final) await loadAll();
    } catch (error) {
      setToast({ type: "error", text: error instanceof Error ? error.message : "Envoi impossible." });
    }
  }

  async function extendDeadline(item: Announcement, deadline: string) {
    await apiRequest(`/announcements/${item.id}/deadline`, {
      method: "PATCH",
      headers: adminHeaders(),
      body: JSON.stringify({ deadline }),
    });
    setExtending(null);
    refreshPublicSite();
    setToast({ type: "success", text: `Date prolongée jusqu’au ${formatDate(deadline)}.` });
    await loadAll();
  }

  async function deleteMessage(message: ContactMessage) {
    if (!(await confirmDialog({ tone: "danger", title: "Supprimer ce message ?", message: `Le message de ${message.name} sera supprimé définitivement.`, confirmLabel: "Supprimer" }))) return;
    try {
      await apiRequest(`/messages/${message.id}`, { method: "DELETE", headers: adminHeaders() });
      setMessages((list) => list.filter((entry) => entry.id !== message.id));
      setToast({ type: "success", text: "Message supprimé." });
    } catch (error) {
      setToast({ type: "error", text: error instanceof Error ? error.message : "Suppression impossible." });
    }
  }

  const current = SECTIONS.find((entry) => entry.id === section)!;
  const pendingSubmissions = submissions.filter((item) => item.status === "pending").length + extensions.filter((item) => item.status === "pending").length + profiles.length;
  const wording = wordingFor(formCategory);
  const heading = section === "publish" ? (reviewing ? "Vérifier une offre proposée" : editing ? wording.edit : wording.publish) : current.label;

  return (
    <div className="adm-shell">
      <aside className="adm-sidebar">
        <div className="adm-brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo statique */}
          <img src="/LOGO/Logo.png" alt="" />
          <div>
            <strong>Carrières RDC</strong>
            <span>Administration</span>
          </div>
        </div>
        <nav className="adm-nav" aria-label="Administration">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={section === id ? "is-active" : undefined}
              aria-current={section === id ? "page" : undefined}
              onClick={() => {
                setEditing(null);
                setReviewing(null);
                setSection(id);
              }}
            >
              <Icon size={18} />
              <span>{label}</span>
              {id === "submissions" && pendingSubmissions > 0 && (
                <em className="adm-badge" title="Offres à valider">{pendingSubmissions}</em>
              )}
              {id === "requests" && pendingRequests > 0 && (
                <em className="adm-badge" title="Demandes à valider">{pendingRequests}</em>
              )}
              {id === "messages" && stats.unread > 0 && (
                <em className="adm-badge" title="Messages non lus">{stats.unread}</em>
              )}
              {id === "expired" && stats.newExpired > 0 && (
                <em className="adm-badge adm-badge-muted" title="Nouvelles offres expirées">{stats.newExpired}</em>
              )}
            </button>
          ))}
        </nav>
        <div className="adm-sidebar-footer">
          <Link href="/" target="_blank">
            <ArrowUpRight size={17} /> <span>Voir le site</span>
          </Link>
          <AdminThemeButton />
          <button type="button" onClick={logout}>
            <LogOut size={17} /> <span>Déconnexion</span>
          </button>
        </div>
      </aside>

      <div className="adm-main">
        <header className="adm-topbar">
          <div>
            <p className="adm-breadcrumb">Administration / {editing ? SECTIONS.find((entry) => entry.id === listSection(editing.category))!.label : current.label}</p>
            <h1>{heading}</h1>
            <p className="adm-build">
              {HOSTING_LABEL} ·{" "}
              <span className={DOMAIN_SOON ? "adm-build-warn" : undefined}>Domaine à renouveler avant le {DOMAIN_EXPIRES_LABEL}</span>
            </p>
            {BUILD_LABEL && (
              <p className="adm-build" title={BUILD_COMMIT ? `Version ${BUILD_COMMIT}` : undefined}>
                Dernière mise en ligne du site : {BUILD_LABEL}
              </p>
            )}
          </div>
          <div className="adm-topbar-actions">
            <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void loadAll()} disabled={loading}>
              <RefreshCw size={16} className={loading ? "adm-spin" : undefined} /> Actualiser
            </button>
            {section !== "publish" && (
              <button type="button" className="adm-btn adm-btn-primary" onClick={() => setSection("publish")}>
                <CirclePlus size={16} /> Nouvelle publication
              </button>
            )}
          </div>
        </header>

        {loadError && (
          <p className="adm-alert adm-alert-error" role="alert">
            <TriangleAlert size={16} /> {loadError}
          </p>
        )}

        {section === "dashboard" && (
          <DashboardHome
            stats={stats}
            announcements={announcements}
            messages={messages}
            submissions={submissions}
            extensions={extensions}
            profiles={profiles}
            loading={loading}
            goTo={setSection}
            archive={archive}
            onArchiveChange={setArchive}
          />
        )}
        {section === "publish" && (
          <PublishForm
            key={reviewing ? `proposition-${reviewing.id}` : editing ? String(editing.id) : "new"}
            initial={reviewing ? submissionAsAnnouncement(reviewing) : editing}
            submission={reviewing}
            recruiters={recruiters}
            onCategoryChange={setFormCategory}
            onCancel={() => {
              const fromReview = Boolean(reviewing);
              const back = listSection(editing?.category);
              setEditing(null);
              setReviewing(null);
              setSection(fromReview ? "submissions" : back);
            }}
            onSaved={async (mode, category) => {
              refreshPublicSite();
              const saved = wordingFor(category);
              setToast({
                type: "success",
                text: reviewing ? `${saved.published} Le recruteur est prévenu par e-mail.` : mode === "updated" ? saved.updated : saved.published,
              });
              setEditing(null);
              setReviewing(null);
              await loadAll();
              setSection(listSection(category));
            }}
          />
        )}
        {(section === "offers" || section === "tenders" || section === "expired") && (
          <OffersTable
            key={section}
            mode={section === "expired" ? "expired" : "active"}
            tenders={section === "tenders"}
            announcements={announcements}
            loading={loading}
            onDelete={deleteAnnouncement}
            onBulkDeleted={(ids, failed) => {
              setAnnouncements((list) => list.filter((entry) => !ids.has(String(entry.id))));
              if (ids.size) {
                refreshArchive();
                refreshPublicSite();
              }
              setToast(
                failed
                  ? { type: "error", text: `${ids.size} offre${ids.size > 1 ? "s" : ""} supprimée${ids.size > 1 ? "s" : ""}, ${failed} n’ont pas pu l’être. Réessayez.` }
                  : { type: "success", text: `${ids.size} offre${ids.size > 1 ? "s expirées supprimées" : " expirée supprimée"}.` }
              );
            }}
            onExtend={setExtending}
            onShare={setSharing}
            onSendReport={sendReport}
            onFeature={setFeaturing}
            onResolveReports={resolveReports}
            onUnfill={unfill}
            onEdit={(item) => {
              setEditing(item);
              setSection("publish");
            }}
          />
        )}
        {section === "submissions" && (
          <AdminSubmissions
            submissions={submissions}
            extensions={extensions}
            profiles={profiles}
            onProfilesChange={(list) => {
              setProfiles(list);
              void loadAll();
            }}
            loading={loading}
            onChange={setSubmissions}
            onExtensionsChange={(list) => {
              setExtensions(list);
              void loadAll();
            }}
            onPublicChange={refreshPublicSite}
            notify={setToast}
            onReview={(item) => {
              setEditing(null);
              setReviewing(item);
              setSection("publish");
            }}
          />
        )}
        {section === "recruiters" && (
          <AdminRecruiters recruiters={recruiters} loading={loading} onChange={setRecruiters} notify={setToast} />
        )}
        {section === "requests" && <AdminRequests setToast={setToast} onCount={setPendingRequests} />}
        {section === "partners" && <AdminPartners organizations={recruiters.map((item) => ({ id: item.id, name: item.name }))} setToast={setToast} />}
        {section === "articles" && <AdminArticles setToast={setToast} />}
        {section === "survey" && <AdminSurvey setToast={setToast} />}
        {section === "social" && (
          <AdminSocial
            announcements={announcements}
            onShare={setSharing}
            onCreatePoster={(preset) => {
              setPosterPreset(preset);
              setSection("greetings");
              window.scrollTo({ top: 0 });
            }}
            setToast={setToast}
          />
        )}
        {section === "greetings" && (
          <AdminGreetings
            key={posterPreset ? `${posterPreset.mode}-${posterPreset.date}-${posterPreset.key}` : "souhaits"}
            preset={posterPreset}
            openOffers={announcements.filter((item) => !item.hidden && !item.filled_at && !isExpired(item)).length}
            offers={announcements
              .filter((item) => !item.hidden && !item.filled_at && !isExpired(item))
              .map((item) => ({ title: decodeEntities(item.title), company: decodeEntities(item.company), location: decodeEntities(item.location || "") }))}
          />
        )}
        {section === "messages" && (
          <>
            <EmailAlertTest />
            <AlertsPanel />
            <MessagesList
              messages={messages}
              loading={loading}
              onDelete={deleteMessage}
              onOpen={markRead}
              onReplied={(id, reply, repliedAt) => {
                setMessages((list) =>
                  list.map((entry) => (entry.id === id ? { ...entry, reply, replied_at: repliedAt, read_at: entry.read_at || repliedAt } : entry))
                );
                setToast({ type: "success", text: "Réponse envoyée par e-mail." });
              }}
            />
          </>
        )}
      </div>

      {sharing && <AdminShareKit item={sharing} onClose={() => setSharing(null)} />}

      {featuring && (
        <FeatureDialog
          item={featuring}
          activeCount={announcements.filter((entry) => entry.featured && offerStatus(entry) === "open").length}
          onClose={() => setFeaturing(null)}
          onSave={(until) => saveFeatured(featuring, until)}
        />
      )}

      {extending && (
        <ExtendDialog item={extending} onClose={() => setExtending(null)} onSave={(deadline) => extendDeadline(extending, deadline)} />
      )}

      {toast && (
        <div className={`adm-toast adm-toast-${toast.type}`} role="status">
          {toast.type === "success" ? <CircleCheck size={18} /> : <TriangleAlert size={18} />} {toast.text}
        </div>
      )}
    </div>
  );
}

/* ----- Vue d'ensemble ----- */

type StatsArchive = {
  views: number;
  applies: number;
  offers: number;
  deleted_views: number;
  deleted_applies: number;
  adjustments: Array<{ id: number; views: number; applies: number; note: string; created_at: string }>;
};

// Correction des totaux : ajouter les consultations d'offres supprimées avant la mise en place de l'archive.
function StatsCorrection({ archive, onChange, onClose }: { archive: StatsArchive; onChange: (value: StatsArchive) => void; onClose: () => void }) {
  const [views, setViews] = useState("");
  const [applies, setApplies] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toInt = (value: string) => (value.trim() ? Number(value.replace(/[\s\u202f.]/g, "")) : 0);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const body = { views: toInt(views), applies: toInt(applies), note: "Offres supprimées avant l’archive" };
    if (!Number.isInteger(body.views) || !Number.isInteger(body.applies) || (!body.views && !body.applies)) {
      setError("Indiquez un nombre entier de consultations ou de clics.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      onChange(await apiRequest<StatsArchive>("/admin/stats/archive/adjustments", { method: "POST", headers: adminHeaders(), body: JSON.stringify(body) }));
      setViews("");
      setApplies("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Correction impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    setBusy(true);
    try {
      onChange(await apiRequest<StatsArchive>(`/admin/stats/archive/adjustments/${id}`, { method: "DELETE", headers: adminHeaders() }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Suppression impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-stats-fix">
      <header className="adm-stats-fix-head">
        <strong>Corriger les totaux</strong>
        <button type="button" className="adm-stats-fix-link" onClick={onClose}>
          Fermer
        </button>
      </header>
      <p>Les consultations et les clics des offres supprimées restent comptés dans les totaux. Ces corrections ne sont visibles qu’ici.</p>
      <form onSubmit={save} className="adm-stats-fix-form">
          <label>
            <span>Consultations à ajouter</span>
            <input inputMode="numeric" value={views} onChange={(event) => setViews(event.target.value)} placeholder="Ex. 1000" />
          </label>
          <label>
            <span>Clics « Postuler » à ajouter</span>
            <input inputMode="numeric" value={applies} onChange={(event) => setApplies(event.target.value)} placeholder="Ex. 0" />
          </label>
          <div className="adm-stats-fix-actions">
            <button type="submit" className="adm-btn adm-btn-primary" disabled={busy}>
              Ajouter
            </button>
            <button type="button" className="adm-btn" onClick={onClose} disabled={busy}>
              Fermer
            </button>
          </div>
      </form>
      {error && <p className="adm-stats-fix-error">{error}</p>}
      {archive.adjustments.length > 0 && (
        <ul className="adm-stats-fix-list">
          {archive.adjustments.map((item) => (
            <li key={item.id}>
              Correction du {new Date(item.created_at).toLocaleDateString("fr-FR")} : {item.views > 0 ? "+" : ""}
              {item.views.toLocaleString("fr-FR")} consultations
              {item.applies ? `, ${item.applies > 0 ? "+" : ""}${item.applies.toLocaleString("fr-FR")} clics` : ""}{" "}
              <button type="button" className="adm-stats-fix-link" onClick={() => remove(item.id)} disabled={busy}>
                Retirer
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Task = { key: string; title: string; kind: string; from: string; date?: string | null; section: Section };

// Tout ce qui attend une action de l'administrateur, du plus récent au plus ancien.
function pendingTasks(announcements: Announcement[], messages: ContactMessage[], submissions: Submission[], extensions: ExtensionRequest[], profiles: PendingProfile[]): Task[] {
  const tasks: Task[] = [
    ...submissions
      .filter((item) => item.status === "pending")
      .map((item) => ({ key: `s${item.id}`, title: decodeEntities(item.title), kind: "Offre à valider", from: item.organization_name, date: item.created_at, section: "submissions" as Section })),
    ...extensions
      .filter((item) => item.status === "pending")
      .map((item) => ({ key: `e${item.id}`, title: decodeEntities(item.title), kind: "Prolongation", from: item.organization_name, date: item.created_at, section: "submissions" as Section })),
    ...profiles.map((item) => ({ key: `p${item.id}`, title: item.name, kind: "Page entreprise", from: item.name, date: item.submitted_at, section: "submissions" as Section })),
    ...messages
      .filter((message) => !message.read_at)
      .map((message) => ({ key: `m${message.id}`, title: message.subject || "Sans objet", kind: "Message", from: message.name, date: message.created_at || message.date, section: "messages" as Section })),
  ];
  tasks.sort((x, y) => String(y.date || "").localeCompare(String(x.date || "")));
  // Signalements de visiteurs : toujours en premier.
  const reports = announcements
    .filter((item) => Number(item.open_reports || 0) > 0)
    .map((item) => ({ key: `r${item.id}`, title: decodeEntities(item.title), kind: "Signalement", from: decodeEntities(item.company), section: offerStatus(item) === "open" ? listSection(item.category) : ("expired" as Section) }));
  return [...reports, ...tasks];
}

function DashboardHome({
  stats,
  announcements,
  messages,
  submissions,
  extensions,
  profiles,
  loading,
  goTo,
  archive,
  onArchiveChange,
}: {
  archive: StatsArchive | null;
  onArchiveChange: (value: StatsArchive) => void;
  stats: { openJobs: number; openTenders: number; openOthers: number; expired: number; expiredTenders: number; hidden: number; views: number; applies: number; messages: number; unread: number };
  announcements: Announcement[];
  messages: ContactMessage[];
  submissions: Submission[];
  extensions: ExtensionRequest[];
  profiles: PendingProfile[];
  loading: boolean;
  goTo: (section: Section) => void;
}) {
  const [fixing, setFixing] = useState(false);
  const online = announcements.filter((item) => offerStatus(item) === "open");
  const soon = online
    .filter((item) => item.deadline)
    .sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)))
    .slice(0, 5);
  const tasks = pendingTasks(announcements, messages, submissions, extensions, profiles);
  const plural = (count: number, one: string, many: string) => `${count.toLocaleString("fr-FR")} ${count > 1 ? many : one}`;
  const show = (value: number) => (loading ? "—" : value.toLocaleString("fr-FR"));
  const rate = stats.views > 0 ? ((stats.applies / stats.views) * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) : "0";
  const seeAll = (section: Section, label: string) => (
    <button type="button" className="adm-link" aria-label={`Tout voir : ${label}`} onClick={() => goTo(section)}>
      Tout voir <ArrowUpRight size={14} />
    </button>
  );

  return (
    <div className="tdb">
      <section className="tdb-heroes" aria-label="Indicateurs principaux">
        <article className="adm-card tdb-hero">
          <header>
            <h2>Offres d’emploi en ligne</h2>
            {seeAll("offers", "offres publiées")}
          </header>
          <strong>{show(stats.openJobs)}</strong>
          <p>{!loading && stats.openOthers > 0 ? `+ ${plural(stats.openOthers, "annonce", "annonces")}` : "Visibles sur le site"}</p>
        </article>
        <article className="adm-card tdb-hero">
          <header>
            <h2>Consultations d’offres</h2>
            {archive && (
              <button type="button" className="adm-link" aria-label="Corriger les totaux" title="Corriger les totaux" aria-expanded={fixing} onClick={() => setFixing((value) => !value)}>
                <span className="tdb-wide">Corriger</span> <Pencil size={13} />
              </button>
            )}
          </header>
          <strong>{show(stats.views)}</strong>
          <p>Depuis le lancement</p>
        </article>
        <article className="adm-card tdb-hero">
          <header>
            <h2>Clics « Postuler »</h2>
          </header>
          <strong>{show(stats.applies)}</strong>
          <p>{loading ? "Depuis le lancement" : `${rate} % des consultations`}</p>
        </article>
      </section>
      {archive && fixing && <StatsCorrection archive={archive} onChange={onArchiveChange} onClose={() => setFixing(false)} />}

      <nav className="tdb-minis" aria-label="Autres indicateurs">
        <button type="button" onClick={() => goTo("tenders")}>
          <FileText size={18} aria-hidden="true" />
          <span>Appels d’offres en ligne</span>
          <strong>{show(stats.openTenders)}</strong>
        </button>
        <button type="button" onClick={() => goTo("expired")}>
          <CalendarClock size={18} aria-hidden="true" />
          <span>
            Offres expirées
            {!loading && stats.expiredTenders > 0 && <small>dont {plural(stats.expiredTenders, "appel d’offres", "appels d’offres")}</small>}
          </span>
          <strong>{show(stats.expired)}</strong>
        </button>
        <button type="button" onClick={() => goTo("messages")}>
          <Mail size={18} aria-hidden="true" />
          <span>
            Messages reçus
            {!loading && stats.unread > 0 && <small>dont {plural(stats.unread, "non lu", "non lus")}</small>}
          </span>
          <strong>{show(stats.messages)}</strong>
        </button>
      </nav>

      <div className="tdb-row">
        <ActivityChart ready={!loading} />
        <section className="adm-card">
          <header className="adm-card-header">
            <h2>Publications en ligne</h2>
          </header>
          {loading ? <EmptyState text="Chargement…" /> : <CategoryDonut items={online} />}
        </section>
      </div>

      <div className="tdb-row">
        <section className="adm-card">
          <header className="adm-card-header">
            <h2>
              À traiter {tasks.length > 0 && <em className="tdb-count">{tasks.length}</em>}
            </h2>
            {seeAll("submissions", "à valider")}
          </header>
          {loading ? (
            <EmptyState text="Chargement…" />
          ) : tasks.length === 0 ? (
            <EmptyState text="Tout est à jour, rien n’attend votre réponse." />
          ) : (
            <table className="tdb-tasks">
              <thead>
                <tr>
                  <th scope="col">Objet</th>
                  <th scope="col">Type</th>
                  <th scope="col">De</th>
                  <th scope="col">Reçu le</th>
                </tr>
              </thead>
              <tbody>
                {tasks.slice(0, 6).map((task) => (
                  <tr key={task.key}>
                    <td>
                      <button type="button" onClick={() => goTo(task.section)}>{task.title}</button>
                    </td>
                    <td><span className={`tdb-kind${task.kind === "Signalement" ? " is-alert" : ""}`}>{task.kind}</span></td>
                    <td>{task.from}</td>
                    <td>{task.date ? new Date(task.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="adm-card">
          <header className="adm-card-header">
            <h2>Dates limites</h2>
            {seeAll("offers", "offres publiées")}
          </header>
          {soon.length === 0 ? (
            <EmptyState text={loading ? "Chargement…" : "Aucune date limite à venir."} />
          ) : (
            <ul className="tdb-dates">
              {soon.map((item) => {
                const day = new Date(`${String(item.deadline).slice(0, 10)}T00:00:00Z`);
                return (
                  <li key={String(item.id)}>
                    <time dateTime={String(item.deadline).slice(0, 10)}>
                      <strong>{day.getUTCDate()}</strong>
                      <span>{day.toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" })}</span>
                    </time>
                    <div>
                      <Link href={detailHref(item)} target="_blank">{decodeEntities(item.title)}</Link>
                      <span>{decodeEntities(item.company)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <SocialToday onOpen={() => goTo("social")} />

      <div className="adm-grid-2">
        <section className="adm-card">
          <header className="adm-card-header">
            <h2>Offres les plus consultées</h2>
            {seeAll("offers", "offres publiées")}
          </header>
          <TopViewsChart announcements={announcements} />
        </section>
        <section className="adm-card">
          <header className="adm-card-header">
            <h2>Publications par mois</h2>
          </header>
          <PublicationsChart announcements={announcements} />
        </section>
      </div>

      <section className="adm-card">
        <header className="adm-card-header">
          <h2>Derniers messages</h2>
          {seeAll("messages", "messages")}
        </header>
        {messages.length === 0 ? (
          <EmptyState text="Aucun message reçu." />
        ) : (
          <ul className="adm-rank">
            {messages.slice(0, 4).map((message) => (
              <li key={String(message.id)}>
                <span className="adm-ellipsis">
                  <strong>{message.name}</strong> — {message.subject}
                </span>
                <span>{formatDate(message.created_at || message.date)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AdminPublicStats onSaved={refreshPublicSite} />
    </div>
  );
}

/* ----- Publication et modification ----- */

function PublishForm({
  initial,
  recruiters,
  onSaved,
  onCancel,
  onCategoryChange,
  submission = null,
}: {
  initial?: Announcement | null;
  submission?: Submission | null;
  recruiters: Recruiter[];
  onSaved: (mode: "created" | "updated", category: string) => Promise<void>;
  onCancel?: () => void;
  onCategoryChange?: (category: string) => void;
}) {
  // Proposition d'un recruteur : formulaire prérempli, mais c'est une nouvelle publication.
  const editing = Boolean(initial) && !submission;
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [category, setCategoryState] = useState(initial?.category || "Offre d’emploi");
  const setCategory = (value: string) => {
    setCategoryState(value);
    onCategoryChange?.(value);
  };
  // Le titre de la page suit la catégorie de la publication ouverte.
  useEffect(() => {
    onCategoryChange?.(initial?.category || "Offre d’emploi");
  }, [initial, onCategoryChange]);
  const text = (value?: string | null) => (value ? decodeEntities(value) : "");

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    setError("");
    try {
      const mediaInput = form.elements.namedItem("media") as HTMLInputElement | null;
      const files = mediaInput?.files || null;
      const media = await filesToMedia(files);
      const values = Object.fromEntries(new FormData(form));
      // Espace recruteur : enregistré à part, seulement s'il a changé.
      const owner = String(values.organization_id ?? "");
      delete values.organization_id;
      const saveOwner = async (id: number | string) => {
        if (owner === String(initial?.organization_id ?? "")) return;
        await apiRequest(`/admin/announcements/${id}/recruiter`, {
          method: "PATCH",
          headers: adminHeaders(),
          body: JSON.stringify({ organization_id: owner || null }),
        });
      };
      if (submission) {
        // Sans nouveau fichier, les pièces jointes du recruteur sont reprises. L'offre est rattachée à son espace.
        const created = await apiRequest<{ id: number | string }>(`/admin/submissions/${submission.id}/publish`, {
          method: "POST",
          headers: adminHeaders(),
          body: JSON.stringify({ ...values, media, keep_media: !files || files.length === 0 }),
        });
        if (owner !== String(submission.organization_id)) await saveOwner(created.id);
        await onSaved("created", String(values.category || category));
      } else if (initial) {
        // Sans nouveau fichier, les pièces jointes actuelles sont conservées.
        await apiRequest(`/announcements/${initial.id}`, {
          method: "PUT",
          headers: adminHeaders(),
          body: JSON.stringify({ ...values, media, keep_media: !files || files.length === 0 }),
        });
        await saveOwner(initial.id!);
        await onSaved("updated", category);
      } else {
        const created = await apiRequest<{ id: number | string }>("/announcements", {
          method: "POST",
          headers: adminHeaders(),
          body: JSON.stringify({ ...values, media }),
        });
        await saveOwner(created.id);
        form.reset();
        setCategory("Offre d’emploi");
        await onSaved("created", String(values.category || category));
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Enregistrement impossible.");
    } finally {
      setPending(false);
    }
  }

  const isJob = category === "Offre d’emploi";
  const needsContact = category !== "Annonce";
  const isNotice = category === "Annonce";
  const terms = termsFor(category);

  return (
    <form className="adm-card adm-publish" onSubmit={handleSubmit}>
      {submission ? (
        <p className="adm-info adm-info-inline">
          <ClipboardCheck size={16} /> Offre proposée par {submission.organization_name} le {formatDate(submission.created_at)}. Relisez et corrigez
          si besoin : elle n’est publiée qu’à votre clic sur « Publier », puis le recruteur est prévenu par e-mail.
        </p>
      ) : (
        initial && (
          <p className="adm-info adm-info-inline">
            <Pencil size={16} /> Vous modifiez « {text(initial.title)} ». Les vues et la date de publication sont conservées.
          </p>
        )
      )}
      <fieldset>
        <legend>Informations générales</legend>
        <div className="adm-row">
          <label className="adm-field">
            <span>Catégorie *</span>
            <select name="category" value={category} onChange={(event) => setCategory(event.target.value)}>
              <option>Offre d’emploi</option>
              <option>Annonce</option>
              <option>Appel d’offre</option>
            </select>
          </label>
          <label className="adm-field adm-span-2">
            <span>Intitulé *</span>
            <input name="title" type="text" required placeholder={terms.titlePlaceholder} defaultValue={text(initial?.title)} />
          </label>
        </div>
        <div className="adm-row">
          <label className="adm-field">
            <span>{isNotice ? "Organisateur *" : "Organisation / employeur *"}</span>
            <input name="company" type="text" required placeholder="Ex. Banque du Kivu" defaultValue={text(initial?.company)} />
          </label>
          <label className="adm-field">
            <span>Localisation *</span>
            <input name="location" type="text" required placeholder="Ex. Kinshasa · Gombe" defaultValue={text(initial?.location)} />
          </label>
        </div>
        {recruiters.length > 0 && (
          <div className="adm-row">
            <label className="adm-field">
              <span>Espace recruteur</span>
              <select name="organization_id" defaultValue={initial?.organization_id ? String(initial.organization_id) : ""}>
                <option value="">Aucun (offre non rattachée)</option>
                {recruiters.map((recruiter) => (
                  <option key={String(recruiter.id)} value={String(recruiter.id)}>
                    {recruiter.name}
                  </option>
                ))}
              </select>
              <small>Le recruteur choisi voit les statistiques de cette offre dans son espace.</small>
            </label>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>{isNotice ? "Détails" : "Conditions"}</legend>
        <div className="adm-row adm-row-3">
          <label className="adm-field">
            <span>
              {terms.typeLabel} {isJob && "*"}
            </span>
            {/* key : la liste change avec la catégorie (types de contrat ou types d’annonce). */}
            <select
              key={terms.typeLabel}
              name="contract_type"
              defaultValue={terms.types.includes(initial?.contract_type || "") ? initial?.contract_type : ""}
              required={isJob}
            >
              <option value="">— Choisir —</option>
              {terms.types.map((type) => (
                <option key={type}>{type}</option>
              ))}
            </select>
          </label>
          <label className="adm-field">
            <span>{terms.deadlineLabel}</span>
            <input name="deadline" type="date" defaultValue={initial?.deadline || ""} />
          </label>
          <label className="adm-field">
            <span>{terms.priceLabel}</span>
            <input name="salary" type="text" placeholder={terms.pricePlaceholder} defaultValue={text(initial?.salary)} />
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Description</legend>
        <div className="adm-field">
          <span>{terms.descriptionLabel}</span>
          <DescriptionEditor
            rows={9}
            minLength={30}
            required
            defaultValue={text(initial?.description)}
            defaultTitle={terms.descriptionHeading}
            placeholder="Obligatoire même si une image est jointe : Google et les lecteurs d’écran ne lisent pas le texte des images."
          />
        </div>
      </fieldset>

      <fieldset>
        <legend>{terms.contactLegend}</legend>
        <div className="adm-row">
          <label className="adm-field">
            <span>
              {terms.contactLabel} {needsContact && "*"}
            </span>
            <input
              name="apply_contact"
              type="text"
              required={needsContact}
              placeholder={terms.contactPlaceholder}
              defaultValue={text(initial?.apply_contact)}
            />
          </label>
          <label className="adm-field">
            <span>Lien source</span>
            <input name="source_url" type="url" placeholder="Ex. lien de la vidéo TikTok" defaultValue={initial?.source_url || ""} />
          </label>
        </div>
        <label className="adm-field adm-file">
          <span>
            {submission
              ? `Pièces jointes — ${submission.media.length} envoyée(s) par le recruteur, reprises telles quelles. Choisissez des fichiers seulement pour les remplacer.`
              : editing
                ? `Pièces jointes — ${Number(initial?.media_count || 0)} actuellement. Choisissez des fichiers seulement pour les remplacer.`
                : "Pièces jointes (image ou PDF, facultatif)"}
          </span>
          <span className="adm-file-control">
            <FileUp size={18} />
            <input name="media" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple />
          </span>
          <small>JPG, PNG, WEBP ou PDF — images compressées automatiquement, 4 Mo au total.</small>
        </label>
      </fieldset>

      {error && (
        <p className="adm-alert adm-alert-error" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      )}
      <div className="adm-form-actions">
        {editing || submission ? (
          <button className="adm-btn adm-btn-ghost" type="button" onClick={onCancel}>
            Annuler
          </button>
        ) : (
          <button className="adm-btn adm-btn-ghost" type="reset" onClick={() => setCategory("Offre d’emploi")}>
            Effacer
          </button>
        )}
        <button className="adm-btn adm-btn-primary" type="submit" disabled={pending}>
          <Send size={16} /> {pending ? "Enregistrement…" : editing ? "Enregistrer les modifications" : wordingFor(category).button}
        </button>
      </div>
    </form>
  );
}

// Proposition d'un recruteur mise sous la forme d'une publication, pour préremplir le formulaire.
function submissionAsAnnouncement(item: Submission): Announcement {
  return {
    title: item.title,
    category: item.category,
    company: item.company,
    location: item.location,
    description: item.description,
    contract_type: item.contract_type,
    deadline: item.deadline,
    apply_contact: item.apply_contact,
    salary: item.salary,
    organization_id: item.organization_id,
    media_count: item.media.length,
  };
}

/* ----- Tableau des offres ----- */

type OfferStatus = "open" | "grace" | "hidden";

// En ligne → expirée mais encore visible 24 h (« grace ») → retirée du site (visible seulement ici).
function offerStatus(item: Announcement): OfferStatus {
  if (item.hidden) return "hidden";
  return isExpired(item) ? "grace" : "open";
}

const STATUS_LABELS: Record<OfferStatus, string> = {
  open: "En ligne",
  grace: "Expirée · retrait sous 24 h",
  hidden: "Retirée du site",
};

function OffersTable({
  mode,
  tenders,
  announcements,
  loading,
  onDelete,
  onBulkDeleted,
  onExtend,
  onShare,
  onSendReport,
  onFeature,
  onResolveReports,
  onUnfill,
  onEdit,
}: {
  mode: "active" | "expired";
  tenders: boolean; // rubrique « Appels d’offres »
  announcements: Announcement[];
  loading: boolean;
  onDelete: (item: Announcement) => void;
  onBulkDeleted: (ids: Set<string>, failed: number) => void;
  onExtend: (item: Announcement) => void;
  onShare: (item: Announcement) => void;
  onSendReport: (item: Announcement) => void;
  onFeature: (item: Announcement) => void;
  onResolveReports: (item: Announcement) => void;
  onUnfill: (item: Announcement) => void;
  onEdit: (item: Announcement) => void;
}) {
  const [query, setQuery] = useState("");
  // Offres expirées : toutes celles dont la date limite est passée (encore visibles 24 h, ou déjà retirées).
  const [filter, setFilter] = useState<"all" | "grace" | "hidden">("all");
  const needle = query.trim().toLowerCase();
  const scoped = announcements.filter((item) => (mode === "expired" ? offerStatus(item) !== "open" : offerStatus(item) === "open" && isTender(item) === tenders));
  const rows = scoped.filter((item) => {
    if (mode === "expired" && filter !== "all" && offerStatus(item) !== filter) return false;
    return decodeEntities(`${item.title} ${item.company} ${item.location} ${item.category}`).toLowerCase().includes(needle);
  });

  // « Tout supprimer » (offres expirées) : les lignes affichées disparaissent une à une, avec une barre de progression.
  const [removing, setRemoving] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);
  const [finished, setFinished] = useState<number | null>(null);
  const narrowed = Boolean(needle) || filter !== "all";

  async function deleteAll() {
    const targets = rows;
    const count = targets.length;
    if (!count) return;
    const plural = count > 1;
    const ok = await confirmDialog({
      tone: "danger",
      title: narrowed ? `Supprimer ces ${count} offre${plural ? "s" : ""} ?` : `Supprimer les ${count} offre${plural ? "s" : ""} expirée${plural ? "s" : ""} ?`,
      message: `${plural ? "Elles seront supprimées" : "Elle sera supprimée"} définitivement. ${plural ? "Leurs" : "Ses"} consultations et clics restent comptés dans vos totaux. Les offres en ligne ne sont pas touchées.`,
      confirmLabel: plural ? `Supprimer les ${count}` : "Supprimer",
    });
    if (!ok) return;
    setFinished(null);
    setBulk({ done: 0, total: count });
    const gone = new Set<string>();
    let failed = 0;
    const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
    // Par groupes de 3 : chaque ligne s'efface pendant que sa suppression part au serveur.
    for (let index = 0; index < count; index += 3) {
      const group = targets.slice(index, index + 3);
      const ids = group.map((item) => String(item.id));
      setRemoving((current) => new Set([...current, ...ids]));
      const results = await Promise.all([
        Promise.allSettled(group.map((item) => apiRequest(`/announcements/${item.id}`, { method: "DELETE", headers: adminHeaders() }))),
        wait(460),
      ]).then(([settled]) => settled);
      results.forEach((result, position) => (result.status === "fulfilled" ? gone.add(ids[position]) : (failed += 1)));
      setRemoving((current) => new Set([...current].filter((id) => !ids.includes(id) || gone.has(id))));
      setBulk({ done: Math.min(count, index + group.length), total: count });
    }
    onBulkDeleted(gone, failed);
    setRemoving(new Set());
    setBulk(null);
    if (gone.size) {
      setFinished(gone.size);
      window.setTimeout(() => setFinished(null), 2600);
    }
  }

  return (
    <section className="adm-card adm-card-flush">
      {mode === "expired" && (
        <p className="adm-info">
          <Archive size={16} /> Une offre expirée reste visible sur le site 24 h après sa date limite, puis elle est
          retirée. Prolongez la date pour la remettre en ligne.
        </p>
      )}
      <div className="adm-toolbar">
        <label className="adm-search">
          <Search size={16} />
          <input
            type="search"
            placeholder={tenders ? "Rechercher un appel d’offres…" : "Rechercher une offre…"}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={tenders ? "Rechercher un appel d’offres" : "Rechercher une offre"}
          />
        </label>
        {mode === "expired" && rows.length > 0 && (
          <button type="button" className="adm-btn adm-btn-danger-ghost adm-bulk-btn" onClick={() => void deleteAll()} disabled={Boolean(bulk)}>
            <Trash2 size={16} /> {narrowed ? `Supprimer ces ${rows.length}` : "Tout supprimer"}
          </button>
        )}
        {mode === "expired" && (
          <div className="adm-segmented" role="group" aria-label="Filtrer">
            {(
              [
                ["all", "Toutes"],
                ["grace", "Encore visibles (24 h)"],
                ["hidden", "Retirées du site"],
              ] as const
            ).map(([value, label]) => (
              <button key={value} type="button" className={filter === value ? "is-active" : undefined} onClick={() => setFilter(value)}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {bulk && (
        <div className="adm-bulk" role="status" aria-live="polite">
          <span className="adm-bulk-icon"><Trash2 size={18} /></span>
          <div>
            <strong>Suppression en cours… {bulk.done} / {bulk.total}</strong>
            <span className="adm-bulk-bar"><i style={{ width: `${Math.round((bulk.done / bulk.total) * 100)}%` }} /></span>
          </div>
        </div>
      )}
      {finished !== null && !bulk && (
        <div className="adm-bulk is-done" role="status">
          <span className="adm-bulk-icon"><CircleCheck size={20} /></span>
          <strong>{finished} offre{finished > 1 ? "s supprimées" : " supprimée"}. La liste est propre !</strong>
        </div>
      )}
      {loading && announcements.length === 0 ? (
        <EmptyState text="Chargement…" />
      ) : rows.length === 0 ? (
        <EmptyState text={mode === "expired" ? "Aucune offre expirée." : tenders ? "Aucun appel d’offres ne correspond." : "Aucune offre ne correspond."} />
      ) : (
        <div className="adm-table-wrap">
          <table className={`adm-table${bulk ? " is-bulk" : ""}`}>
            <thead>
              <tr>
                <th>Offre</th>
                <th>Catégorie</th>
                <th>Expiration</th>
                <th>Statut</th>
                <th className="adm-num">Vues</th>
                <th className="adm-num" title="Clics sur Postuler / S’inscrire, et part des visiteurs qui ont cliqué">Candidats</th>
                <th className="adm-actions-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => {
                const status = offerStatus(item);
                return (
                  <tr key={String(item.id)} className={removing.has(String(item.id)) ? "is-removing" : undefined}>
                    <td>
                      <strong>{decodeEntities(item.title)}</strong>
                      <span>
                        {decodeEntities(item.company)}
                        {item.verified ? " ✓" : ""} · {decodeEntities(item.location)}
                        {item.contract_type ? ` · ${item.contract_type}` : ""}
                      </span>
                      {item.organization_name && <small className="adm-owner">Espace : {item.organization_name}</small>}
                    </td>
                    <td>{item.category}</td>
                    <td>
                      {item.deadline ? formatDate(item.deadline) : "Non précisée"}
                      <small>Publiée le {formatDate(item.created_at)}</small>
                    </td>
                    <td>
                      <span className={`adm-status is-${status}`}>{STATUS_LABELS[status]}</span>
                      {Number(item.open_reports || 0) > 0 && (
                        <small className="adm-report-flag">
                          ⚠ {item.open_reports} signalement{Number(item.open_reports) > 1 ? "s" : ""}
                          <button type="button" onClick={() => onResolveReports(item)}>Traité</button>
                        </small>
                      )}
                      {item.featured && item.featured_until && <small className="adm-featured-note">★ À la une jusqu’au {formatDate(item.featured_until)}</small>}
                      {!item.featured && item.featured_request_days && (
                        <small className="adm-featured-note">★ Demande à la une : {item.featured_request_days} jours ({FEATURED_PLANS.find((plan) => plan.days === item.featured_request_days)?.price ?? "?"} $)</small>
                      )}
                      {item.report_sent_at && <small>Bilan envoyé le {formatDate(item.report_sent_at)}</small>}
                      {item.filled_at && (
                        <small className="adm-filled-note">
                          ✓ Poste pourvu (indiqué par le recruteur le {formatDate(item.filled_at)})
                          <button type="button" className="adm-link" onClick={() => onUnfill(item)}>Remettre en ligne</button>
                        </small>
                      )}
                      {!item.filled_at && item.extension_request_days && (
                        <small className="adm-featured-note">⏱ Prolongation demandée : {item.extension_request_days} jours (voir « À valider »)</small>
                      )}
                    </td>
                    <td className="adm-num">
                      {Number(item.views || 0).toLocaleString("fr-FR")}
                      {Number(item.saves || 0) > 0 && <small title="Candidats qui ont sauvegardé l’offre">♡ {Number(item.saves).toLocaleString("fr-FR")}</small>}
                    </td>
                    <td className="adm-num">
                      {Number(item.apply_clicks || 0).toLocaleString("fr-FR")}
                      <small>{applyRate(item)}</small>
                    </td>
                    <td className="adm-actions-col">
                      {status === "open" && (
                        <button
                          type="button"
                          className={`adm-icon-btn${item.featured ? " is-featured" : ""}`}
                          onClick={() => onFeature(item)}
                          title={item.featured ? "À la une : modifier ou retirer" : "Mettre à la une"}
                          aria-label={`Mettre à la une ${item.title}`}
                        >
                          <Star size={16} />
                        </button>
                      )}
                      {status !== "hidden" && (
                        <button
                          type="button"
                          className="adm-icon-btn is-accent"
                          onClick={() => onShare(item)}
                          title="Diffuser sur les réseaux (texte et image)"
                          aria-label={`Diffuser ${item.title}`}
                        >
                          <Share2 size={16} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="adm-icon-btn"
                        onClick={() => onEdit(item)}
                        title="Modifier"
                        aria-label={`Modifier ${item.title}`}
                      >
                        <Pencil size={16} />
                      </button>
                      <button
                        type="button"
                        className="adm-icon-btn is-accent"
                        onClick={() => onExtend(item)}
                        title="Prolonger la date"
                        aria-label={`Prolonger la date de ${item.title}`}
                      >
                        <CalendarPlus size={16} />
                      </button>
                      {status !== "hidden" && (
                        <Link className="adm-icon-btn" href={detailHref(item)} target="_blank" title="Voir l’offre" aria-label="Voir l’offre">
                          <Eye size={16} />
                        </Link>
                      )}
                      <Link className="adm-icon-btn" href={`/admin/bilan?id=${encodeURIComponent(String(item.id))}`} title="Bilan pour le recruteur" aria-label={`Bilan de ${item.title}`}>
                        <FileBarChart size={16} />
                      </Link>
                      {item.organization_id && (
                        <button
                          type="button"
                          className="adm-icon-btn"
                          onClick={() => onSendReport(item)}
                          title="Envoyer le bilan par e-mail au recruteur"
                          aria-label={`Envoyer le bilan de ${item.title} au recruteur`}
                        >
                          <MailCheck size={16} />
                        </button>
                      )}
                      <button type="button" className="adm-icon-btn is-danger" onClick={() => onDelete(item)} title="Supprimer" aria-label={`Supprimer ${item.title}`}>
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="adm-table-footer">
        {rows.length} offre{rows.length > 1 ? "s" : ""} affichée{rows.length > 1 ? "s" : ""} sur {scoped.length}
      </p>
    </section>
  );
}

// Part des visiteurs qui ont cliqué sur « Postuler » (ex. « 9 % »), vide tant qu'il n'y a pas de vues.
function applyRate(item: Announcement): string {
  const views = Number(item.views || 0);
  if (!views) return "";
  return `${Math.round((Number(item.apply_clicks || 0) / views) * 100)} %`;
}

/* ----- Mise « à la une » ----- */

const FEATURED_LIMIT = 3;

function FeatureDialog({
  item,
  activeCount,
  onClose,
  onSave,
}: {
  item: Announcement;
  activeCount: number;
  onClose: () => void;
  onSave: (until: string | null) => Promise<void>;
}) {
  const [now] = useState(() => new Date());
  const today = toIsoDate(now);
  // « 7 jours » = aujourd'hui compris : dernier jour dans 6 jours.
  const plus = (days: number) => toIsoDate(new Date(now.getTime() + (days - 1) * 86_400_000));
  // Offre déjà à la une : sa date ; demande du recruteur en attente : la durée demandée ; sinon 7 jours.
  const [value, setValue] = useState(item.featured && item.featured_until ? item.featured_until : plus(item.featured_request_days || 7));
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const others = activeCount - (item.featured ? 1 : 0);

  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  async function run(until: string | null) {
    if (until && until < today) return setError("Choisissez une date à partir d’aujourd’hui.");
    setPending(true);
    setError("");
    try {
      await onSave(until);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Enregistrement impossible.");
      setPending(false);
    }
  }

  return (
    <div className="adm-modal-backdrop" onClick={onClose}>
      <form
        className="adm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="feature-title"
        onSubmit={(event) => {
          event.preventDefault();
          void run(value);
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="feature-title">
          <Star size={18} /> {item.featured ? "Offre à la une" : "Mettre à la une"}
        </h2>
        <p className="adm-modal-text">
          « {decodeEntities(item.title)} » passe en tête des listes, avec un badge doré, et en premier dans les alertes
          e-mail. Elle redevient normale d’elle-même après le dernier jour.
        </p>
        <div className="adm-segmented" role="group" aria-label="Durée">
          {[7, 14, 30].map((days) => (
            <button key={days} type="button" className={value === plus(days) ? "is-active" : undefined} onClick={() => setValue(plus(days))}>
              {days} jours
            </button>
          ))}
        </div>
        <label className="adm-field">
          <span>Dernier jour à la une (inclus)</span>
          <input type="date" min={today} value={value} onChange={(event) => setValue(event.target.value)} required />
        </label>
        {others >= FEATURED_LIMIT && !item.featured && (
          <p className="adm-alert adm-alert-error">
            <TriangleAlert size={16} /> {others} offres sont déjà à la une. Au-delà de {FEATURED_LIMIT}, la mise en avant perd de sa valeur.
          </p>
        )}
        {error && (
          <p className="adm-alert adm-alert-error" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}
        <div className="adm-form-actions">
          {item.featured ? (
            <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void run(null)} disabled={pending}>
              Retirer de la une
            </button>
          ) : (
            <button type="button" className="adm-btn adm-btn-ghost" onClick={onClose}>
              Annuler
            </button>
          )}
          <button type="submit" className="adm-btn adm-btn-primary" disabled={pending}>
            <Star size={16} /> {pending ? "Enregistrement…" : item.featured ? "Modifier la date" : "Mettre à la une"}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ----- Prolongation de la date d'expiration ----- */

function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function ExtendDialog({
  item,
  onClose,
  onSave,
}: {
  item: Announcement;
  onClose: () => void;
  onSave: (deadline: string) => Promise<void>;
}) {
  const today = toIsoDate(new Date());
  // Les raccourcis partent de la date actuelle si elle est encore à venir, sinon d'aujourd'hui.
  const base = item.deadline && item.deadline > today ? new Date(`${item.deadline}T12:00:00`) : new Date();
  const plus = (days: number) => toIsoDate(new Date(base.getTime() + days * 86_400_000));
  const [value, setValue] = useState(plus(14));
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!value || value < today) return setError("Choisissez une date à partir d’aujourd’hui.");
    setPending(true);
    setError("");
    try {
      await onSave(value);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Impossible de prolonger.");
      setPending(false);
    }
  }

  return (
    <div className="adm-modal-backdrop" onClick={onClose}>
      <form className="adm-modal" role="dialog" aria-modal="true" aria-labelledby="extend-title" onSubmit={submit} onClick={(event) => event.stopPropagation()}>
        <h2 id="extend-title">Prolonger la date d’expiration</h2>
        <p className="adm-muted-text">
          <strong>{decodeEntities(item.title)}</strong>
          <br />
          Date actuelle : {item.deadline ? formatDate(item.deadline) : "non précisée"}
        </p>
        <div className="adm-quick-dates">
          {[7, 14, 30].map((days) => (
            <button key={days} type="button" className={value === plus(days) ? "is-active" : undefined} onClick={() => setValue(plus(days))}>
              + {days} jours
            </button>
          ))}
        </div>
        <label className="adm-field">
          <span>Nouvelle date d’expiration</span>
          <input type="date" min={today} value={value} onChange={(event) => setValue(event.target.value)} required />
        </label>
        <p className="adm-muted-text">L’offre restera en ligne jusqu’au lendemain de cette date, puis passera dans « Offres expirées ».</p>
        {error && (
          <p className="adm-alert adm-alert-error" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}
        <div className="adm-form-actions">
          <button type="button" className="adm-btn adm-btn-ghost" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="adm-btn adm-btn-primary" disabled={pending}>
            <CalendarPlus size={16} /> {pending ? "Enregistrement…" : "Prolonger"}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ----- Messages ----- */

// Vérifie que les alertes e-mail des messages de contact partent bien, et affiche la cause sinon.
function EmailAlertTest() {
  const [state, setState] = useState<{ status: "idle" | "pending" | "ok" | "error"; text: string }>({ status: "idle", text: "" });

  async function runTest() {
    setState({ status: "pending", text: "" });
    try {
      const result = await apiRequest<{ to: string; methods: string }>("/admin/test-email", { method: "POST", headers: adminHeaders() });
      setState({ status: "ok", text: `E-mail de test envoyé à ${result.to} (via ${result.methods}). Vérifiez aussi le dossier Spam.` });
    } catch (error) {
      setState({ status: "error", text: error instanceof Error ? error.message : "Envoi impossible." });
    }
  }

  // Essai d’un service qui envoie les alertes emploi : un seul e-mail, vers la boîte de l’administrateur.
  async function runServiceTest(service: "brevo" | "mailjet", label: string) {
    setState({ status: "pending", text: "" });
    try {
      const result = await apiRequest<{ to: string; from: string }>(`/admin/test-${service}`, { method: "POST", headers: adminHeaders() });
      setState({ status: "ok", text: `Essai envoyé par ${label} à ${result.to}, depuis ${result.from}. Vérifiez aussi le dossier Spam.` });
    } catch (error) {
      setState({ status: "error", text: error instanceof Error ? error.message : "Envoi impossible." });
    }
  }

  return (
    <section className="adm-card adm-email-test">
      <div>
        <h2>Alerte e-mail des messages</h2>
        <p className="adm-muted-text">Chaque message reçu vous est aussi envoyé par e-mail. Testez l’envoi ici.</p>
      </div>
      <button type="button" className="adm-btn adm-btn-ghost" onClick={runTest} disabled={state.status === "pending"}>
        <Mail size={16} /> {state.status === "pending" ? "Envoi…" : "Tester l’alerte e-mail"}
      </button>
      <button type="button" className="adm-btn adm-btn-ghost" onClick={() => runServiceTest("brevo", "Brevo")} disabled={state.status === "pending"}>
        <Mail size={16} /> Tester Brevo
      </button>
      <button type="button" className="adm-btn adm-btn-ghost" onClick={() => runServiceTest("mailjet", "Mailjet")} disabled={state.status === "pending"}>
        <Mail size={16} /> Tester Mailjet
      </button>
      {state.status === "ok" && (
        <p className="adm-alert adm-alert-success" role="status">
          <CircleCheck size={16} /> {state.text}
        </p>
      )}
      {state.status === "error" && (
        <p className="adm-alert adm-alert-error" role="alert">
          <TriangleAlert size={16} /> {state.text}
        </p>
      )}
    </section>
  );
}

type AlertSubscriber = {
  id: number;
  email: string;
  category: string;
  city: string;
  contract_type: string;
  keywords: string;
  confirmed_at: string | null;
  last_sent_at: string | null;
  created_at: string;
};

const shortDate = (value: string | null) =>
  value ? new Date(value).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "—";

// Liste des abonnés aux alertes : adresse, critères choisis, inscription et dernier e-mail reçu.
function AlertSubscribers() {
  const [rows, setRows] = useState<AlertSubscriber[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "pending">("all");
  const [resend, setResend] = useState<Record<number, { status: "pending" | "ok" | "error"; text: string }>>({});

  async function resendConfirmation(row: AlertSubscriber) {
    if (!(await confirmDialog({ tone: "info", title: "Renvoyer la confirmation ?", message: `Un e-mail de rappel avec le lien de confirmation sera envoyé à ${row.email}.`, confirmLabel: "Renvoyer" }))) return;
    setResend((current) => ({ ...current, [row.id]: { status: "pending", text: "" } }));
    try {
      await apiRequest(`/alerts/subscribers/${row.id}/resend`, { method: "POST", headers: adminHeaders() });
      setResend((current) => ({ ...current, [row.id]: { status: "ok", text: "Rappel envoyé" } }));
    } catch (reason) {
      setResend((current) => ({ ...current, [row.id]: { status: "error", text: reason instanceof Error ? reason.message : "Envoi impossible." } }));
    }
  }

  useEffect(() => {
    apiRequest<AlertSubscriber[]>("/alerts/subscribers", { headers: adminHeaders() })
      .then(setRows)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Liste indisponible."));
  }, []);

  const visible = useMemo(() => {
    const words = query.trim().toLowerCase();
    return (rows || []).filter((row) => {
      if (filter === "active" && !row.confirmed_at) return false;
      if (filter === "pending" && row.confirmed_at) return false;
      return !words || `${row.email} ${row.category} ${row.city} ${row.contract_type} ${row.keywords}`.toLowerCase().includes(words);
    });
  }, [rows, query, filter]);

  if (error) return <p className="adm-alert adm-alert-error" role="alert"><TriangleAlert size={16} /> {error}</p>;
  if (!rows) return <p className="adm-alerts-list adm-muted-text">Chargement des abonnés…</p>;
  const active = rows.filter((row) => row.confirmed_at).length;
  return (
    <div className="adm-alerts-list">
      <div className="adm-alerts-tools">
        <label className="adm-search">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher une adresse, une ville, un mot-clé…" aria-label="Rechercher un abonné" />
        </label>
        <span className="adm-segmented" role="tablist" aria-label="Filtrer les abonnés">
          {([["all", `Tous (${rows.length})`], ["active", `Actifs (${active})`], ["pending", `En attente (${rows.length - active})`]] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? "is-active" : undefined} onClick={() => setFilter(id)}>
              {label}
            </button>
          ))}
        </span>
      </div>
      {visible.length === 0 ? (
        <EmptyState text={rows.length === 0 ? "Aucun abonné pour le moment." : "Aucun abonné ne correspond."} />
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Adresse e-mail</th>
                <th>Critères</th>
                <th>Statut</th>
                <th>Inscription</th>
                <th>Dernier e-mail</th>
                <th className="adm-actions-col">Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const criteria = [row.category, row.city, row.contract_type, row.keywords && `« ${row.keywords} »`].filter(Boolean).join(" · ");
                return (
                  <tr key={row.id}>
                    <td><strong>{row.email}</strong></td>
                    <td><span>{criteria || "Toutes les offres"}</span></td>
                    <td>
                      <span className={`adm-alert-status ${row.confirmed_at ? "is-active" : "is-pending"}`}>{row.confirmed_at ? "Actif" : "En attente"}</span>
                    </td>
                    <td>{shortDate(row.confirmed_at || row.created_at)}</td>
                    <td>{shortDate(row.last_sent_at)}</td>
                    <td className="adm-alert-action">
                      {row.confirmed_at ? (
                        <span>—</span>
                      ) : resend[row.id]?.status === "ok" ? (
                        <span className="adm-alert-sent"><CircleCheck size={14} /> {resend[row.id].text}</span>
                      ) : (
                        <>
                          <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void resendConfirmation(row)} disabled={resend[row.id]?.status === "pending"}>
                            <MailCheck size={15} /> {resend[row.id]?.status === "pending" ? "Envoi…" : "Renvoyer la confirmation"}
                          </button>
                          {resend[row.id]?.status === "error" && <small className="adm-alert-fail">{resend[row.id].text}</small>}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="adm-table-footer">
        {visible.length} abonné{visible.length > 1 ? "s" : ""} affiché{visible.length > 1 ? "s" : ""}. « En attente » : l’adresse n’a pas encore cliqué sur le lien de confirmation et ne reçoit rien.
      </p>
    </div>
  );
}

type AlertStats = {
  confirmed: number;
  pending: number;
  daily_limit: number;
  today?: { alerts: number; service: number; quota: number; alerts_left: number; brevo?: number; brevo_quota?: number; mailjet?: number; mailjet_quota?: number };
  running: boolean;
  // Rappel unique aux inscrits qui n’ont pas confirmé leur adresse.
  reminders?: {
    due: number;
    recent: number;
    mistyped: number;
    today: number;
    next_batch: number;
    running: boolean;
    last_run: { finished_at?: string; sent?: number; failed?: number; stopped?: boolean; error?: string } | null;
  };
  last_run: { started_at?: string; finished_at?: string; checked?: number; sent?: number; failed?: number; limited?: boolean; error?: string; brevo_error?: string; mailjet_error?: string } | null;
};

// Alertes emploi des visiteurs : nombre d'abonnés et envoi manuel (l'envoi automatique a lieu chaque matin).
function AlertsPanel() {
  const [stats, setStats] = useState<AlertStats | null>(null);
  const [state, setState] = useState<{ status: "idle" | "pending" | "ok" | "error"; text: string }>({ status: "idle", text: "" });
  const [showList, setShowList] = useState(false);

  const load = useCallback(async () => {
    try {
      setStats(await apiRequest<AlertStats>("/alerts/stats",{ headers: adminHeaders() }));
    } catch {
      setStats(null); // API pas encore à jour : le panneau reste discret
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function sendNow() {
    if (!(await confirmDialog({ tone: "info", title: "Envoyer les alertes maintenant ?", message: "Les nouvelles publications seront envoyées par e-mail à tous les abonnés concernés.", confirmLabel: "Envoyer" }))) return;
    setState({ status: "pending", text: "" });
    try {
      await apiRequest("/alerts/digest", { method: "POST", headers: adminHeaders() });
      setState({ status: "ok", text: "Envoi lancé. Les e-mails partent en arrière-plan ; actualisez dans une minute pour voir le bilan." });
    } catch (error) {
      setState({ status: "error", text: error instanceof Error ? error.message : "Envoi impossible." });
    }
  }

  async function sendReminders(count: number) {
    if (!(await confirmDialog({ tone: "info", title: `Envoyer ${count} rappel${count > 1 ? "s" : ""} ?`, message: "Un seul rappel par personne : les inscrits qui n’ont pas confirmé leur adresse reçoivent un e-mail avec le bouton « Activer mon alerte ».", confirmLabel: "Envoyer les rappels" }))) return;
    setState({ status: "pending", text: "" });
    try {
      await apiRequest("/alerts/reminders", { method: "POST", headers: adminHeaders() });
      setState({ status: "ok", text: "Envoi des rappels lancé, en arrière-plan. Actualisez dans deux minutes pour voir le bilan." });
      await load();
    } catch (error) {
      setState({ status: "error", text: error instanceof Error ? error.message : "Envoi impossible." });
    }
  }

  if (!stats) return null;
  const run = stats.last_run;
  const reminders = stats.reminders;
  return (
    <section className="adm-card adm-email-test">
      <div>
        <h2>Alertes emploi des visiteurs</h2>
        <p className="adm-muted-text">
          {stats.confirmed} abonné{stats.confirmed > 1 ? "s" : ""} actif{stats.confirmed > 1 ? "s" : ""}
          {stats.pending > 0 ? ` · ${stats.pending} en attente de confirmation` : ""} · envoi automatique chaque matin
          (jusqu’à {stats.daily_limit} e-mails par jour).
          {run?.finished_at &&
            ` Dernier envoi : ${new Date(run.finished_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}, ${run.error ? `erreur (${run.error})` : `${run.sent ?? 0} e-mail(s) envoyé(s)${run.failed ? `, ${run.failed} échec(s)` : ""}${run.limited ? ", limite du jour atteinte" : ""}`}.`}
        </p>
        {stats.today && (
          <p className="adm-muted-text">
            E-mails partis aujourd’hui : {stats.today.alerts + stats.today.service} sur {stats.today.quota} ({stats.today.alerts} alerte
            {stats.today.alerts > 1 ? "s" : ""}, {stats.today.service} autre{stats.today.service > 1 ? "s" : ""}).
            {" "}Une réserve est gardée pour les mots de passe, confirmations et candidatures.
            {stats.today.brevo_quota ? ` Alertes parties par Brevo : ${stats.today.brevo ?? 0} sur ${stats.today.brevo_quota}.` : ""}
            {stats.today.mailjet_quota ? ` Par Mailjet : ${stats.today.mailjet ?? 0} sur ${stats.today.mailjet_quota}.` : ""}
            {run?.brevo_error ? ` Dernière erreur de Brevo : ${run.brevo_error}` : ""}
            {run?.mailjet_error ? ` Dernière erreur de Mailjet : ${run.mailjet_error}` : ""}
          </p>
        )}
        {reminders && (
          <p className="adm-muted-text">
            Rappels de confirmation : {reminders.due} à envoyer, {reminders.today} envoyé{reminders.today > 1 ? "s" : ""} aujourd’hui.
            {reminders.recent > 0 ? ` ${reminders.recent} inscription(s) de moins de deux jours attendent.` : ""}
            {reminders.mistyped > 0 ? ` ${reminders.mistyped} adresse(s) mal écrite(s) écartée(s).` : ""}
            {reminders.last_run?.finished_at
              ? ` Dernier lot : ${reminders.last_run.error ? `erreur (${reminders.last_run.error})` : `${reminders.last_run.sent ?? 0} envoyé(s), ${reminders.last_run.failed ?? 0} échec(s)${reminders.last_run.stopped ? ", arrêté (limite du jour ou refus)" : ""}`}.`
              : ""}
          </p>
        )}
      </div>
      <span className="adm-alerts-actions">
        <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setShowList((value) => !value)} aria-expanded={showList}>
          <Mail size={16} /> {showList ? "Masquer les abonnés" : "Voir les abonnés"}
        </button>
        <button type="button" className="adm-btn adm-btn-ghost" onClick={sendNow} disabled={state.status === "pending" || stats.running}>
          <Send size={16} /> {stats.running ? "Envoi en cours…" : "Envoyer maintenant"}
        </button>
        {reminders && (reminders.running || reminders.next_batch > 0) && (
          <button
            type="button"
            className="adm-btn adm-btn-ghost"
            onClick={() => sendReminders(reminders.next_batch)}
            disabled={state.status === "pending" || stats.running || reminders.running}
          >
            <Mail size={16} /> {reminders.running ? "Rappels en cours…" : `Envoyer ${reminders.next_batch} rappel${reminders.next_batch > 1 ? "s" : ""}`}
          </button>
        )}
      </span>
      {showList && <AlertSubscribers />}
      {state.status === "ok" && (
        <p className="adm-alert adm-alert-success" role="status">
          <CircleCheck size={16} /> {state.text}
        </p>
      )}
      {state.status === "error" && (
        <p className="adm-alert adm-alert-error" role="alert">
          <TriangleAlert size={16} /> {state.text}
        </p>
      )}
    </section>
  );
}

function MessagesList({
  messages,
  loading,
  onDelete,
  onOpen,
  onReplied,
}: {
  messages: ContactMessage[];
  loading: boolean;
  onDelete: (message: ContactMessage) => void;
  onOpen: (message: ContactMessage) => void;
  onReplied: (id: ContactMessage["id"], reply: string, repliedAt: string) => void;
}) {
  const [replyingTo, setReplyingTo] = useState<ContactMessage["id"] | null>(null);
  // Un seul message déplié à la fois ; la liste reste compacte (nom, objet, début du message, date).
  const [openId, setOpenId] = useState<ContactMessage["id"] | null>(null);
  if (loading && messages.length === 0) return <section className="adm-card"><EmptyState text="Chargement…" /></section>;
  if (messages.length === 0) return <section className="adm-card"><EmptyState text="Aucun message reçu pour le moment." /></section>;
  const unread = messages.filter((message) => !message.read_at).length;

  return (
    <section className="adm-card adm-inbox">
      <header className="adm-card-header">
        <h2>Boîte de réception</h2>
        <span className="adm-muted">
          {messages.length} message{messages.length > 1 ? "s" : ""}
          {unread > 0 ? ` · ${unread} non lu${unread > 1 ? "s" : ""}` : ""}
        </span>
      </header>
      <ul className="adm-inbox-list">
      {messages.map((message) => {
        const isOpen = openId === message.id;
        const isUnread = !message.read_at;
        return (
        <li key={String(message.id)} className={`adm-inbox-item${isOpen ? " is-open" : ""}${isUnread ? " is-unread" : ""}`}>
          <button
            type="button"
            className="adm-inbox-row"
            aria-expanded={isOpen}
            onClick={() => {
              setOpenId(isOpen ? null : message.id);
              if (!isOpen) {
                setReplyingTo(null);
                onOpen(message);
              }
            }}
          >
            <span className="adm-avatar" aria-hidden="true">
              {message.name.trim().charAt(0).toUpperCase() || "?"}
            </span>
            <span className="adm-inbox-text">
              <span className="adm-inbox-top">
                <strong className="adm-ellipsis">{message.name}</strong>
                {isUnread && <em className="adm-inbox-dot" aria-label="Non lu" />}
                {message.reply && (
                  <span className="adm-inbox-replied" title="Répondu">
                    <Reply size={12} /> Répondu
                  </span>
                )}
                <time>{formatDate(message.created_at || message.date)}</time>
              </span>
              <span className="adm-inbox-preview adm-ellipsis">
                <b>{message.subject}</b> — {message.message.replace(/\s+/g, " ")}
              </span>
            </span>
            <ChevronDown size={16} className="adm-inbox-chevron" aria-hidden="true" />
          </button>
          {isOpen && (
        <div className="adm-message">
          <p className="adm-message-from">
            <a href={`mailto:${message.email}`}>{message.email}</a>
          </p>
          <h3>{message.subject}</h3>
          <p>{message.message}</p>
          {message.reply && (
            <div className="adm-message-reply">
              <span className="adm-message-reply-label">
                <CircleCheck size={14} /> Répondu{message.replied_at ? ` le ${formatDate(message.replied_at)}` : ""}
              </span>
              <p>{message.reply}</p>
            </div>
          )}
          {replyingTo === message.id ? (
            <ReplyForm
              message={message}
              onCancel={() => setReplyingTo(null)}
              onSent={(reply, repliedAt) => {
                setReplyingTo(null);
                onReplied(message.id, reply, repliedAt);
              }}
            />
          ) : (
            <footer>
              <button type="button" className="adm-btn adm-btn-ghost" onClick={() => setReplyingTo(message.id)}>
                <Reply size={15} /> {message.reply ? "Répondre à nouveau" : "Répondre"}
              </button>
              <button type="button" className="adm-btn adm-btn-danger-ghost" onClick={() => onDelete(message)}>
                <Trash2 size={15} /> Supprimer
              </button>
            </footer>
          )}
        </div>
          )}
        </li>
        );
      })}
      </ul>
    </section>
  );
}

// Réponse écrite dans l'admin et envoyée par e-mail à l'adresse que le visiteur a indiquée.
function ReplyForm({
  message,
  onCancel,
  onSent,
}: {
  message: ContactMessage;
  onCancel: () => void;
  onSent: (reply: string, repliedAt: string) => void;
}) {
  const [text, setText] = useState(`Bonjour ${message.name.trim()},\n\n`);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const saved = await apiRequest<{ reply: string; replied_at: string }>(`/messages/${message.id}/reply`, {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({ reply: text }),
      });
      onSent(saved.reply, saved.replied_at);
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "La réponse n’a pas pu être envoyée.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="adm-reply-form" onSubmit={send}>
      <label className="adm-field">
        <span>
          Votre réponse à <strong>{message.email}</strong>
        </span>
        <textarea
          rows={7}
          value={text}
          onChange={(event) => setText(event.target.value)}
          autoFocus
          required
          maxLength={5000}
        />
      </label>
      <p className="adm-muted adm-reply-hint">
        Envoyée par e-mail avec l’objet « Re : {message.subject} », signée « L’équipe Carrières RDC ». Son message d’origine est cité en dessous.
      </p>
      {error && (
        <p className="adm-alert adm-alert-error" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      )}
      <footer>
        <button type="button" className="adm-btn adm-btn-ghost" onClick={onCancel} disabled={pending}>
          Annuler
        </button>
        <button type="submit" className="adm-btn adm-btn-primary" disabled={pending || text.trim().length < 2}>
          <Send size={15} /> {pending ? "Envoi…" : "Envoyer la réponse"}
        </button>
      </footer>
    </form>
  );
}

function EmptyState({ text }: { text: string }) {
  return <p className="adm-empty">{text}</p>;
}

