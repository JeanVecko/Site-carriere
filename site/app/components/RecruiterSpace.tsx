"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "@/app/components/Link";
import { useRouter } from "next/navigation";
import {
  BriefcaseBusiness,
  ArrowUpRight,
  CalendarPlus,
  CircleCheck,
  Repeat,
  UserCheck,
  Eye,
  FileBarChart,
  FilePlus2,
  Inbox,
  LayoutDashboard,
  RefreshCw,
  Store,
  KeyRound,
  LogIn,
  LogOut,
  Star,
  TriangleAlert,
  X,
} from "lucide-react";
import RecruiterSubmissions from "./RecruiterSubmissions";
import RecruiterCompanyPage from "./RecruiterCompanyPage";
import RecruiterApplications from "./RecruiterApplications";
import RecruiterHome from "./RecruiterHome";
import { AdminThemeButton } from "./ThemeToggle";
import "../tableau-bord.css";
import "../espace-recruteur.css";
import {
  CONTACT_EMAIL,
  FEATURED_PLANS,
  RECRUITER_TOKEN_KEY,
  apiRequest,
  daysLeft,
  decodeEntities,
  detailHref,
  formatDate,
  isExpired,
  recruiterHeaders,
} from "../lib/api";
import { alertDialog, confirmDialog } from "./Dialogs";

const AUTH_EVENT = "carrieres-recruteur-auth";

export type Offer = {
  id: number | string;
  title: string;
  category: string;
  company: string;
  location: string;
  contract_type: string;
  deadline: string | null;
  featured?: boolean;
  featured_until?: string | null;
  featured_request_days?: number | null;
  featured_requested_at?: string | null;
  created_at: string;
  views: number;
  apply_clicks: number;
  saves?: number;
  filled_at?: string | null; // poste déclaré pourvu (offre retirée)
  extension_request_days?: number | null; // prolongation demandée, en attente de validation
  hidden: boolean;
  applications?: number; // candidatures reçues sur le site
  applications_new?: number; // dont pas encore ouvertes
};
type Space = { email: string; organization: string; contact: string; applications_enabled?: boolean; offers: Offer[] };

export type RecruiterSection = "dashboard" | "offers" | "publish" | "applications" | "company" | "account";
// Rubrique ouverte gardée dans l'adresse (/espace-recruteur#candidatures) : liens des e-mails, retour arrière et rechargement.
const SECTIONS: Array<{ id: RecruiterSection; hash: string; label: string; icon: typeof LayoutDashboard }> = [
  { id: "dashboard", hash: "", label: "Tableau de bord", icon: LayoutDashboard },
  { id: "offers", hash: "offres", label: "Mes offres", icon: BriefcaseBusiness },
  { id: "publish", hash: "publier", label: "Publier une offre", icon: FilePlus2 },
  { id: "applications", hash: "candidatures", label: "Candidatures", icon: Inbox },
  { id: "company", hash: "entreprise", label: "Page entreprise", icon: Store },
  { id: "account", hash: "compte", label: "Mon compte", icon: KeyRound },
];
function subscribeHash(callback: () => void) {
  window.addEventListener("hashchange", callback);
  window.addEventListener("popstate", callback);
  return () => {
    window.removeEventListener("hashchange", callback);
    window.removeEventListener("popstate", callback);
  };
}
const readSection = (): RecruiterSection => SECTIONS.find((entry) => entry.hash && entry.hash === window.location.hash.slice(1))?.id || "dashboard";
function openSection(section: RecruiterSection) {
  const hash = SECTIONS.find((entry) => entry.id === section)!.hash;
  if (section !== readSection()) {
    window.history.pushState(null, "", `${window.location.pathname}${window.location.search}${hash ? `#${hash}` : ""}`);
    window.dispatchEvent(new Event("hashchange"));
  }
  window.scrollTo(0, 0);
}

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? "s" : ""}`;

function subscribe(callback: () => void) {
  window.addEventListener(AUTH_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(AUTH_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}
function readToken() {
  try {
    return localStorage.getItem(RECRUITER_TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setRecruiterToken(token: string | null) {
  try {
    if (token) localStorage.setItem(RECRUITER_TOKEN_KEY, token);
    else localStorage.removeItem(RECRUITER_TOKEN_KEY);
  } catch {
    // stockage indisponible
  }
  window.dispatchEvent(new Event(AUTH_EVENT));
}
export function useRecruiterToken() {
  const token = useSyncExternalStore(subscribe, readToken, () => null);
  const hydrated = useSyncExternalStore(() => () => {}, () => true, () => false);
  return { token, hydrated };
}

const number = (value: number) => Number(value || 0).toLocaleString("fr-FR");
const rate = (views: number, applies: number) => (views ? `${Math.round((applies / views) * 100)} %` : "—");

/** Espace recruteur : page de connexion du site (`header`, `footer`), puis espace plein écran comme l'administration. */
export default function RecruiterSpace({ header, footer }: { header: ReactNode; footer: ReactNode }) {
  const { token, hydrated } = useRecruiterToken();
  const [notice, setNotice] = useState("");
  if (!hydrated) return <div className="adm-loading" />;
  return token ? (
    <RecruiterDashboard
      onExpired={(message) => {
        setNotice(message);
        setRecruiterToken(null);
      }}
    />
  ) : (
    <>
      {header}
      <main>
        <RecruiterLogin notice={notice} />
      </main>
      {footer}
    </>
  );
}

function RecruiterLogin({ notice }: { notice: string }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const result = await apiRequest<{ token: string }>("/recruiter/login", {
        method: "POST",
        body: JSON.stringify({ email: values.get("email"), password: values.get("password") }),
      });
      setRecruiterToken(result.token);
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Connexion impossible.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="rec-wrap rec-narrow">
      <form className="rec-card" onSubmit={login}>
        <h2>
          <LogIn size={20} /> Connexion
        </h2>
        {notice && <p className="rec-alert">{notice}</p>}
        <label className="rec-field">
          <span>E-mail</span>
          <input name="email" type="email" required autoComplete="email" />
        </label>
        <label className="rec-field">
          <span>Mot de passe</span>
          <input name="password" type="password" required autoComplete="current-password" />
        </label>
        {error && (
          <p className="rec-alert" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}
        <button className="pub-btn pub-btn-gold pub-btn-block" type="submit" disabled={pending}>
          {pending ? "Connexion…" : "Se connecter"}
        </button>
        <p className="rec-muted">
          Mot de passe oublié ? Demandez un nouveau lien d’accès à{" "}
          <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Nouveau lien d’accès à mon espace recruteur")}`}>{CONTACT_EMAIL}</a>.
        </p>
      </form>
      <p className="rec-muted rec-center">
        L’espace recruteur est ouvert sur invitation aux entreprises qui publient avec nous.{" "}
        <Link href="/recruteurs">Publier une offre sur Carrières RDC</Link>
      </p>
    </div>
  );
}

function RecruiterDashboard({ onExpired }: { onExpired: (message: string) => void }) {
  const [space, setSpace] = useState<Space | null>(null);
  const section = useSyncExternalStore(subscribeHash, readSection, () => "dashboard" as RecruiterSection);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0); // augmente à chaque « Actualiser » : les graphiques sont relus
  const [requesting, setRequesting] = useState<Offer | null>(null);
  const [extending, setExtending] = useState<Offer | null>(null);
  // Offre à republier : bouton « Republier », ou lien du bilan final (/espace-recruteur?republier=12).
  const [republishId, setRepublishId] = useState<string | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("republier");
    if (id && /^\d+$/.test(id)) {
      const timer = window.setTimeout(() => republish(id), 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  function republish(id: string) {
    setRepublishId(id);
    openSection("publish");
  }
  const clearRepublish = useCallback(() => setRepublishId(null), []);

  async function markFilled(offer: Offer) {
    if (!(await confirmDialog({ tone: "success", title: "Le poste est pourvu ?", message: `« ${decodeEntities(offer.title)} » sera retirée du site : les candidats ne pourront plus postuler. Vous gardez ses statistiques et son bilan.`, confirmLabel: "Oui, retirer l’offre" }))) return;
    try {
      await apiRequest(`/recruiter/offers/${encodeURIComponent(String(offer.id))}/filled`, { method: "POST", headers: recruiterHeaders() });
      await load();
    } catch (fillError) {
      void alertDialog({ tone: "danger", title: "Action impossible", message: fillError instanceof Error ? fillError.message : "Réessayez dans un instant." });
    }
  }

  const load = useCallback(async () => {
    try {
      setSpace(await apiRequest<Space>("/recruiter/me", { headers: recruiterHeaders() }));
      setError("");
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : "Espace indisponible.";
      if (/session|authentification|compte|suspendu|réservé/i.test(message)) return onExpired(message);
      setError(message);
    }
  }, [onExpired]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (error && !space) {
    return (
      <div className="rec-wrap">
        <p className="rec-alert" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      </div>
    );
  }
  if (!space) return <div className="rec-wrap"><p className="rec-muted">Chargement de votre espace…</p></div>;

  const current = SECTIONS.find((entry) => entry.id === section)!;
  const unseen = space.offers.reduce((total, offer) => total + Number(offer.applications_new || 0), 0);
  async function refresh() {
    setLoading(true);
    await load();
    setVersion((value) => value + 1);
    setLoading(false);
  }

  return (
    <div className="adm-shell rcs">
      <aside className="adm-sidebar">
        <div className="adm-brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo statique */}
          <img src="/LOGO/Logo.png" alt="" />
          <div>
            <strong>Carrières RDC</strong>
            <span>Espace recruteur</span>
          </div>
        </div>
        <nav className="adm-nav" aria-label="Espace recruteur">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className={section === id ? "is-active" : undefined} aria-current={section === id ? "page" : undefined} onClick={() => openSection(id)}>
              <Icon size={18} />
              <span>{label}</span>
              {id === "applications" && unseen > 0 && <em className="adm-badge" title="Nouvelles candidatures">{unseen}</em>}
            </button>
          ))}
        </nav>
        <div className="adm-sidebar-footer">
          <Link href="/" target="_blank" title="Voir le site">
            <ArrowUpRight size={17} /> <span>Voir le site</span>
          </Link>
          <AdminThemeButton />
          <button type="button" onClick={() => setRecruiterToken(null)} aria-label="Déconnexion" title="Déconnexion">
            <LogOut size={17} /> <span>Déconnexion</span>
          </button>
        </div>
      </aside>

      <main className="adm-main">
        <header className="adm-topbar">
          <div>
            <p className="adm-breadcrumb">{space.organization} / {current.label}</p>
            <h1>{section === "dashboard" ? space.organization : current.label}</h1>
            <p className="adm-build">Connecté{space.contact ? ` : ${space.contact}` : ""} ({space.email})</p>
          </div>
          <div className="adm-topbar-actions">
            <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw size={16} className={loading ? "adm-spin" : undefined} /> Actualiser
            </button>
            {section !== "publish" && (
              <button type="button" className="adm-btn adm-btn-primary" onClick={() => openSection("publish")}>
                <FilePlus2 size={16} /> Nouvelle offre
              </button>
            )}
          </div>
        </header>

        {error && (
          <p className="adm-alert adm-alert-error" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}

        {section === "dashboard" && <RecruiterHome offers={space.offers} applicationsEnabled={Boolean(space.applications_enabled)} version={version} goTo={openSection} />}

        {/* Toujours présent : une offre commencée n'est pas perdue en changeant de rubrique. */}
        <div className="rcs-section" hidden={section !== "publish"}>
          <RecruiterSubmissions organization={space.organization} republishId={republishId} onRepublishOpened={clearRepublish} />
        </div>

        {section === "offers" && (
      <section className="rec-card rec-flush">
        <h2 className="rec-card-title">Vos offres</h2>
        {space.offers.length === 0 ? (
          <p className="rec-muted rec-pad">
            Vous n’avez pas encore d’offre en ligne. Publiez votre première offre avec le bouton « Nouvelle offre »
            ci-dessus : vous suivrez ici ses consultations et les clics sur « Postuler ».
          </p>
        ) : (
          <div className="rec-table-wrap">
            <table className="rec-table">
              <thead>
                <tr>
                  <th>Offre</th>
                  <th>Date limite</th>
                  <th className="rec-num">Vues</th>
                  <th className="rec-num">Clics</th>
                  <th className="rec-actions">Détail</th>
                </tr>
              </thead>
              <tbody>
                {space.offers.map((offer) => (
                  <tr key={String(offer.id)}>
                    <td>
                      <strong>{decodeEntities(offer.title)}</strong>
                      <small>
                        Publiée le {formatDate(offer.created_at)} ·{" "}
                        <em className={offer.hidden ? "rec-off" : "rec-on"}>
                          {offer.filled_at ? "Poste pourvu" : offer.hidden ? "Retirée du site" : "En ligne"}
                        </em>
                        {expiresSoon(offer) && <> · <em className="rec-expiring">{expiryLabel(offer)}</em></>}
                        {offer.extension_request_days && !offer.filled_at && (
                          <> · <em className="rec-featured">Prolongation de {offer.extension_request_days} jours demandée</em></>
                        )}
                        {Number(offer.applications || 0) > 0 && (
                          <>
                            {" "}·{" "}
                            <a className="rec-apps-link" href="#candidatures">
                              {plural(Number(offer.applications), "candidature")}
                              {Number(offer.applications_new || 0) > 0 && ` (${plural(Number(offer.applications_new), "nouvelle")})`}
                            </a>
                          </>
                        )}
                        {offer.featured && offer.featured_until && <> · <em className="rec-featured">★ À la une jusqu’au {formatDate(offer.featured_until)}</em></>}
                        {!offer.featured && offer.featured_request_days && (
                          <> · <em className="rec-featured">Demande « à la une » ({offer.featured_request_days} jours) envoyée</em></>
                        )}
                      </small>
                    </td>
                    <td className="rec-labeled" data-label="Date limite">{offer.deadline ? formatDate(offer.deadline) : "Non précisée"}</td>
                    <td className="rec-num rec-labeled" data-label="Vues">
                      {number(offer.views)}
                      {Number(offer.saves || 0) > 0 && <small title="Candidats qui l’ont sauvegardée pour postuler plus tard">♡ {number(Number(offer.saves))} sauvegarde{Number(offer.saves) > 1 ? "s" : ""}</small>}
                    </td>
                    <td className="rec-num rec-labeled" data-label="Clics">
                      {number(offer.apply_clicks)}
                      <small>{rate(offer.views, offer.apply_clicks)}</small>
                    </td>
                    <td className="rec-actions">
                      <Link className="pub-btn pub-btn-gold rec-btn-sm" href={`/espace-recruteur/bilan?id=${encodeURIComponent(String(offer.id))}`}>
                        <FileBarChart size={15} /> Bilan
                      </Link>
                      {!offer.hidden && !offer.featured && !offer.featured_request_days && !isExpired(offer) && (
                        <button type="button" className="pub-btn pub-btn-navy rec-btn-sm" onClick={() => setRequesting(offer)}>
                          <Star size={15} /> À la une
                        </button>
                      )}
                      {!offer.hidden && (
                        <Link className="pub-btn pub-btn-outline rec-btn-sm" href={detailHref(offer)} target="_blank">
                          <Eye size={15} /> Voir
                        </Link>
                      )}
                      {!offer.filled_at && offer.deadline && !offer.extension_request_days && (!offer.hidden || isExpired(offer)) && (
                        <button type="button" className="pub-btn pub-btn-outline rec-btn-sm" onClick={() => setExtending(offer)}>
                          <CalendarPlus size={15} /> Prolonger
                        </button>
                      )}
                      {!offer.hidden && (
                        <button type="button" className="pub-btn pub-btn-outline rec-btn-sm" onClick={() => void markFilled(offer)}>
                          <UserCheck size={15} /> Poste pourvu
                        </button>
                      )}
                      {offer.hidden && (
                        <button type="button" className="pub-btn pub-btn-outline rec-btn-sm" onClick={() => republish(String(offer.id))}>
                          <Repeat size={15} /> Republier
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

        )}

        {section === "applications" && (space.applications_enabled ? (
          <RecruiterApplications key={version} enabled organization={space.organization} offers={space.offers} onChange={() => void load()} />
        ) : (
          <ApplicationsActivation organization={space.organization} email={space.email} contact={space.contact} />
        ))}
        {section === "company" && <RecruiterCompanyPage />}
        {section === "account" && <PasswordForm />}
      </main>

      {extending && (
        <ExtensionRequest
          offer={extending}
          onClose={() => setExtending(null)}
          onSent={() => {
            setExtending(null);
            void load();
          }}
        />
      )}
      {requesting && (
        <FeaturedRequest
          offer={requesting}
          onClose={() => setRequesting(null)}
          onSent={() => {
            setRequesting(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

// Date limite dans 3 jours au plus (offre encore en ligne) : rappel visible dans le tableau.
function expiresSoon(offer: Offer) {
  const left = daysLeft(offer.deadline);
  return !offer.hidden && !offer.filled_at && left !== null && left >= 0 && left <= 3;
}
function expiryLabel(offer: Offer) {
  const left = daysLeft(offer.deadline) ?? 0;
  return left === 0 ? "Expire aujourd’hui" : left === 1 ? "Expire demain" : `Expire dans ${left} jours`;
}

const EXTENSION_DAYS = [7, 14, 30];

// Demande de prolongation : appliquée après validation par Carrières RDC (e-mail de confirmation au recruteur).
function ExtensionRequest({ offer, onClose, onSent }: { offer: Offer; onClose: () => void; onSent: () => void }) {
  const [days, setDays] = useState(14);
  const [state, setState] = useState<{ status: "idle" | "pending" | "ok" | "error"; text: string }>({ status: "idle", text: "" });

  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setState({ status: "pending", text: "" });
    try {
      await apiRequest(`/recruiter/offers/${encodeURIComponent(String(offer.id))}/extension`, {
        method: "POST",
        headers: recruiterHeaders(),
        body: JSON.stringify({ days }),
      });
      setState({ status: "ok", text: "Demande envoyée. Nous la validons rapidement ; vous recevez un e-mail avec la nouvelle date limite." });
    } catch (submitError) {
      setState({ status: "error", text: submitError instanceof Error ? submitError.message : "Envoi impossible." });
    }
  }

  return (
    <div className="rec-modal-backdrop" onClick={onClose}>
      <form className="rec-card rec-modal" role="dialog" aria-modal="true" aria-labelledby="extension-title" onSubmit={submit} onClick={(event) => event.stopPropagation()}>
        <div className="rec-modal-head">
          <h2 id="extension-title"><CalendarPlus size={20} /> Prolonger l’offre</h2>
          <button type="button" className="rec-modal-close" onClick={onClose} aria-label="Fermer"><X size={18} /></button>
        </div>
        <p className="rec-muted">
          « {decodeEntities(offer.title)} » — date limite actuelle : {offer.deadline ? formatDate(offer.deadline) : "non précisée"}.
          La prolongation part de cette date (ou d’aujourd’hui si elle est passée).
        </p>
        {state.status === "ok" ? (
          <>
            <p className="rec-success" role="status"><CircleCheck size={16} /> {state.text}</p>
            <button type="button" className="pub-btn pub-btn-gold" onClick={onSent}>Fermer</button>
          </>
        ) : (
          <>
            <div className="rec-plans" role="radiogroup" aria-label="Durée de la prolongation">
              {EXTENSION_DAYS.map((value) => (
                <label key={value} className={`rec-plan${days === value ? " is-active" : ""}`}>
                  <input type="radio" name="days" value={value} checked={days === value} onChange={() => setDays(value)} />
                  <strong>{value} jours</strong>
                  <span>Gratuit</span>
                </label>
              ))}
            </div>
            {state.status === "error" && <p className="rec-alert" role="alert"><TriangleAlert size={16} /> {state.text}</p>}
            <button className="pub-btn pub-btn-gold" type="submit" disabled={state.status === "pending"}>
              <CalendarPlus size={16} /> {state.status === "pending" ? "Envoi…" : `Demander ${days} jours de plus`}
            </button>
          </>
        )}
      </form>
    </div>
  );
}

// Demande de mise « à la une » : durée et prix, envoyée à Carrières RDC (paiement ensuite, hors du site).
function FeaturedRequest({ offer, onClose, onSent }: { offer: Offer; onClose: () => void; onSent: () => void }) {
  const [days, setDays] = useState(7);
  const [state, setState] = useState<{ status: "idle" | "pending" | "ok" | "error"; text: string }>({ status: "idle", text: "" });

  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setState({ status: "pending", text: "" });
    try {
      await apiRequest(`/recruiter/offers/${encodeURIComponent(String(offer.id))}/featured-request`, {
        method: "POST",
        headers: recruiterHeaders(),
        body: JSON.stringify({ days }),
      });
      setState({ status: "ok", text: "Demande envoyée. Nous vous contactons très vite pour le paiement ; vous recevez aussi une confirmation par e-mail." });
    } catch (submitError) {
      setState({ status: "error", text: submitError instanceof Error ? submitError.message : "Envoi impossible." });
    }
  }

  return (
    <div className="rec-modal-backdrop" onClick={onClose}>
      <form className="rec-card rec-modal" role="dialog" aria-modal="true" aria-labelledby="featured-title" onSubmit={submit} onClick={(event) => event.stopPropagation()}>
        <div className="rec-modal-head">
          <h2 id="featured-title"><Star size={20} /> Mettre à la une</h2>
          <button type="button" className="rec-modal-close" onClick={onClose} aria-label="Fermer"><X size={18} /></button>
        </div>
        <p className="rec-muted">
          « {decodeEntities(offer.title)} » passe en tête des listes de Carrières RDC, avec un badge doré, et en premier dans nos
          alertes e-mail. Le résultat apparaît dans votre bilan.
        </p>
        {state.status === "ok" ? (
          <>
            <p className="rec-success" role="status"><CircleCheck size={16} /> {state.text}</p>
            <button type="button" className="pub-btn pub-btn-gold" onClick={onSent}>Fermer</button>
          </>
        ) : (
          <>
            <div className="rec-plans" role="radiogroup" aria-label="Durée">
              {FEATURED_PLANS.map((plan) => (
                <label key={plan.days} className={`rec-plan${days === plan.days ? " is-active" : ""}`}>
                  <input type="radio" name="days" value={plan.days} checked={days === plan.days} onChange={() => setDays(plan.days)} />
                  <strong>{plan.days} jours</strong>
                  <span>{plan.price} $</span>
                </label>
              ))}
            </div>
            <p className="rec-muted">Paiement par Mobile Money ou virement : nous vous recontactons après votre demande. Rien n’est dû tant que la mise à la une n’est pas activée.</p>
            {state.status === "error" && <p className="rec-alert" role="alert"><TriangleAlert size={16} /> {state.text}</p>}
            <button className="pub-btn pub-btn-gold" type="submit" disabled={state.status === "pending"}>
              <Star size={16} /> {state.status === "pending" ? "Envoi…" : `Demander ${days} jours à la une`}
            </button>
          </>
        )}
      </form>
    </div>
  );
}

/**
 * Réception des candidatures pas encore activée : un bouton envoie la demande à l'administrateur
 * (message enregistré dans l'admin et alerte e-mail, comme le formulaire de contact du site).
 */
function ApplicationsActivation({ organization, email, contact }: { organization: string; email: string; contact: string }) {
  const storageKey = `carrieres-candidatures-demande:${email}`;
  const [state, setState] = useState<{ status: "idle" | "pending" | "ok" | "error"; text: string }>({ status: "idle", text: "" });
  useEffect(() => {
    try {
      if (localStorage.getItem(storageKey)) {
        const timer = window.setTimeout(() => setState({ status: "ok", text: "Demande envoyée : nous activons la réception des candidatures et vous prévenons par e-mail." }), 0);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // stockage indisponible
    }
  }, [storageKey]);

  async function request() {
    setState({ status: "pending", text: "" });
    try {
      await apiRequest("/messages", {
        method: "POST",
        body: JSON.stringify({
          name: `${organization} (espace recruteur)`,
          email,
          subject: `Activer la réception des candidatures — ${organization}`,
          message: `${contact || organization} demande l’activation de la réception des candidatures sur le site pour ${organization}, depuis son espace recruteur.`,
        }),
      });
      try {
        localStorage.setItem(storageKey, String(Date.now()));
      } catch {
        // stockage indisponible
      }
      setState({ status: "ok", text: "Demande envoyée : nous activons la réception des candidatures et vous prévenons par e-mail." });
    } catch (requestError) {
      setState({ status: "error", text: requestError instanceof Error ? requestError.message : "Envoi impossible, réessayez dans un instant." });
    }
  }

  return (
    <section className="rec-card" id="candidatures">
      <div className="rec-card-row">
        <h2 className="rec-card-title">
          <Inbox size={18} /> Candidatures
        </h2>
        {state.status !== "ok" && (
          <button type="button" className="pub-btn pub-btn-navy" onClick={() => void request()} disabled={state.status === "pending"}>
            {state.status === "pending" ? "Envoi…" : "Activer la réception des candidatures"}
          </button>
        )}
      </div>
      <p className="rec-muted">
        Recevez les candidatures directement ici : les candidats postulent sur la page de votre offre, avec leur CV, et vous
        les triez dans votre espace (présélection, entretien, notes).
      </p>
      {state.text && (
        <p className={state.status === "ok" ? "rec-success" : "rec-alert"} role="status">
          {state.status === "ok" ? <CircleCheck size={16} /> : <TriangleAlert size={16} />} {state.text}
        </p>
      )}
    </section>
  );
}

function PasswordForm() {
  const [state, setState] = useState<{ status: "idle" | "pending" | "ok" | "error"; text: string }>({ status: "idle", text: "" });

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (values.get("password") !== values.get("confirm")) {
      setState({ status: "error", text: "Les deux nouveaux mots de passe ne sont pas identiques." });
      return;
    }
    setState({ status: "pending", text: "" });
    try {
      await apiRequest("/recruiter/password", {
        method: "POST",
        headers: recruiterHeaders(),
        body: JSON.stringify({ current: values.get("current"), password: values.get("password") }),
      });
      form.reset();
      setState({ status: "ok", text: "Mot de passe modifié." });
    } catch (submitError) {
      setState({ status: "error", text: submitError instanceof Error ? submitError.message : "Modification impossible." });
    }
  }

  return (
    <form className="rec-card" onSubmit={submit}>
      <h2 className="rec-card-title">
        <KeyRound size={18} /> Changer mon mot de passe
      </h2>
      <div className="rec-fields-row">
      <label className="rec-field">
        <span>Mot de passe actuel</span>
        <input name="current" type="password" required autoComplete="current-password" />
      </label>
      <label className="rec-field">
        <span>Nouveau mot de passe (8 caractères minimum)</span>
        <input name="password" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      <label className="rec-field">
        <span>Confirmer le nouveau mot de passe</span>
        <input name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </label>
      </div>
      {state.text && (
        <p className={state.status === "ok" ? "rec-success" : "rec-alert"} role="status">
          {state.status === "ok" ? <CircleCheck size={16} /> : <TriangleAlert size={16} />} {state.text}
        </p>
      )}
      <button className="pub-btn pub-btn-outline rec-btn-start" type="submit" disabled={state.status === "pending"}>
        {state.status === "pending" ? "Enregistrement…" : "Enregistrer"}
      </button>
    </form>
  );
}

/** Lien d'accès envoyé par l'administrateur : le recruteur choisit son mot de passe, puis entre dans son espace. */
export function RecruiterActivate({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState(token ? "" : "Lien incomplet. Ouvrez le lien reçu en entier, ou demandez-en un nouveau.");
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (values.get("password") !== values.get("confirm")) {
      setError("Les deux mots de passe ne sont pas identiques.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const result = await apiRequest<{ token: string }>("/recruiter/activate", {
        method: "POST",
        body: JSON.stringify({ token, password: values.get("password") }),
      });
      setRecruiterToken(result.token);
      router.replace("/espace-recruteur");
    } catch (activateError) {
      setError(activateError instanceof Error ? activateError.message : "Activation impossible.");
      setPending(false);
    }
  }

  return (
    <div className="rec-wrap rec-narrow">
      <form className="rec-card" onSubmit={submit}>
        <h2>
          <KeyRound size={20} /> Choisissez votre mot de passe
        </h2>
        <p className="rec-muted">Il vous servira à vous connecter à votre espace recruteur, avec votre adresse e-mail.</p>
        <label className="rec-field">
          <span>Mot de passe (8 caractères minimum)</span>
          <input name="password" type="password" required minLength={8} autoComplete="new-password" disabled={!token} />
        </label>
        <label className="rec-field">
          <span>Confirmer le mot de passe</span>
          <input name="confirm" type="password" required minLength={8} autoComplete="new-password" disabled={!token} />
        </label>
        {error && (
          <p className="rec-alert" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}
        <button className="pub-btn pub-btn-gold pub-btn-block" type="submit" disabled={pending || !token}>
          {pending ? "Activation…" : "Activer mon espace"}
        </button>
        <p className="rec-muted">
          Lien expiré ? Demandez-en un nouveau à <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </form>
    </div>
  );
}
