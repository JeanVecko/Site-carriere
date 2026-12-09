"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/app/components/Link";
import { CircleCheck, Send, TriangleAlert } from "lucide-react";
import { apiRequest } from "../lib/api";
import { OTHER_PREFIX, SURVEY_ID, type SurveyQuestion } from "../lib/survey-formations";

type Answers = Record<string, string | string[]>;
const DONE_KEY = `carrieres-sondage-${SURVEY_ID}`;

/** Sondage « Formations Carrières RDC » : questions groupées par partie, envoi anonyme (le contact est facultatif). */
export default function SurveyForm({ questions }: { questions: SurveyQuestion[] }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [others, setOthers] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const [already, setAlready] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setAlready(localStorage.getItem(DONE_KEY) === "1"), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const parts = useMemo(() => {
    const groups: Array<{ title: string; questions: SurveyQuestion[] }> = [];
    for (const question of questions) {
      const last = groups[groups.length - 1];
      if (last && last.title === question.part) last.questions.push(question);
      else groups.push({ title: question.part, questions: [question] });
    }
    return groups;
  }, [questions]);

  const OTHER = "__autre__";
  const setSingle = (id: string, value: string) => setAnswers((current) => ({ ...current, [id]: value }));
  function toggleMulti(question: SurveyQuestion, value: string) {
    setAnswers((current) => {
      const list = Array.isArray(current[question.id]) ? (current[question.id] as string[]) : [];
      if (list.includes(value)) return { ...current, [question.id]: list.filter((item) => item !== value) };
      if (question.max && list.length >= question.max) return current;
      return { ...current, [question.id]: [...list, value] };
    });
  }

  // Réponses finales : « Autre » remplacé par « Autre : <texte> ».
  function finalAnswers(): Answers {
    const result: Answers = {};
    for (const question of questions) {
      const value = answers[question.id];
      const other = (others[question.id] || "").trim();
      if (Array.isArray(value)) {
        const items = value.map((item) => (item === OTHER ? (other ? `${OTHER_PREFIX}${other}` : "") : item)).filter(Boolean);
        if (items.length) result[question.id] = items;
      } else if (value === OTHER) {
        if (other) result[question.id] = `${OTHER_PREFIX}${other}`;
      } else if (typeof value === "string" && value.trim()) {
        result[question.id] = value.trim();
      }
    }
    return result;
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = finalAnswers();
    const lacking = questions.filter((question) => question.required && !values[question.id]).map((question) => question.id);
    setMissing(lacking);
    if (lacking.length) {
      setStatus("error");
      setMessage("Merci de répondre aux questions marquées d’un astérisque (*).");
      document.getElementById(`q-${lacking[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setStatus("sending");
    setMessage("");
    try {
      const website = String(new FormData(event.currentTarget).get("website") || "");
      await apiRequest(`/surveys/${SURVEY_ID}`, { method: "POST", body: JSON.stringify({ answers: values, website }) });
      localStorage.setItem(DONE_KEY, "1");
      setStatus("sent");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "Votre réponse n’a pas pu être envoyée. Réessayez.");
    }
  }

  if (status === "sent") {
    return (
      <div className="pub-survey-done" role="status">
        <CircleCheck size={40} />
        <h2>Merci pour vos réponses !</h2>
        <p>Elles nous aident à choisir les premières formations, les horaires et les prix. Nous annoncerons l’ouverture des inscriptions sur le site et sur nos réseaux.</p>
        <div className="pub-survey-done-actions">
          <Link className="pub-btn pub-btn-gold" href="/alertes">Recevoir les offres par e-mail</Link>
          <Link className="pub-btn pub-btn-outline" href="/offres">Voir les offres d’emploi</Link>
        </div>
      </div>
    );
  }

  let number = 0;
  return (
    <form className="pub-survey" onSubmit={handleSubmit} noValidate>
      {already && <p className="pub-survey-note">Vous avez déjà répondu depuis cet appareil. Merci ! Vous pouvez répondre pour une autre personne si besoin.</p>}
      {/* Champ piège invisible : rempli uniquement par les robots. */}
      <input className="pub-survey-trap" type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      {parts.map((part, partIndex) => (
        <fieldset key={part.title} className="pub-survey-part">
          <legend>
            <span>Partie {partIndex + 1}</span> {part.title}
          </legend>
          {part.questions.map((question) => {
            number += 1;
            const value = answers[question.id];
            const list = Array.isArray(value) ? value : [];
            const full = question.type === "multi" && question.max !== undefined && list.length >= question.max;
            const isMissing = missing.includes(question.id) && !finalAnswers()[question.id];
            return (
              <div key={question.id} id={`q-${question.id}`} className={`pub-survey-q${isMissing ? " is-missing" : ""}`} role="group" aria-labelledby={`q-${question.id}-label`}>
                <p className="pub-survey-label" id={`q-${question.id}-label`}>
                  <b>{number}.</b> {question.label}
                  {question.required && <span className="pub-survey-req" aria-label="obligatoire"> *</span>}
                </p>
                {question.hint && <p className="pub-survey-hint">{question.hint}</p>}
                {question.type === "text" ? (
                  <input
                    className="pub-survey-input"
                    type="text"
                    maxLength={question.id === "contact" ? 120 : 80}
                    placeholder={question.placeholder}
                    value={typeof value === "string" ? value : ""}
                    onChange={(event) => setSingle(question.id, event.target.value)}
                    aria-labelledby={`q-${question.id}-label`}
                  />
                ) : (
                  <div className="pub-survey-options">
                    {[...(question.options || []), ...(question.other ? [OTHER] : [])].map((option) => {
                      const checked = question.type === "multi" ? list.includes(option) : value === option;
                      return (
                        <label key={option} className={`pub-survey-option${checked ? " is-checked" : ""}${!checked && full ? " is-disabled" : ""}`}>
                          <input
                            type={question.type === "multi" ? "checkbox" : "radio"}
                            name={question.id}
                            checked={checked}
                            disabled={!checked && full}
                            onChange={() => (question.type === "multi" ? toggleMulti(question, option) : setSingle(question.id, option))}
                          />
                          <span>{option === OTHER ? "Autre" : option}</span>
                        </label>
                      );
                    })}
                    {(question.type === "multi" ? list.includes(OTHER) : value === OTHER) && (
                      <input
                        className="pub-survey-input pub-survey-other"
                        type="text"
                        maxLength={80}
                        placeholder="Précisez…"
                        value={others[question.id] || ""}
                        onChange={(event) => setOthers((current) => ({ ...current, [question.id]: event.target.value }))}
                        aria-label={`Autre réponse : ${question.label}`}
                        autoFocus
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </fieldset>
      ))}
      <div className="pub-survey-actions">
        <button className="pub-btn pub-btn-gold" type="submit" disabled={status === "sending"}>
          <Send size={16} /> {status === "sending" ? "Envoi…" : "Envoyer mes réponses"}
        </button>
        <small>Réponses anonymes · environ 3 minutes · le contact est facultatif</small>
      </div>
      {status === "error" && message && (
        <p className="pub-alert-feedback is-error" role="alert">
          <TriangleAlert size={16} /> {message}
        </p>
      )}
    </form>
  );
}
