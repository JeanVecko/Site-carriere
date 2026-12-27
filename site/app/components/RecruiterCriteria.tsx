"use client";

import { useCallback, useEffect, useState } from "react";
import { CircleCheck, Plus, RotateCcw, SlidersHorizontal, Trash2, TriangleAlert, X } from "lucide-react";
import { EDUCATION_LEVELS, apiRequest, decodeEntities, recruiterHeaders, type MatchCriterion } from "../lib/api";

type OfferRef = { id: number | string; title: string; applications?: number };
type CriteriaResponse = { criteria: MatchCriterion[]; custom: boolean };

/** Critères du tri automatique d'une offre : proposés d'après le texte de l'offre, modifiables par le recruteur.
 *  Chaque enregistrement recalcule le score de toutes les candidatures de l'offre. */
export default function RecruiterCriteria({
  offers,
  initialOffer,
  onClose,
  onSaved,
}: {
  offers: OfferRef[];
  initialOffer: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  // Par défaut : l'offre filtrée, sinon celle qui a reçu le plus de candidatures.
  const [offerId, setOfferId] = useState(
    () => initialOffer || String([...offers].sort((a, b) => Number(b.applications || 0) - Number(a.applications || 0))[0]?.id ?? "")
  );
  const [criteria, setCriteria] = useState<MatchCriterion[] | null>(null);
  const [custom, setCustom] = useState(false);
  const [state, setState] = useState<{ status: "idle" | "pending" | "ok" | "error"; text: string }>({ status: "idle", text: "" });

  const load = useCallback(async (id: string) => {
    setCriteria(null);
    setState({ status: "idle", text: "" });
    try {
      const data = await apiRequest<CriteriaResponse>(`/recruiter/offers/${encodeURIComponent(id)}/criteria`, { headers: recruiterHeaders() });
      setCriteria(data.criteria);
      setCustom(data.custom);
    } catch (error) {
      setState({ status: "error", text: error instanceof Error ? error.message : "Critères indisponibles." });
    }
  }, []);

  useEffect(() => {
    if (!offerId) return;
    const timer = window.setTimeout(() => void load(offerId), 0);
    return () => window.clearTimeout(timer);
  }, [offerId, load]);

  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  const update = (index: number, patch: Partial<MatchCriterion>) =>
    setCriteria((list) => (list || []).map((item, i) => (i === index ? ({ ...item, ...patch } as MatchCriterion) : item)));
  const remove = (index: number) => setCriteria((list) => (list || []).filter((_, i) => i !== index));
  const add = (item: MatchCriterion) => setCriteria((list) => [...(list || []), item]);

  async function save(body: object, message: string) {
    setState({ status: "pending", text: "" });
    try {
      const data = await apiRequest<CriteriaResponse>(`/recruiter/offers/${encodeURIComponent(offerId)}/criteria`, {
        method: "PUT",
        headers: recruiterHeaders(),
        body: JSON.stringify(body),
      });
      setCriteria(data.criteria);
      setCustom(data.custom);
      setState({ status: "ok", text: message });
      onSaved();
    } catch (error) {
      setState({ status: "error", text: error instanceof Error ? error.message : "Enregistrement impossible." });
    }
  }

  const hasEducation = criteria?.some((item) => item.type === "education");
  const hasExperience = criteria?.some((item) => item.type === "experience");

  return (
    <div className="rec-modal-backdrop" onClick={onClose}>
      <div className="rec-card rec-modal rcr" role="dialog" aria-modal="true" aria-labelledby="criteria-title" onClick={(event) => event.stopPropagation()}>
        <div className="rec-modal-head">
          <h2 id="criteria-title">
            <SlidersHorizontal size={20} /> Critères de tri
          </h2>
          <button type="button" className="rec-modal-close" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        <p className="rec-muted">
          Chaque candidature reçoit un score selon ces critères. Nous les proposons d’après le texte de l’offre : ajustez-les si
          besoin. Un critère « indispensable » non rempli place le candidat dans « Les autres », sans l’écarter.
        </p>

        <label className="rec-field">
          <span>Offre</span>
          <select value={offerId} onChange={(event) => setOfferId(event.target.value)}>
            {offers.map((offer) => (
              <option key={String(offer.id)} value={String(offer.id)}>
                {decodeEntities(offer.title)}
                {offer.applications ? ` (${offer.applications} candidature${offer.applications > 1 ? "s" : ""})` : ""}
              </option>
            ))}
          </select>
        </label>

        {!criteria ? (
          <p className="rec-muted">{state.status === "error" ? state.text : "Chargement…"}</p>
        ) : (
          <>
            <p className="rcr-origin">{custom ? "Critères modifiés par votre équipe." : "Critères proposés automatiquement d’après l’offre."}</p>
            <ul className="rcr-list">
              {criteria.map((item, index) => (
                <li key={index}>
                  <span className="rcr-type">
                    {item.type === "education" ? "Diplôme" : item.type === "experience" ? "Expérience" : item.type === "language" ? "Langue" : "Compétence"}
                  </span>
                  {item.type === "education" ? (
                    <select value={item.value} onChange={(event) => update(index, { value: Number(event.target.value) })} aria-label="Diplôme minimum">
                      {EDUCATION_LEVELS.map((level) => (
                        <option key={level.value} value={level.value}>
                          {level.label} minimum
                        </option>
                      ))}
                    </select>
                  ) : item.type === "experience" ? (
                    <label className="rcr-years">
                      <input
                        type="number"
                        min={0}
                        max={40}
                        value={item.value}
                        onChange={(event) => update(index, { value: Math.max(0, Math.min(40, Number(event.target.value) || 0)) })}
                        aria-label="Années d’expérience minimum"
                      />
                      an{item.value > 1 ? "s" : ""} minimum
                    </label>
                  ) : (
                    <input
                      type="text"
                      value={item.value}
                      maxLength={120}
                      onChange={(event) => update(index, { value: event.target.value })}
                      aria-label={item.type === "language" ? "Langue" : "Compétence ou mots-clés"}
                      placeholder={item.type === "language" ? "Ex. Anglais" : "Ex. Maîtrise de Sage et d’Excel"}
                    />
                  )}
                  <label className="rcr-required">
                    <input type="checkbox" checked={item.required} onChange={(event) => update(index, { required: event.target.checked })} />
                    Indispensable
                  </label>
                  <button type="button" className="rcr-remove" onClick={() => remove(index)} aria-label="Retirer ce critère">
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
            <div className="rcr-add">
              <button type="button" className="pub-btn pub-btn-outline rec-btn-sm" onClick={() => add({ type: "skill", value: "", required: false })}>
                <Plus size={14} /> Compétence
              </button>
              <button type="button" className="pub-btn pub-btn-outline rec-btn-sm" onClick={() => add({ type: "language", value: "", required: false })}>
                <Plus size={14} /> Langue
              </button>
              {!hasEducation && (
                <button type="button" className="pub-btn pub-btn-outline rec-btn-sm" onClick={() => add({ type: "education", value: 3, required: false })}>
                  <Plus size={14} /> Diplôme
                </button>
              )}
              {!hasExperience && (
                <button type="button" className="pub-btn pub-btn-outline rec-btn-sm" onClick={() => add({ type: "experience", value: 2, required: false })}>
                  <Plus size={14} /> Expérience
                </button>
              )}
            </div>

            {state.status === "error" && (
              <p className="rec-alert" role="alert">
                <TriangleAlert size={16} /> {state.text}
              </p>
            )}
            {state.status === "ok" && (
              <p className="rec-success" role="status">
                <CircleCheck size={16} /> {state.text}
              </p>
            )}
            <div className="rcr-actions">
              {custom && (
                <button
                  type="button"
                  className="pub-btn pub-btn-outline"
                  disabled={state.status === "pending"}
                  onClick={() => void save({ reset: true }, "Critères proposés rétablis : les scores ont été recalculés.")}
                >
                  <RotateCcw size={15} /> Revenir aux critères proposés
                </button>
              )}
              <button
                type="button"
                className="pub-btn pub-btn-gold"
                disabled={state.status === "pending"}
                onClick={() =>
                  void save(
                    { criteria: criteria.filter((item) => item.type === "education" || item.type === "experience" || String(item.value).trim().length >= 2) },
                    "Critères enregistrés : les scores ont été recalculés."
                  )
                }
              >
                <CircleCheck size={16} /> {state.status === "pending" ? "Calcul des scores…" : "Enregistrer et recalculer"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
