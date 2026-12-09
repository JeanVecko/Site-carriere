"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, CirclePlus, Eye, RotateCcw, Save, Trash2, TriangleAlert } from "lucide-react";
import { adminHeaders, apiRequest } from "../lib/api";
import { confirmDialog } from "./Dialogs";
import { SURVEY_ID, toDefinition, type SurveyDefinition, type SurveyQuestion } from "../lib/survey-formations";

type Toast = (toast: { type: "success" | "error"; text: string }) => void;
type Draft = { title: string; intro: string; questions: Array<SurveyQuestion & { optionsText: string }> };

const TYPE_LABELS: Record<SurveyQuestion["type"], string> = { single: "Un seul choix", multi: "Plusieurs choix", text: "Réponse libre" };

const toDraft = (survey: SurveyDefinition): Draft => ({
  title: survey.title,
  intro: survey.intro,
  questions: survey.questions.map((question) => ({ ...question, optionsText: (question.options || []).join("\n") })),
});

function fromDraft(draft: Draft) {
  return {
    title: draft.title.trim(),
    intro: draft.intro.trim(),
    questions: draft.questions.map(({ optionsText, ...question }) => {
      const options = question.type === "text" ? undefined : optionsText.split("\n").map((line) => line.trim()).filter(Boolean);
      return {
        ...question,
        label: question.label.trim(),
        part: (question.part || "").trim() || "Questions",
        options,
        max: question.type === "multi" && question.max ? question.max : undefined,
        other: question.type === "text" ? undefined : question.other || undefined,
        placeholder: question.type === "text" ? question.placeholder : undefined,
      };
    }),
  };
}

/** Éditeur du sondage : titre, introduction, ouverture, et questions (ajout, ordre, choix, obligatoire…). */
export default function AdminSurveyEditor({
  survey,
  responses,
  onSaved,
  setToast,
}: {
  survey: SurveyDefinition;
  responses: number;
  onSaved: (survey: SurveyDefinition, edited: boolean) => void; // edited : questions ou textes enregistrés (pas une simple ouverture/fermeture)
  setToast: Toast;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(survey));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);

  const update = (changes: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...changes }));
    setDirty(true);
  };
  const updateQuestion = (index: number, changes: Partial<Draft["questions"][number]>) =>
    update({ questions: draft.questions.map((question, position) => (position === index ? { ...question, ...changes } : question)) });
  function move(index: number, step: -1 | 1) {
    const target = index + step;
    if (target < 0 || target >= draft.questions.length) return;
    const questions = [...draft.questions];
    [questions[index], questions[target]] = [questions[target], questions[index]];
    update({ questions });
  }
  async function remove(index: number) {
    const question = draft.questions[index];
    if (!(await confirmDialog({ tone: "danger", title: "Supprimer cette question ?", message: `« ${question.label || "Question sans titre"} » sera retirée du sondage. Les réponses déjà reçues restent dans l’export.`, confirmLabel: "Supprimer" }))) return;
    update({ questions: draft.questions.filter((_, position) => position !== index) });
  }
  function add() {
    const last = draft.questions[draft.questions.length - 1];
    update({
      questions: [
        ...draft.questions,
        { id: `q_${Date.now().toString(36)}`, part: last?.part || "Questions", label: "", type: "single", options: [], optionsText: "" },
      ],
    });
    window.setTimeout(() => document.querySelector<HTMLInputElement>(".adm-sv-question:last-of-type .adm-sv-label")?.focus(), 50);
  }

  function problem(): string {
    if (!draft.title.trim()) return "Donnez un titre au sondage.";
    if (!draft.questions.length) return "Ajoutez au moins une question.";
    for (const [index, question] of draft.questions.entries()) {
      if (!question.label.trim()) return `La question ${index + 1} n’a pas d’intitulé.`;
      const options = question.optionsText.split("\n").filter((line) => line.trim());
      if (question.type !== "text" && options.length < 2) return `La question ${index + 1} doit proposer au moins deux choix (un par ligne).`;
    }
    return "";
  }

  async function save(body: Record<string, unknown>, success: string, edited = false) {
    setSaving(true);
    setError("");
    try {
      const saved = toDefinition(await apiRequest<Partial<SurveyDefinition>>(`/admin/surveys/${SURVEY_ID}`, { method: "PUT", headers: adminHeaders(), body: JSON.stringify(body) }));
      setDraft(toDraft(saved));
      setDirty(false);
      onSaved(saved, edited);
      setToast({ type: "success", text: success });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function saveDraft() {
    const issue = problem();
    if (issue) return setError(issue);
    if (responses > 0 && !(await confirmDialog({ tone: "info", title: "Enregistrer les modifications ?", message: `${responses} réponse${responses > 1 ? "s ont" : " a"} déjà été reçue${responses > 1 ? "s" : ""}. Si vous changez le texte d’un choix, les anciennes réponses resteront comptées sous l’ancien texte.`, confirmLabel: "Enregistrer" }))) return;
    await save({ definition: fromDraft(draft), open: survey.open }, "Sondage enregistré : préparez maintenant son affiche à partager.", true);
  }

  async function toggleOpen() {
    const open = !survey.open;
    if (!open && !(await confirmDialog({ tone: "danger", title: "Fermer le sondage ?", message: "Il disparaîtra de la page Formations et sa page affichera « Ce sondage est terminé ». Vous pourrez le rouvrir à tout moment.", confirmLabel: "Fermer le sondage" }))) return;
    await save({ open, ...(survey.custom ? {} : { fallback: fromDraft(toDraft(survey)) }) }, open ? "Sondage rouvert." : "Sondage fermé.");
  }

  async function reset() {
    if (!(await confirmDialog({ tone: "danger", title: "Revenir aux questions d’origine ?", message: "Vos modifications du titre, de l’introduction et des questions seront perdues. Les réponses déjà reçues sont conservées.", confirmLabel: "Revenir à l’origine" }))) return;
    await save({ reset: true }, "Questions d’origine rétablies.");
  }

  return (
    <div className="adm-sv">
      <section className="adm-card adm-sv-settings">
        <div className="adm-sv-status">
          <span className={`adm-alert-status ${survey.open ? "is-active" : "is-pending"}`}>{survey.open ? "Ouvert" : "Fermé"}</span>
          <span className="adm-muted-text">
            {survey.open ? "Visible en haut de la page Formations et sur /sondage-formations." : "Masqué sur la page Formations ; sa page affiche « Ce sondage est terminé »."}
            {survey.custom ? "" : " Questions d’origine (jamais modifiées)."}
          </span>
          <span className="adm-alerts-actions">
            <a className="adm-btn adm-btn-ghost" href="/sondage-formations" target="_blank" rel="noreferrer">
              <Eye size={16} /> Voir sur le site
            </a>
            <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void toggleOpen()} disabled={saving}>
              {survey.open ? "Fermer le sondage" : "Rouvrir le sondage"}
            </button>
          </span>
        </div>
        <label className="adm-sv-field">
          <span>Titre</span>
          <input value={draft.title} maxLength={160} onChange={(event) => update({ title: event.target.value })} />
        </label>
        <label className="adm-sv-field">
          <span>Texte d’introduction</span>
          <textarea rows={3} value={draft.intro} maxLength={1200} onChange={(event) => update({ intro: event.target.value })} />
        </label>
      </section>

      {responses > 0 && (
        <p className="adm-alert adm-alert-warning">
          <TriangleAlert size={16} /> {responses} réponse{responses > 1 ? "s" : ""} déjà reçue{responses > 1 ? "s" : ""} : évitez de renommer les choix existants ;
          ajoutez plutôt de nouveaux choix ou de nouvelles questions.
        </p>
      )}

      {draft.questions.map((question, index) => (
        <section key={question.id} className="adm-card adm-sv-question">
          <div className="adm-sv-question-head">
            <b>Question {index + 1}</b>
            <span className="adm-sv-tools">
              <button type="button" className="adm-icon-btn" onClick={() => move(index, -1)} disabled={index === 0} title="Monter" aria-label="Monter la question">
                <ArrowUp size={16} />
              </button>
              <button type="button" className="adm-icon-btn" onClick={() => move(index, 1)} disabled={index === draft.questions.length - 1} title="Descendre" aria-label="Descendre la question">
                <ArrowDown size={16} />
              </button>
              <button type="button" className="adm-icon-btn is-danger" onClick={() => void remove(index)} title="Supprimer" aria-label="Supprimer la question">
                <Trash2 size={16} />
              </button>
            </span>
          </div>
          <div className="adm-sv-grid">
            <label className="adm-sv-field is-wide">
              <span>Intitulé de la question</span>
              <input className="adm-sv-label" value={question.label} maxLength={300} onChange={(event) => updateQuestion(index, { label: event.target.value })} placeholder="Ex. Quel métier aimeriez-vous apprendre ?" />
            </label>
            <label className="adm-sv-field">
              <span>Partie (titre du groupe)</span>
              <input value={question.part} maxLength={80} onChange={(event) => updateQuestion(index, { part: event.target.value })} placeholder="Ex. Votre profil" />
            </label>
            <label className="adm-sv-field">
              <span>Type de réponse</span>
              <select value={question.type} onChange={(event) => updateQuestion(index, { type: event.target.value as SurveyQuestion["type"] })}>
                {Object.entries(TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            {question.type !== "text" ? (
              <label className="adm-sv-field is-wide">
                <span>Choix proposés (un par ligne)</span>
                <textarea rows={Math.min(12, Math.max(3, question.optionsText.split("\n").length + 1))} value={question.optionsText} onChange={(event) => updateQuestion(index, { optionsText: event.target.value })} />
              </label>
            ) : (
              <label className="adm-sv-field is-wide">
                <span>Texte d’exemple dans la case</span>
                <input value={question.placeholder || ""} maxLength={120} onChange={(event) => updateQuestion(index, { placeholder: event.target.value })} />
              </label>
            )}
            <label className="adm-sv-field is-wide">
              <span>Précision sous la question (facultatif)</span>
              <input value={question.hint || ""} maxLength={200} onChange={(event) => updateQuestion(index, { hint: event.target.value })} placeholder="Ex. 3 choix au maximum." />
            </label>
          </div>
          <div className="adm-sv-checks">
            <label><input type="checkbox" checked={Boolean(question.required)} onChange={(event) => updateQuestion(index, { required: event.target.checked })} /> Réponse obligatoire</label>
            {question.type !== "text" && (
              <label><input type="checkbox" checked={Boolean(question.other)} onChange={(event) => updateQuestion(index, { other: event.target.checked })} /> Ajouter « Autre » avec un champ libre</label>
            )}
            {question.type === "multi" && (
              <label>
                Nombre de choix au maximum
                <input type="number" min={0} max={25} value={question.max || ""} placeholder="illimité" onChange={(event) => updateQuestion(index, { max: Number(event.target.value) || undefined })} />
              </label>
            )}
          </div>
        </section>
      ))}

      <button type="button" className="adm-btn adm-btn-ghost adm-sv-add" onClick={add}>
        <CirclePlus size={16} /> Ajouter une question
      </button>

      <div className="adm-sv-savebar">
        {error && (
          <p className="adm-alert adm-alert-error" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}
        <span className="adm-muted-text">{dirty ? "Modifications non enregistrées." : survey.updated_at ? `Enregistré le ${new Date(survey.updated_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}.` : ""}</span>
        <span className="adm-alerts-actions">
          {survey.custom && (
            <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void reset()} disabled={saving}>
              <RotateCcw size={16} /> Questions d’origine
            </button>
          )}
          <button type="button" className="adm-btn adm-btn-primary" onClick={() => void saveDraft()} disabled={saving || !dirty}>
            <Save size={16} /> {saving ? "Enregistrement…" : "Enregistrer"}
          </button>
        </span>
      </div>
    </div>
  );
}
