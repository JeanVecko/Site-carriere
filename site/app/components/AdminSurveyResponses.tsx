"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Search, UserRound } from "lucide-react";
import type { SurveyQuestion } from "../lib/survey-formations";

type SurveyResponse = { id: number; answers: Record<string, string | string[]>; created_at: string };

const fold = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const asList = (value: string | string[] | undefined) => (Array.isArray(value) ? value : value && value.trim() ? [value.trim()] : []);
const formatDate = (value: string) => new Date(value).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

/** Liste des personnes qui ont répondu : un clic sur une ligne déplie toutes ses réponses. */
export default function AdminSurveyResponses({ rows, questions }: { rows: SurveyResponse[]; questions: SurveyQuestion[] }) {
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);

  // Numéro dans l'ordre d'arrivée : la première réponse reçue est le n° 1.
  const numbered = useMemo(() => {
    const byDate = [...rows].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const rank = new Map(byDate.map((row, index) => [row.id, index + 1]));
    return [...byDate].reverse().map((row) => ({ row, number: rank.get(row.id) || 0 }));
  }, [rows]);

  const visible = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    if (!words.length) return numbered;
    return numbered.filter(({ row, number }) => {
      const haystack = fold([`n°${number}`, String(number), ...Object.values(row.answers).flatMap(asList)].join(" "));
      return words.every((word) => haystack.includes(word));
    });
  }, [numbered, query]);

  const summary = (row: SurveyResponse) =>
    ["age", "commune", "situation"].flatMap((id) => asList(row.answers[id])).join(" · ") || "Profil non renseigné";

  return (
    <section className="adm-card adm-sv-people">
      <div className="adm-sv-people-head">
        <p className="adm-muted-text">
          {rows.length} personne{rows.length > 1 ? "s" : ""} · cliquez sur une ligne pour voir toutes ses réponses.
        </p>
        <label className="adm-sv-people-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher : commune, formation, téléphone…"
            aria-label="Rechercher une réponse"
          />
        </label>
      </div>

      {visible.length === 0 ? (
        <p className="adm-muted-text">Aucune réponse ne correspond à « {query} ».</p>
      ) : (
        <ul className="adm-sv-people-list">
          {visible.map(({ row, number }) => {
            const open = openId === row.id;
            const contact = asList(row.answers.contact)[0];
            return (
              <li key={row.id} className={open ? "is-open" : undefined}>
                <button type="button" className="adm-sv-person" aria-expanded={open} onClick={() => setOpenId(open ? null : row.id)}>
                  <span className="adm-sv-person-avatar" aria-hidden="true">
                    <UserRound size={18} />
                  </span>
                  <span className="adm-sv-person-main">
                    <strong>
                      Répondant n° {number}
                      {contact ? <span className="adm-sv-person-contact"> · {contact}</span> : null}
                    </strong>
                    <small>{summary(row)}</small>
                  </span>
                  <span className="adm-sv-person-date">{formatDate(row.created_at)}</span>
                  <ChevronDown size={18} className="adm-sv-person-chevron" aria-hidden="true" />
                </button>
                {open && (
                  <dl className="adm-sv-answers">
                    {questions.map((question, index) => {
                      const values = asList(row.answers[question.id]);
                      return (
                        <div key={question.id}>
                          <dt>
                            <b>{index + 1}.</b> {question.label}
                          </dt>
                          <dd>
                            {values.length === 0 ? (
                              <span className="adm-sv-answer-empty">Pas de réponse</span>
                            ) : values.length === 1 ? (
                              values[0]
                            ) : (
                              <ul>
                                {values.map((value) => (
                                  <li key={value}>{value}</li>
                                ))}
                              </ul>
                            )}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
