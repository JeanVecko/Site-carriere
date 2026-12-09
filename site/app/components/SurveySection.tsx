"use client";

import { useEffect, useState } from "react";
import Link from "@/app/components/Link";
import { ChevronDown, ClipboardList } from "lucide-react";
import { apiRequest } from "../lib/api";
import { DEFAULT_SURVEY, SURVEY_ID, toDefinition, type SurveyDefinition } from "../lib/survey-formations";
import SurveyForm from "./SurveyForm";
import "../sondage-formations/sondage.css";

// Sondage lu à chaque visite : les modifications de l'administrateur apparaissent tout de suite, sans republier le site.
function useSurvey() {
  const [survey, setSurvey] = useState<SurveyDefinition | null>(null);
  useEffect(() => {
    let active = true;
    apiRequest<Partial<SurveyDefinition>>(`/surveys/${SURVEY_ID}`, { cache: "no-store" })
      .then((data) => active && setSurvey(toDefinition(data)))
      .catch(() => active && setSurvey(DEFAULT_SURVEY)); // API indisponible : questions par défaut
    return () => {
      active = false;
    };
  }, []);
  return survey;
}

/**
 * Sondage « Formations ».
 * - variant "page" : page /sondage-formations (bandeau + questionnaire, ou message si le sondage est terminé) ;
 * - variant "embed" : encart en haut de la page Formations, déplié au clic ; masqué quand le sondage est fermé.
 */
export default function SurveySection({ variant }: { variant: "page" | "embed" }) {
  const survey = useSurvey();
  const [expanded, setExpanded] = useState(false);

  if (variant === "embed") {
    if (!survey || !survey.open) return null;
    return (
      <section className="pub-container pub-survey-teaser" aria-labelledby="survey-teaser-title">
        <div className="pub-survey-teaser-head">
          <span className="pub-survey-teaser-icon" aria-hidden="true">
            <ClipboardList size={26} />
          </span>
          <div>
            <span className="pub-survey-teaser-kicker">Sondage · 3 minutes</span>
            <h2 id="survey-teaser-title">{survey.title}</h2>
            {survey.intro && <p>{survey.intro}</p>}
          </div>
          <button type="button" className="pub-btn pub-btn-gold" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} aria-controls="survey-teaser-form">
            {expanded ? "Masquer le questionnaire" : "Répondre au sondage"} <ChevronDown size={16} className={expanded ? "is-flipped" : undefined} />
          </button>
        </div>
        {expanded && (
          <div className="pub-survey-teaser-form" id="survey-teaser-form">
            <SurveyForm questions={survey.questions} />
          </div>
        )}
      </section>
    );
  }

  const title = survey?.title || DEFAULT_SURVEY.title;
  const intro = survey ? survey.intro : DEFAULT_SURVEY.intro;
  return (
    <>
      <section className="pub-list-hero">
        <div className="pub-container">
          <nav className="pub-breadcrumb pub-breadcrumb-light" aria-label="Fil d’Ariane">
            <Link href="/">Accueil</Link> <span aria-hidden="true">/</span> <Link href="/formations">Formations</Link>{" "}
            <span aria-hidden="true">/</span> <span>Sondage</span>
          </nav>
          <h1>{title}</h1>
          {intro && <p>{intro}</p>}
        </div>
      </section>
      <div className="pub-container pub-survey-wrap">
        <section className="pub-alert-card" aria-label="Questionnaire">
          {!survey ? (
            <p className="pub-survey-loading">Chargement du questionnaire…</p>
          ) : survey.open ? (
            <SurveyForm questions={survey.questions} />
          ) : (
            <div className="pub-survey-done" role="status">
              <ClipboardList size={40} />
              <h2>Ce sondage est terminé</h2>
              <p>Merci à toutes les personnes qui ont répondu ! Suivez nos prochaines formations sur la page Formations.</p>
              <div className="pub-survey-done-actions">
                <Link className="pub-btn pub-btn-gold" href="/formations">Voir les formations</Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
