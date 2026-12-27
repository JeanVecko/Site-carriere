"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Award, ChevronDown, Download, FileSpreadsheet, Inbox, Mail, Phone, Save, Send, SlidersHorizontal, TriangleAlert, Users } from "lucide-react";
import RecruiterCriteria from "./RecruiterCriteria";
import RecruiterMessage from "./RecruiterMessage";
import {
  API_BASE,
  APPLICATION_STATUSES,
  CONTACT_EMAIL,
  apiRequest,
  decodeEntities,
  formatDate,
  recruiterHeaders,
  MATCH_GROUPS,
  MESSAGE_KINDS,
  educationLabel,
  matchGroup,
  type ApplicationStatus,
  type JobApplication,
} from "../lib/api";

type OfferRef = { id: number | string; title: string; applications?: number; hidden?: boolean };

const statusLabel = (value: ApplicationStatus) => APPLICATION_STATUSES.find((entry) => entry.value === value)?.label || value;
const whatsappHref = (phone: string) => {
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("0")) digits = `243${digits.slice(1)}`;
  if (digits.length === 9) digits = `243${digits}`;
  return `https://wa.me/${digits}`;
};

// Export pour Excel : CSV séparé par des points-virgules, avec BOM (accents lus correctement par Excel en français).
function exportCsv(list: JobApplication[], organization: string) {
  const cell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
  const rows = [
    ["Score", "Date", "Offre", "Nom", "E-mail", "Téléphone", "Niveau d’études", "Années d’expérience", "Statut", "Recommandé par Carrières RDC", "Message", "Note interne"],
    ...list.map((item) => [
      item.match_score === null ? "Non calculable" : `${item.match_score} %`,
      formatDate(item.created_at),
      decodeEntities(item.offer_title),
      item.full_name,
      item.email,
      item.phone,
      educationLabel(item.education_level),
      item.experience_years ?? "",
      statusLabel(item.status),
      item.source === "carrieres" ? "Oui" : "",
      item.message,
      item.recruiter_note,
    ]),
  ];
  const blob = new Blob([`﻿${rows.map((row) => row.map(cell).join(";")).join("\r\n")}`], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `candidatures-${organization.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

/** Onglet « Candidatures » de l'espace recruteur : candidatures reçues sur le site pour les offres de l'entreprise. */
export default function RecruiterApplications({
  enabled,
  organization,
  offers,
  onChange,
}: {
  enabled: boolean;
  organization: string;
  offers: OfferRef[];
  onChange: () => void;
}) {
  const [list, setList] = useState<JobApplication[] | null>(null);
  const [error, setError] = useState("");
  const [offer, setOffer] = useState("");
  const [status, setStatus] = useState("");
  const [onlyRecommended, setOnlyRecommended] = useState(false);
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [editingCriteria, setEditingCriteria] = useState(false);

  const load = useCallback(async () => {
    try {
      setList(await apiRequest<JobApplication[]>("/recruiter/applications", { headers: recruiterHeaders() }));
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Candidatures indisponibles.");
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [enabled, load]);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (list || []).filter(
      (item) =>
        (!offer || String(item.announcement_id) === offer) &&
        (!status || item.status === status) &&
        (!onlyRecommended || item.source === "carrieres") &&
        (!group || matchGroup(item.match_score) === group) &&
        (!term || `${item.full_name} ${item.email} ${item.phone}`.toLowerCase().includes(term))
    )
      // Meilleurs scores d'abord ; CV non lisibles à la fin ; à score égal, la plus récente.
      .sort((a, b) => (b.match_score ?? -1) - (a.match_score ?? -1) || b.created_at.localeCompare(a.created_at));
  }, [list, offer, status, onlyRecommended, group, search]);

  const replace = (updated: JobApplication) => setList((current) => (current || []).map((item) => (item.id === updated.id ? updated : item)));

  if (!enabled && !(list && list.length)) {
    return (
      <section className="rec-card rap-intro" id="candidatures">
        <h2 className="rec-card-title">
          <Inbox size={18} /> Candidatures
        </h2>
        <p className="rec-muted">
          Recevez les candidatures directement ici : les candidats postulent sur la page de votre offre, avec leur CV, et vous
          les triez dans votre espace (présélection, entretien, notes). C’est gratuit. Pour l’activer, écrivez-nous à{" "}
          <a href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(`Activer les candidatures sur le site — ${organization}`)}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>
    );
  }

  const total = list?.length || 0;
  const unseen = (list || []).filter((item) => !item.seen_at).length;

  return (
    <section className="rec-card rec-flush rap" id="candidatures" aria-labelledby="rap-title">
      <div className="rap-head">
        <h2 className="rec-card-title" id="rap-title">
          <Users size={18} /> Candidatures
          {total > 0 && <span className="rap-count">{total}</span>}
          {unseen > 0 && <span className="rap-new">{unseen} nouvelle{unseen > 1 ? "s" : ""}</span>}
        </h2>
        <div className="rap-head-actions">
          {offers.length > 0 && (
            <button type="button" className="pub-btn pub-btn-navy rec-btn-sm" onClick={() => setEditingCriteria(true)}>
              <SlidersHorizontal size={15} /> Critères de tri
            </button>
          )}
          {shown.length > 0 && (
            <button type="button" className="pub-btn pub-btn-outline rec-btn-sm" onClick={() => exportCsv(shown, organization)}>
              <FileSpreadsheet size={15} /> Exporter pour Excel
            </button>
          )}
        </div>
      </div>

      {error && (
        <p className="rec-alert rec-pad" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      )}

      {list === null && !error ? (
        <p className="rec-muted rec-pad">Chargement des candidatures…</p>
      ) : total === 0 ? (
        <p className="rec-muted rec-pad">
          Aucune candidature pour le moment. Les candidats postulent avec le formulaire de la page de vos offres ; chaque
          candidature arrive ici et vous recevez un e-mail.
        </p>
      ) : (
        <>
          <div className="rap-filters">
            <label className="rec-field">
              <span>Offre</span>
              <select value={offer} onChange={(event) => setOffer(event.target.value)}>
                <option value="">Toutes les offres</option>
                {offers
                  .filter((entry) => Number(entry.applications || 0) > 0)
                  .map((entry) => (
                    <option key={String(entry.id)} value={String(entry.id)}>
                      {decodeEntities(entry.title)} ({entry.applications})
                    </option>
                  ))}
              </select>
            </label>
            <label className="rec-field">
              <span>Statut</span>
              <select value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Tous</option>
                {APPLICATION_STATUSES.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="rec-field">
              <span>Score</span>
              <select value={group} onChange={(event) => setGroup(event.target.value)}>
                <option value="">Tous les scores</option>
                {MATCH_GROUPS.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="rec-field">
              <span>Rechercher</span>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nom, e-mail, téléphone" />
            </label>
            <label className="apf-consent rap-only">
              <input type="checkbox" checked={onlyRecommended} onChange={(event) => setOnlyRecommended(event.target.checked)} />
              <span>Recommandés par Carrières RDC</span>
            </label>
          </div>

          {shown.length === 0 ? (
            <p className="rec-muted rec-pad">Aucune candidature ne correspond à ces filtres.</p>
          ) : (
            <>
              <p className="rap-sortnote">
                Classement automatique d’après les critères de chaque offre (diplôme, expérience, compétences, langues). Il
                aide à trier : aucun candidat n’est écarté, et vous gardez la décision.
              </p>
              <ul className="rap-list">
                {MATCH_GROUPS.map((entry) => {
                  const items = shown.filter((item) => matchGroup(item.match_score) === entry.id);
                  if (!items.length) return null;
                  return [
                    <li key={`g-${entry.id}`} className={`rap-group is-${entry.id}`}>
                      <strong>{entry.label}</strong>
                      <span>{items.length} candidat{items.length > 1 ? "s" : ""}</span>
                    </li>,
                    ...items.map((item) => (
                      <ApplicationCard key={String(item.id)} item={item} organization={organization} onUpdated={(updated) => { replace(updated); onChange(); }} />
                    )),
                  ];
                })}
              </ul>
            </>
          )}
        </>
      )}
      {editingCriteria && (
        <RecruiterCriteria
          offers={offers.filter((entry) => !entry.hidden || Number(entry.applications || 0) > 0)}
          initialOffer={offer}
          onClose={() => setEditingCriteria(false)}
          onSaved={() => void load()}
        />
      )}
      <p className="rec-muted rap-foot">
        Les candidatures et les CV sont effacés automatiquement 6 mois après leur envoi. Pensez à exporter ou à télécharger ce
        que vous voulez garder.
      </p>
    </section>
  );
}

function ApplicationCard({ item, organization, onUpdated }: { item: JobApplication; organization: string; onUpdated: (item: JobApplication) => void }) {
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState(item.recruiter_note);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const recommended = item.source === "carrieres";
  const [showDetails, setShowDetails] = useState(false);
  const scoreClass = `is-${matchGroup(item.match_score)}`;

  async function update(body: { status?: ApplicationStatus; note?: string }, label: string) {
    setBusy(label);
    setError("");
    try {
      onUpdated(
        await apiRequest<JobApplication>(`/recruiter/applications/${encodeURIComponent(String(item.id))}`, {
          method: "PATCH",
          headers: recruiterHeaders(),
          body: JSON.stringify(body),
        })
      );
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Modification impossible.");
    } finally {
      setBusy("");
    }
  }

  async function downloadCv() {
    setBusy("cv");
    setError("");
    try {
      const response = await fetch(`${API_BASE}/recruiter/applications/${encodeURIComponent(String(item.id))}/cv`, { headers: recruiterHeaders() });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || "CV indisponible.");
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = item.cv_name || "CV.pdf";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
      if (!item.seen_at) onUpdated({ ...item, seen_at: new Date().toISOString() });
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "CV indisponible.");
    } finally {
      setBusy("");
    }
  }

  return (
    <li className={`rap-item${recommended ? " is-recommended" : ""}${item.seen_at ? "" : " is-unseen"}`}>
      <div className="rap-item-head">
        <div>
          <strong className="rap-name">
            {item.full_name}
            {!item.seen_at && <span className="rap-badge is-new">Nouveau</span>}
            {recommended && (
              <span className="rap-badge is-recommended">
                <Award size={13} aria-hidden="true" /> Recommandé par Carrières RDC
              </span>
            )}
          </strong>
          <small>
            {decodeEntities(item.offer_title)} · reçue le {formatDate(item.created_at)}
          </small>
        </div>
        <div className="rap-side">
        <span className={`rap-score ${scoreClass}`} title="Score du tri automatique">
          {item.match_score === null ? "—" : `${item.match_score} %`}
        </span>
        <label className="rap-status">
          <span className="sr-only">Statut</span>
          <select
            className={`is-${item.status}`}
            value={item.status}
            disabled={busy === "status"}
            onChange={(event) => void update({ status: event.target.value as ApplicationStatus }, "status")}
          >
            {APPLICATION_STATUSES.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        </div>
      </div>

      <div className="rap-contacts">
        {item.email && (
          <a href={`mailto:${item.email}`}>
            <Mail size={14} aria-hidden="true" /> {item.email}
          </a>
        )}
        {item.phone && (
          <>
            <a href={`tel:${item.phone.replace(/\s/g, "")}`}>
              <Phone size={14} aria-hidden="true" /> {item.phone}
            </a>
            <a href={whatsappHref(item.phone)} target="_blank" rel="noreferrer">
              WhatsApp
            </a>
          </>
        )}
      </div>

      {(item.education_level !== null || item.experience_years !== null) && (
        <p className="rap-declared">
          {educationLabel(item.education_level)}
          {item.education_level !== null && item.experience_years !== null ? " · " : ""}
          {item.experience_years !== null ? `${item.experience_years} an${item.experience_years > 1 ? "s" : ""} d’expérience` : ""}
        </p>
      )}

      {item.match_details && item.match_details.length > 0 && (
        <div className="rap-why">
          <button type="button" className="rap-why-toggle" aria-expanded={showDetails} onClick={() => setShowDetails((open) => !open)}>
            <ChevronDown size={15} aria-hidden="true" /> {item.match_score === null ? "Pourquoi pas de score ?" : "Pourquoi ce score ?"}
          </button>
          {showDetails && (
            <ul>
              {item.match_details.map((detail, index) => (
                <li key={index} className={detail.ok === true ? "is-ok" : detail.ok === "partial" ? "is-partial" : "is-no"}>
                  <span aria-hidden="true">{detail.ok === true ? "✓" : detail.ok === "partial" ? "≈" : "✗"}</span>
                  {detail.label}
                  {detail.required && <em>indispensable</em>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {recommended && item.recommendation && (
        <div className="rap-reco">
          <strong>Pourquoi nous recommandons ce profil</strong>
          <p>{item.recommendation}</p>
        </div>
      )}
      {item.message && <p className="rap-message">« {item.message} »</p>}

      <div className="rap-actions">
        {item.has_cv && (
          <button type="button" className="pub-btn pub-btn-gold rec-btn-sm" onClick={() => void downloadCv()} disabled={busy === "cv"}>
            <Download size={15} /> {busy === "cv" ? "Téléchargement…" : "Télécharger le CV"}
          </button>
        )}
        {(item.email || item.phone) && (
          <button type="button" className="pub-btn pub-btn-navy rec-btn-sm" onClick={() => setWriting(true)}>
            <Send size={15} /> Écrire au candidat
          </button>
        )}
        <label className="rap-note">
          <span className="sr-only">Note interne</span>
          <textarea
            rows={1}
            value={note}
            maxLength={2000}
            placeholder="Note interne (votre équipe seulement)"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        {note !== item.recruiter_note && (
          <button type="button" className="pub-btn pub-btn-outline rec-btn-sm" onClick={() => void update({ note }, "note")} disabled={busy === "note"}>
            <Save size={15} /> {busy === "note" ? "Enregistrement…" : "Enregistrer la note"}
          </button>
        )}
      </div>
      {item.last_message_at && (
        <p className="rap-sent">
          <Send size={13} aria-hidden="true" /> {MESSAGE_KINDS.find((entry) => entry.value === item.last_message_kind)?.label || "Message"} : e-mail envoyé le {formatDate(item.last_message_at)}
        </p>
      )}
      {error && (
        <p className="rec-alert" role="alert">
          <TriangleAlert size={16} /> {error}
        </p>
      )}
      {writing && (
        <RecruiterMessage
          item={item}
          organization={organization}
          whatsapp={item.phone ? whatsappHref(item.phone) : ""}
          onClose={() => setWriting(false)}
          onSent={(updated) => {
            setWriting(false);
            onUpdated(updated);
          }}
        />
      )}
    </li>
  );
}
