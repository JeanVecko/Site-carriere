"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, Copy, Download, ImageIcon, PencilLine, RefreshCw, TriangleAlert, Users } from "lucide-react";
import { adminHeaders, apiRequest } from "../lib/api";
import { DEFAULT_SURVEY, OTHER_PREFIX, SURVEY_ID, toDefinition, type SurveyDefinition } from "../lib/survey-formations";
import AdminSurveyEditor from "./AdminSurveyEditor";
import AdminSurveyShare from "./AdminSurveyShare";
import AdminSurveyResponses from "./AdminSurveyResponses";

type SurveyResponse = { id: number; answers: Record<string, string | string[]>; created_at: string };

const SHARE_URL = "https://www.carrieresrdc.com/sondage-formations";
const fold = (value: string) => value.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Résultats du sondage « Formations » : réponses par question, communes, contacts laissés, export pour Excel. */
type Toast = (toast: { type: "success" | "error"; text: string }) => void;

export default function AdminSurvey({ setToast }: { setToast: Toast }) {
  const [rows, setRows] = useState<SurveyResponse[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [survey, setSurvey] = useState<SurveyDefinition | null>(null);
  const [tab, setTab] = useState<"results" | "people" | "edit" | "share">("results");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [definition, responses] = await Promise.all([
        apiRequest<Partial<SurveyDefinition>>(`/surveys/${SURVEY_ID}`, { cache: "no-store" }).then(toDefinition).catch(() => DEFAULT_SURVEY),
        apiRequest<SurveyResponse[]>(`/admin/surveys/${SURVEY_ID}`, { headers: adminHeaders() }),
      ]);
      setSurvey(definition);
      setRows(responses);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Résultats indisponibles.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const questions = (survey || DEFAULT_SURVEY).questions;

  // Décompte par question : options prévues dans l'ordre, puis « Autre » regroupé ; réponses libres à part.
  const stats = useMemo(() => {
    const list = rows || [];
    return questions.map((question) => {
      const answered = list.filter((row) => row.answers[question.id] !== undefined).length;
      if (question.type === "text") {
        const counts = new Map<string, { label: string; count: number }>();
        for (const row of list) {
          const value = row.answers[question.id];
          if (typeof value !== "string" || !value.trim()) continue;
          const key = fold(value);
          const entry = counts.get(key) || { label: value.trim(), count: 0 };
          entry.count += 1;
          counts.set(key, entry);
        }
        return { question, answered, bars: [...counts.values()].sort((a, b) => b.count - a.count), others: [] as string[] };
      }
      const counts = new Map<string, number>((question.options || []).map((option) => [option, 0]));
      const others: string[] = [];
      for (const row of list) {
        const raw = row.answers[question.id];
        for (const value of Array.isArray(raw) ? raw : raw ? [raw] : []) {
          if (value.startsWith(OTHER_PREFIX)) {
            others.push(value.slice(OTHER_PREFIX.length));
            counts.set("Autre", (counts.get("Autre") || 0) + 1);
          } else counts.set(value, (counts.get(value) || 0) + 1);
        }
      }
      const bars = [...counts.entries()].map(([label, count]) => ({ label, count }));
      if (question.type === "multi") bars.sort((a, b) => b.count - a.count);
      return { question, answered, bars, others };
    });
  }, [rows, questions]);

  function exportCsv() {
    if (!rows?.length) return;
    const cell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const header = ["Date", ...questions.map((question) => question.label)];
    const lines = rows.map((row) => [
      new Date(row.created_at).toLocaleString("fr-FR"),
      ...questions.map((question) => {
        const value = row.answers[question.id];
        return Array.isArray(value) ? value.join(" ; ") : value || "";
      }),
    ]);
    // Point-virgule et BOM : ouverture directe dans Excel en français, accents compris.
    const csv = "﻿" + [header, ...lines].map((line) => line.map(cell).join(";")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = `sondage-formations-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(SHARE_URL);
      setToast({ type: "success", text: "Lien du sondage copié." });
    } catch {
      setToast({ type: "error", text: `Copie impossible : ${SHARE_URL}` });
    }
  }

  const total = rows?.length || 0;
  const last = rows?.[0]?.created_at;
  return (
    <div className="adm-survey">
      <section className="adm-card adm-email-test">
        <div>
          <h2>
            {survey?.title || DEFAULT_SURVEY.title}{" "}
            {survey && <span className={`adm-alert-status ${survey.open ? "is-active" : "is-pending"}`}>{survey.open ? "Ouvert" : "Fermé"}</span>}
          </h2>
          <p className="adm-muted-text">
            {rows === null ? "Chargement…" : `${total} réponse${total > 1 ? "s" : ""}`}
            {last ? ` · dernière le ${new Date(last).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}` : ""} · à partager :{" "}
            <a href={SHARE_URL} target="_blank" rel="noreferrer">{SHARE_URL.replace("https://", "")}</a>
          </p>
        </div>
        <span className="adm-alerts-actions">
          <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void copyLink()}>
            <Copy size={16} /> Copier le lien
          </button>
          <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={16} /> Actualiser
          </button>
          <button type="button" className="adm-btn adm-btn-primary" onClick={exportCsv} disabled={!total}>
            <Download size={16} /> Exporter pour Excel
          </button>
        </span>
        {error && (
          <p className="adm-alert adm-alert-error" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}
      </section>

      <span className="adm-segmented adm-sv-tabs" role="tablist" aria-label="Sondage">
        <button type="button" role="tab" aria-selected={tab === "results"} className={tab === "results" ? "is-active" : undefined} onClick={() => setTab("results")}>
          <BarChart3 size={15} /> Résultats
        </button>
        <button type="button" role="tab" aria-selected={tab === "people"} className={tab === "people" ? "is-active" : undefined} onClick={() => setTab("people")}>
          <Users size={15} /> Réponses par personne{total ? ` (${total})` : ""}
        </button>
        <button type="button" role="tab" aria-selected={tab === "edit"} className={tab === "edit" ? "is-active" : undefined} onClick={() => setTab("edit")}>
          <PencilLine size={15} /> Modifier le sondage
        </button>
        <button type="button" role="tab" aria-selected={tab === "share"} className={tab === "share" ? "is-active" : undefined} onClick={() => setTab("share")}>
          <ImageIcon size={15} /> Partager en image
        </button>
      </span>

      {tab === "edit" && survey && (
        <AdminSurveyEditor key={survey.updated_at || "origine"} survey={survey} responses={total} onSaved={(saved, edited) => { setSurvey(saved); if (edited) setTab("share"); }} setToast={setToast} />
      )}

      {tab === "share" && survey && <AdminSurveyShare key={survey.updated_at || "origine"} survey={survey} />}

      {tab === "people" && total > 0 && rows && <AdminSurveyResponses rows={rows} questions={questions} />}

      {(tab === "results" || tab === "people") && rows !== null && total === 0 && !error && (
        <section className="adm-card">
          <p className="adm-muted-text">Aucune réponse pour le moment. Partagez le lien sur WhatsApp, Facebook et TikTok.</p>
        </section>
      )}

      {tab === "results" && total > 0 && (
        <div className="adm-survey-grid">
          {stats.map(({ question, answered, bars, others }, index) => {
            const max = Math.max(1, ...bars.map((bar) => bar.count));
            const isContact = question.id === "contact";
            return (
              <section key={question.id} className={`adm-card adm-survey-q${question.type === "multi" || isContact ? " is-wide" : ""}`}>
                <h3>
                  <b>{index + 1}.</b> {question.label}
                </h3>
                <p className="adm-survey-meta">
                  {answered} réponse{answered > 1 ? "s" : ""} sur {total}
                  {question.type === "multi" ? " · plusieurs choix possibles : les pourcentages se rapportent aux répondants" : ""}
                </p>
                {isContact ? (
                  bars.length ? (
                    <ul className="adm-survey-contacts">
                      {bars.map((bar) => (
                        <li key={bar.label}>{bar.label}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="adm-muted-text">Aucun contact laissé.</p>
                  )
                ) : (
                  <ul className="adm-survey-bars">
                    {bars.slice(0, question.type === "text" ? 15 : undefined).map((bar) => {
                      const share = answered ? Math.round((bar.count / answered) * 100) : 0;
                      return (
                        <li key={bar.label}>
                          <span className="adm-survey-bar-label">{bar.label}</span>
                          <span className="adm-survey-bar-track" aria-hidden="true">
                            <span style={{ width: `${(bar.count / max) * 100}%` }} />
                          </span>
                          <span className="adm-survey-bar-value">
                            {bar.count} <small>({share} %)</small>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {others.length > 0 && (
                  <p className="adm-survey-others">
                    <strong>« Autre » précisé :</strong> {others.join(" · ")}
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
