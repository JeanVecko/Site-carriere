"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  BellRing,
  CalendarClock,
  Eye,
  FileText,
  Handshake,
  Mail,
  MousePointerClick,
  Phone,
  Plus,
  ReceiptText,
  Search,
  Send,
  Trash2,
  TriangleAlert,
  BarChart3,
  BriefcaseBusiness,
} from "lucide-react";
import { adminHeaders, apiRequest, formatDate } from "../lib/api";
import {
  CONVENTION_START,
  PARTNER_BILLING,
  PARTNER_STAGES,
  Partner,
  PartnerBilling,
  PartnerCurrency,
  PartnerDetail,
  PartnerNote,
  PartnerStage,
  addDays,
  billingPer,
  formatMoney,
  partnerDocHref,
  partnerReminders,
  stageLabel,
  todayKinshasa,
} from "../lib/partners";
import { confirmDialog } from "./Dialogs";

type Toast = (toast: { type: "success" | "error"; text: string }) => void;
type Organization = { id: number | string; name: string };
type Form = {
  name: string;
  organization_id: string;
  stage: PartnerStage;
  contact_name: string;
  contact_role: string;
  phone: string;
  email: string;
  next_action: string;
  next_action_on: string;
  formula: string;
  amount: string;
  currency: PartnerCurrency;
  billing: PartnerBilling;
  starts_on: string;
  ends_on: string;
};

const EMPTY: Form = {
  name: "",
  organization_id: "",
  stage: "prospect",
  contact_name: "",
  contact_role: "",
  phone: "",
  email: "",
  next_action: "",
  next_action_on: "",
  formula: "",
  amount: "",
  currency: "USD",
  billing: "annuel",
  starts_on: "",
  ends_on: "",
};

const toForm = (partner: Partner): Form => ({
  name: partner.name,
  organization_id: partner.organization_id ? String(partner.organization_id) : "",
  stage: partner.stage,
  contact_name: partner.contact_name,
  contact_role: partner.contact_role,
  phone: partner.phone,
  email: partner.email,
  next_action: partner.next_action,
  next_action_on: partner.next_action_on || "",
  formula: partner.formula,
  amount: partner.amount === null ? "" : String(partner.amount),
  currency: partner.currency,
  billing: partner.billing,
  starts_on: partner.starts_on || "",
  ends_on: partner.ends_on || "",
});

const number = (value?: number) => Number(value || 0).toLocaleString("fr-FR");
const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

// Partenaires et conventions : carnet de suivi commercial de l'administrateur (rien n'est public, aucun e-mail ne part).
export default function AdminPartners({ organizations, setToast }: { organizations: Organization[]; setToast: Toast }) {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stage, setStage] = useState<PartnerStage | "all">("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<PartnerDetail | "new" | null>(null);

  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    apiRequest<Partner[]>("/admin/partners", { headers: adminHeaders() })
      .then((rows) => {
        if (!active) return;
        setPartners(rows);
        setError("");
      })
      .catch((loadError) => active && setError(errorText(loadError, "Chargement impossible.")))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [version]);

  async function openPartner(id: number) {
    try {
      setOpen(await apiRequest<PartnerDetail>(`/admin/partners/${id}`, { headers: adminHeaders() }));
      window.scrollTo({ top: 0 });
    } catch (openError) {
      setToast({ type: "error", text: errorText(openError, "Partenaire introuvable.") });
    }
  }

  const reminders = useMemo(() => partnerReminders(partners), [partners]);
  const counts = useMemo(() => {
    const result: Record<string, number> = { all: partners.length };
    for (const partner of partners) result[partner.stage] = (result[partner.stage] || 0) + 1;
    return result;
  }, [partners]);
  const signedTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const partner of partners) {
      if (partner.stage === "signe" && partner.amount) totals[partner.currency] = (totals[partner.currency] || 0) + partner.amount;
    }
    return Object.entries(totals).map(([currency, amount]) => formatMoney(amount, currency as PartnerCurrency));
  }, [partners]);
  const shown = partners.filter((partner) => {
    if (stage !== "all" && partner.stage !== stage) return false;
    const text = `${partner.name} ${partner.contact_name} ${partner.email} ${partner.phone}`.toLowerCase();
    return !query.trim() || text.includes(query.trim().toLowerCase());
  });

  if (open) {
    return (
      <PartnerEditor
        key={open === "new" ? "new" : open.id}
        initial={open === "new" ? null : open}
        organizations={organizations}
        setToast={setToast}
        onClose={() => {
          setOpen(null);
          reload();
        }}
        onSaved={(saved) => {
          reload();
          void openPartner(saved.id);
        }}
      />
    );
  }

  return (
    <div className="adm-partners">
      <section className="adm-card">
        <header className="adm-card-header adm-articles-head">
          <div>
            <h2>Partenaires et conventions</h2>
            <p>
              Votre suivi des organisations, du premier contact à la convention signée. Visible par vous seul : rien n’est publié et aucun e-mail n’est envoyé.
            </p>
          </div>
          <button type="button" className="adm-btn adm-btn-primary" onClick={() => setOpen("new")}>
            <Plus size={16} /> Nouveau partenaire
          </button>
        </header>

        <div className="adm-partner-pipeline" role="tablist" aria-label="Étapes">
          {[{ id: "all" as const, label: "Tous" }, ...PARTNER_STAGES].map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={stage === item.id}
              className={`is-${item.id}${stage === item.id ? " is-active" : ""}`}
              onClick={() => setStage(item.id)}
            >
              <strong>{counts[item.id] || 0}</strong>
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        {signedTotals.length > 0 && (
          <p className="adm-partner-total">
            <Handshake size={16} /> Conventions signées : <strong>{signedTotals.join(" + ")}</strong>
          </p>
        )}
      </section>

      {reminders.length > 0 && (
        <section className="adm-card adm-partner-reminders">
          <header className="adm-card-header">
            <h2>
              <BellRing size={17} /> À faire
            </h2>
          </header>
          <ul>
            {reminders.map((item) => (
              <li key={`${item.kind}-${item.partner.id}`} className={item.kind === "action" && item.late > 0 ? "is-late" : undefined}>
                {item.kind === "action" ? <CalendarClock size={18} /> : <FileText size={18} />}
                <div>
                  <strong>{item.partner.name}</strong>
                  <span>{item.text}</span>
                  <small>
                    {item.kind === "action"
                      ? item.late > 0
                        ? `Prévu le ${formatDate(item.day)} · en retard de ${item.late} jour${item.late > 1 ? "s" : ""}`
                        : "Aujourd’hui"
                      : `Fin le ${formatDate(item.day)}`}
                    {item.partner.phone ? ` · ${item.partner.phone}` : ""}
                  </small>
                </div>
                <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void openPartner(item.partner.id)}>
                  Ouvrir
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="adm-card">
        <div className="adm-partner-search">
          <Search size={16} />
          <input type="search" placeholder="Rechercher une organisation, un contact…" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Rechercher" />
        </div>
        {error && (
          <p className="adm-alert adm-alert-error" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}
        {loading && !partners.length ? (
          <p className="adm-muted">Chargement…</p>
        ) : partners.length === 0 ? (
          <div className="adm-partner-empty">
            <Handshake size={28} />
            <p>
              Aucun partenaire pour le moment. Ajoutez la première organisation que vous avez contactée : vous suivrez ici vos échanges, vos relances et sa convention.
            </p>
          </div>
        ) : shown.length === 0 ? (
          <p className="adm-muted">Aucun partenaire ne correspond.</p>
        ) : (
          <ul className="adm-partner-list">
            {shown.map((partner) => (
              <li key={partner.id}>
                <button type="button" onClick={() => void openPartner(partner.id)}>
                  <div className="adm-partner-main">
                    <span className={`adm-partner-stage is-${partner.stage}`}>{stageLabel(partner.stage)}</span>
                    <strong>{partner.name}</strong>
                    <small>
                      {[partner.contact_name, partner.contact_role].filter(Boolean).join(", ") || "Contact à préciser"}
                      {partner.phone ? ` · ${partner.phone}` : ""}
                    </small>
                    {partner.last_note && <em>« {partner.last_note.length > 110 ? `${partner.last_note.slice(0, 109)}…` : partner.last_note} »</em>}
                  </div>
                  <div className="adm-partner-side">
                    {partner.amount !== null && (
                      <span className="adm-partner-money">
                        {formatMoney(partner.amount, partner.currency)} <small>{billingPer(partner.billing)}</small>
                      </span>
                    )}
                    {partner.next_action_on && partner.stage !== "refus" && (
                      <span className={`adm-partner-next${partner.next_action_on <= todayKinshasa() ? " is-due" : ""}`}>
                        <CalendarClock size={14} /> {formatDate(partner.next_action_on)}
                      </span>
                    )}
                    <span className="adm-partner-stats" title="Offres · consultations · clics « Postuler »">
                      <BriefcaseBusiness size={13} /> {number(partner.offers)} <Eye size={13} /> {number(partner.views)} <MousePointerClick size={13} /> {number(partner.applies)}
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function PartnerEditor({
  initial,
  organizations,
  setToast,
  onClose,
  onSaved,
}: {
  initial: PartnerDetail | null;
  organizations: Organization[];
  setToast: Toast;
  onClose: () => void;
  onSaved: (partner: Partner) => void;
}) {
  const [form, setForm] = useState<Form>(initial ? toForm(initial) : EMPTY);
  const [notes, setNotes] = useState<PartnerNote[]>(initial?.notes || []);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const update = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const today = todayKinshasa();
  const sortedOrganizations = [...organizations].sort((a, b) => a.name.localeCompare(b.name, "fr"));

  async function save() {
    setError("");
    if (!form.name.trim()) {
      setError("Indiquez le nom de l’organisation.");
      return;
    }
    setSaving(true);
    try {
      const saved = await apiRequest<Partner>(initial ? `/admin/partners/${initial.id}` : "/admin/partners", {
        method: initial ? "PUT" : "POST",
        headers: adminHeaders(),
        body: JSON.stringify(form),
      });
      setToast({ type: "success", text: initial ? "Fiche enregistrée." : "Partenaire ajouté." });
      onSaved(saved);
    } catch (saveError) {
      setError(errorText(saveError, "Enregistrement impossible."));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!initial) return;
    const ok = await confirmDialog({
      tone: "danger",
      title: "Supprimer ce partenaire ?",
      message: `La fiche « ${initial.name} » et toutes ses notes seront supprimées définitivement. Ses offres publiées ne sont pas touchées.`,
      confirmLabel: "Supprimer",
    });
    if (!ok) return;
    try {
      await apiRequest(`/admin/partners/${initial.id}`, { method: "DELETE", headers: adminHeaders() });
      setToast({ type: "success", text: "Partenaire supprimé." });
      onClose();
    } catch (removeError) {
      setToast({ type: "error", text: errorText(removeError, "Suppression impossible.") });
    }
  }

  async function addNote() {
    if (!initial || !note.trim()) return;
    try {
      const created = await apiRequest<PartnerNote>(`/admin/partners/${initial.id}/notes`, { method: "POST", headers: adminHeaders(), body: JSON.stringify({ body: note }) });
      setNotes((current) => [created, ...current]);
      setNote("");
    } catch (noteError) {
      setToast({ type: "error", text: errorText(noteError, "Note non enregistrée.") });
    }
  }

  async function removeNote(item: PartnerNote) {
    if (!initial) return;
    if (!(await confirmDialog({ tone: "danger", title: "Supprimer cette note ?", message: "Elle sera supprimée définitivement.", confirmLabel: "Supprimer" }))) return;
    try {
      await apiRequest(`/admin/partners/${initial.id}/notes/${item.id}`, { method: "DELETE", headers: adminHeaders() });
      setNotes((current) => current.filter((entry) => entry.id !== item.id));
    } catch (noteError) {
      setToast({ type: "error", text: errorText(noteError, "Suppression impossible.") });
    }
  }

  return (
    <div className="adm-partners">
      <div className="adm-article-editor-bar">
        <button type="button" className="adm-btn adm-btn-ghost" onClick={onClose}>
          <ArrowLeft size={16} /> Tous les partenaires
        </button>
        {initial && <span className={`adm-partner-stage is-${initial.stage}`}>{stageLabel(initial.stage)}</span>}
      </div>

      <div className="adm-partner-layout">
        <section className="adm-card adm-partner-form">
          <header className="adm-card-header">
            <h2>{initial ? initial.name : "Nouveau partenaire"}</h2>
          </header>

          <h3>Organisation</h3>
          <div className="adm-row">
            <label className="adm-field">
              <span>Nom de l’organisation *</span>
              <input value={form.name} maxLength={120} onChange={(event) => update({ name: event.target.value })} placeholder="Ex. : ONG Espoir" />
              <small>Les offres publiées sous ce nom sont comptées dans son bilan.</small>
            </label>
            <label className="adm-field">
              <span>Étape</span>
              <select value={form.stage} onChange={(event) => update({ stage: event.target.value as PartnerStage })}>
                {PARTNER_STAGES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {sortedOrganizations.length > 0 && (
            <label className="adm-field">
              <span>Espace recruteur rattaché (facultatif)</span>
              <select value={form.organization_id} onChange={(event) => update({ organization_id: event.target.value })}>
                <option value="">Aucun</option>
                {sortedOrganizations.map((organization) => (
                  <option key={organization.id} value={String(organization.id)}>
                    {organization.name}
                  </option>
                ))}
              </select>
              <small>Ses offres sont alors aussi comptées, même publiées sous un autre nom.</small>
            </label>
          )}

          <h3>Contact</h3>
          <div className="adm-row">
            <label className="adm-field">
              <span>Nom du contact</span>
              <input value={form.contact_name} maxLength={120} onChange={(event) => update({ contact_name: event.target.value })} />
            </label>
            <label className="adm-field">
              <span>Fonction</span>
              <input value={form.contact_role} maxLength={120} onChange={(event) => update({ contact_role: event.target.value })} placeholder="Ex. : Responsable RH" />
            </label>
            <label className="adm-field">
              <span>Téléphone</span>
              <input type="tel" value={form.phone} maxLength={40} onChange={(event) => update({ phone: event.target.value })} />
            </label>
            <label className="adm-field">
              <span>E-mail</span>
              <input type="email" value={form.email} maxLength={160} onChange={(event) => update({ email: event.target.value })} />
            </label>
          </div>
          {(form.phone || form.email) && (
            <div className="adm-partner-contact">
              {form.phone && (
                <a className="adm-btn adm-btn-ghost" href={`tel:${form.phone.replace(/[^\d+]/g, "")}`}>
                  <Phone size={15} /> Appeler
                </a>
              )}
              {form.phone && (
                <a className="adm-btn adm-btn-ghost" href={`https://wa.me/${form.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">
                  <Send size={15} /> WhatsApp
                </a>
              )}
              {form.email && (
                <a className="adm-btn adm-btn-ghost" href={`mailto:${form.email}`}>
                  <Mail size={15} /> Écrire
                </a>
              )}
            </div>
          )}

          <h3>Prochaine relance</h3>
          <div className="adm-row">
            <label className="adm-field">
              <span>À faire</span>
              <input value={form.next_action} maxLength={200} onChange={(event) => update({ next_action: event.target.value })} placeholder="Ex. : Rappeler pour la réponse du directeur" />
            </label>
            <label className="adm-field">
              <span>Le</span>
              <input type="date" value={form.next_action_on} onChange={(event) => update({ next_action_on: event.target.value })} />
              <span className="adm-partner-quick">
                {[
                  ["Demain", 1],
                  ["Dans 3 jours", 3],
                  ["Dans 1 semaine", 7],
                  ["Dans 2 semaines", 14],
                ].map(([label, days]) => (
                  <button key={label} type="button" onClick={() => update({ next_action_on: addDays(today, Number(days)) })}>
                    {label}
                  </button>
                ))}
                {form.next_action_on && (
                  <button type="button" onClick={() => update({ next_action_on: "", next_action: "" })}>
                    Aucune
                  </button>
                )}
              </span>
            </label>
          </div>

          <h3>Convention</h3>
          <div className="adm-row">
            <label className="adm-field adm-partner-amount-field">
              <span>Formule</span>
              <input value={form.formula} maxLength={120} onChange={(event) => update({ formula: event.target.value })} placeholder="Ex. : Partenaire annuel" />
            </label>
            <div className="adm-field adm-partner-amount-field">
              <span>Montant</span>
              <div className="adm-partner-amount">
                <input inputMode="decimal" value={form.amount} onChange={(event) => update({ amount: event.target.value.replace(/[^\d.,]/g, "") })} placeholder="0" />
                <select value={form.currency} onChange={(event) => update({ currency: event.target.value as PartnerCurrency })} aria-label="Devise">
                  <option value="USD">USD</option>
                  <option value="CDF">CDF</option>
                </select>
                <select value={form.billing} onChange={(event) => update({ billing: event.target.value as PartnerBilling })} aria-label="Périodicité">
                  {PARTNER_BILLING.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="adm-field">
              <span>Début</span>
              <input type="date" value={form.starts_on} onChange={(event) => update({ starts_on: event.target.value })} />
              {form.starts_on !== CONVENTION_START && (
                <span className="adm-partner-quick">
                  <button type="button" onClick={() => update({ starts_on: CONVENTION_START, ends_on: form.ends_on || "2027-12-31" })}>
                    1er janvier 2027
                  </button>
                </span>
              )}
            </label>
            <label className="adm-field">
              <span>Fin</span>
              <input type="date" value={form.ends_on} min={form.starts_on || undefined} onChange={(event) => update({ ends_on: event.target.value })} />
            </label>
          </div>

          {error && (
            <p className="adm-alert adm-alert-error" role="alert">
              <TriangleAlert size={16} /> {error}
            </p>
          )}
          <div className="adm-form-actions">
            {initial && (
              <button type="button" className="adm-btn adm-btn-danger-ghost" onClick={() => void remove()}>
                <Trash2 size={15} /> Supprimer
              </button>
            )}
            <button type="button" className="adm-btn adm-btn-primary" disabled={saving} onClick={() => void save()}>
              {saving ? "Enregistrement…" : initial ? "Enregistrer" : "Ajouter le partenaire"}
            </button>
          </div>
        </section>

        <aside className="adm-partner-aside">
          {initial ? (
            <>
              <section className="adm-card">
                <header className="adm-card-header">
                  <h2>Documents à imprimer</h2>
                </header>
                <p className="adm-muted">Ils s’ouvrent dans un nouvel onglet, prêts à enregistrer en PDF. Vous les envoyez vous-même.</p>
                <div className="adm-partner-docs">
                  <a href={partnerDocHref(initial.id, "bilan")} target="_blank" rel="noreferrer">
                    <BarChart3 size={18} /> <span><strong>Bilan</strong><small>Offres, vues et candidatures sur une période</small></span>
                  </a>
                  <a href={partnerDocHref(initial.id, "proposition")} target="_blank" rel="noreferrer">
                    <Handshake size={18} /> <span><strong>Proposition de convention</strong><small>Avantages, formule et conditions</small></span>
                  </a>
                  <a href={partnerDocHref(initial.id, "facture")} target="_blank" rel="noreferrer">
                    <ReceiptText size={18} /> <span><strong>Facture</strong><small>Préremplie avec la convention</small></span>
                  </a>
                </div>
                <p className="adm-muted adm-partner-docs-note">Enregistrez la fiche avant d’ouvrir un document pour qu’il reprenne vos dernières modifications.</p>
              </section>

              <section className="adm-card">
                <header className="adm-card-header">
                  <h2>Notes et échanges</h2>
                </header>
                <label className="adm-field">
                  <span className="pub-sr-only">Nouvelle note</span>
                  <textarea rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ex. : Appel avec la responsable RH, elle attend la validation du directeur." />
                </label>
                <div className="adm-form-actions">
                  <button type="button" className="adm-btn adm-btn-primary" disabled={!note.trim()} onClick={() => void addNote()}>
                    <Plus size={15} /> Ajouter la note
                  </button>
                </div>
                {notes.length === 0 ? (
                  <p className="adm-muted">Aucune note pour le moment.</p>
                ) : (
                  <ul className="adm-partner-notes">
                    {notes.map((item) => (
                      <li key={item.id}>
                        <div>
                          <small>{new Date(item.created_at).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })}</small>
                          <p>{item.body}</p>
                        </div>
                        <button type="button" className="adm-icon-btn adm-icon-danger" onClick={() => void removeNote(item)} title="Supprimer la note" aria-label="Supprimer la note">
                          <Trash2 size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          ) : (
            <section className="adm-card">
              <p className="adm-muted">Après l’ajout, vous pourrez noter vos échanges et imprimer le bilan, la proposition de convention et la facture.</p>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
