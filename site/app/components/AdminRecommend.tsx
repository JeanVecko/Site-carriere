"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Award, CircleCheck, FileText, TriangleAlert, X } from "lucide-react";
import { APPLICATION_STATUSES, EDUCATION_LEVELS, adminHeaders, apiRequest, decodeEntities, formatDate, type ApplicationStatus, type Recruiter } from "../lib/api";

type Summary = {
  offers: Array<{ id: number | string; title: string; deadline: string | null; open: boolean; applications: number; recommended: number }>;
  recommended: Array<{ id: number | string; announcement_id: number | string; offer_title: string; full_name: string; status: ApplicationStatus; seen: boolean; created_at: string }>;
};
type Notify = (toast: { type: "success" | "error"; text: string }) => void;

const CV_MAX_BYTES = 2 * 1024 * 1024;
const statusLabel = (value: ApplicationStatus) => APPLICATION_STATUSES.find((entry) => entry.value === value)?.label || value;

/** Admin : candidatures d'une entreprise partenaire en chiffres, et recommandation d'un candidat du réseau Carrières RDC.
 *  Les candidatures envoyées par les candidats restent invisibles ici : seule l'entreprise les lit. */
export default function AdminRecommend({ recruiter, notify, onClose, onSent }: { recruiter: Recruiter; notify: Notify; onClose: () => void; onSent: () => void }) {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [fileName, setFileName] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiRequest<Summary>(`/admin/recruiters/${recruiter.id}/applications`, { headers: adminHeaders() }));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Chargement impossible.");
    }
  }, [recruiter.id]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", close);
    };
  }, [load, onClose]);

  function pickFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setError("");
    if (file && (file.size > CV_MAX_BYTES || !/\.pdf$/i.test(file.name))) {
      event.target.value = "";
      setFileName("");
      return setError("Le CV doit être un PDF de 2 Mo au plus.");
    }
    setFileName(file?.name || "");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const file = fileInput.current?.files?.[0];
    if (!file) return setError("Joignez le CV du candidat en PDF.");
    setPending(true);
    setError("");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || "").replace(/^data:[^;]*;/, "data:application/pdf;"));
        reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
        reader.readAsDataURL(file);
      });
      await apiRequest(`/admin/announcements/${encodeURIComponent(String(values.get("offer")))}/recommendations`, {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({
          full_name: values.get("full_name"),
          email: values.get("email"),
          phone: values.get("phone"),
          recommendation: values.get("recommendation"),
          education_level: values.get("education_level") === "" ? null : Number(values.get("education_level")),
          experience_years: values.get("experience_years") === "" ? null : Number(values.get("experience_years")),
          consent: values.get("consent") === "on",
          cv: { name: file.name, dataUrl },
        }),
      });
      notify({ type: "success", text: `${values.get("full_name")} est recommandé(e) à ${recruiter.name}.` });
      form.current?.reset();
      setFileName("");
      onSent();
      await load();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Envoi impossible.");
    } finally {
      setPending(false);
    }
  }

  const openOffers = (data?.offers || []).filter((offer) => offer.open);
  const total = (data?.offers || []).reduce((sum, offer) => sum + offer.applications, 0);

  return (
    <div className="rec-modal-backdrop" onClick={onClose}>
      <div className="rec-card rec-modal adm-reco-modal" role="dialog" aria-modal="true" aria-labelledby="reco-title" onClick={(event) => event.stopPropagation()}>
        <div className="rec-modal-head">
          <h2 id="reco-title">
            <Award size={20} /> Candidatures · {recruiter.name}
          </h2>
          <button type="button" className="rec-modal-close" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>

        {!data ? (
          <p className="rec-muted">{error || "Chargement…"}</p>
        ) : (
          <>
            <p className="rec-muted">
              {total} candidature{total > 1 ? "s" : ""} reçue{total > 1 ? "s" : ""} au total. Vous ne voyez que les chiffres :
              les CV et les coordonnées des candidats ne sont visibles que par {recruiter.name}.
            </p>
            {data.offers.length > 0 && (
              <ul className="adm-reco-offers">
                {data.offers
                  .filter((offer) => offer.open || offer.applications > 0)
                  .map((offer) => (
                    <li key={String(offer.id)}>
                      <span>
                        {decodeEntities(offer.title)}
                        {!offer.open && <em> · clôturée</em>}
                      </span>
                      <strong>
                        {offer.applications}
                        {offer.recommended > 0 && <small> dont {offer.recommended} recommandé{offer.recommended > 1 ? "s" : ""}</small>}
                      </strong>
                    </li>
                  ))}
              </ul>
            )}

            {data.recommended.length > 0 && (
              <>
                <h3 className="adm-reco-sub">Vos recommandations</h3>
                <ul className="adm-reco-list">
                  {data.recommended.map((item) => (
                    <li key={String(item.id)}>
                      <span>
                        <strong>{item.full_name}</strong> · {decodeEntities(item.offer_title)} · {formatDate(item.created_at)}
                      </span>
                      <em className={`rap-badge is-${item.status}`}>{item.seen || item.status !== "nouvelle" ? statusLabel(item.status) : "Pas encore ouverte"}</em>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h3 className="adm-reco-sub">Recommander un candidat</h3>
            {!recruiter.applications_enabled ? (
              <p className="rec-alert">
                <TriangleAlert size={16} /> Activez d’abord les candidatures sur le site pour cette entreprise.
              </p>
            ) : openOffers.length === 0 ? (
              <p className="rec-muted">Aucune offre d’emploi ouverte n’est rattachée à cette entreprise.</p>
            ) : (
              <form ref={form} className="adm-reco-form" onSubmit={submit}>
                <label className="rec-field">
                  <span>Offre *</span>
                  <select name="offer" required>
                    {openOffers.map((offer) => (
                      <option key={String(offer.id)} value={String(offer.id)}>
                        {decodeEntities(offer.title)}
                        {offer.deadline ? ` (jusqu’au ${formatDate(offer.deadline)})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="adm-reco-row">
                  <label className="rec-field">
                    <span>Nom complet *</span>
                    <input name="full_name" required minLength={3} maxLength={120} />
                  </label>
                  <label className="rec-field">
                    <span>Téléphone</span>
                    <input name="phone" type="tel" maxLength={30} placeholder="+243 …" />
                  </label>
                  <label className="rec-field">
                    <span>E-mail</span>
                    <input name="email" type="email" maxLength={160} />
                  </label>
                </div>
                <div className="adm-reco-row adm-reco-row-2">
                  <label className="rec-field">
                    <span>Niveau d’études</span>
                    <select name="education_level" defaultValue="">
                      <option value="">Non précisé</option>
                      {EDUCATION_LEVELS.map((level) => (
                        <option key={level.value} value={level.value}>
                          {level.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="rec-field">
                    <span>Années d’expérience</span>
                    <input name="experience_years" type="number" min={0} max={40} step={1} />
                  </label>
                </div>
                <label className="rec-field">
                  <span>Pourquoi vous le recommandez *</span>
                  <textarea name="recommendation" rows={3} required minLength={20} maxLength={2000} placeholder="Ex. 5 ans de comptabilité dans un cabinet, maîtrise de Sage, disponible immédiatement." />
                </label>
                <div className="rec-field">
                  <span>CV en PDF (2 Mo maximum) *</span>
                  <label className={`apf-file${fileName ? " has-file" : ""}`}>
                    <FileText size={18} aria-hidden="true" />
                    <em>{fileName || "Choisir le CV"}</em>
                    <input ref={fileInput} type="file" accept="application/pdf,.pdf" required onChange={pickFile} />
                  </label>
                </div>
                <label className="apf-consent">
                  <input name="consent" type="checkbox" required />
                  <span>Le candidat a accepté que son CV et ses coordonnées soient transmis à {recruiter.name}.</span>
                </label>
                {error && (
                  <p className="rec-alert" role="alert">
                    <TriangleAlert size={16} /> {error}
                  </p>
                )}
                <button className="pub-btn pub-btn-gold" type="submit" disabled={pending}>
                  {pending ? "Envoi…" : <><CircleCheck size={16} /> Envoyer la recommandation</>}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
