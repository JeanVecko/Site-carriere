"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Download, RefreshCw, Share2, TriangleAlert } from "lucide-react";
import { adminHeaders } from "../lib/api";
import { GREETING_FORMATS, GREETING_STYLES, type GreetingFormat, type GreetingStyle } from "../lib/greetings";
import type { SurveyDefinition } from "../lib/survey-formations";
import { copyDialog } from "./Dialogs";

const LINK = "www.carrieresrdc.com/sondage-formations";

// Textes proposés à partir du sondage : les 4 premiers choix de la question « formations » (ou de la première question à choix).
function suggested(survey: SurveyDefinition) {
  const question = survey.questions.find((entry) => entry.id === "formations") || survey.questions.find((entry) => entry.type !== "text" && (entry.options?.length || 0) >= 3);
  const points = (question?.options || []).slice(0, 4).map((option) => option.replace(/\s*\(.*?\)\s*/g, " ").trim().slice(0, 80));
  const title = survey.title.length <= 60 ? survey.title : "Votre avis compte !";
  return {
    eyebrow: "Sondage · 3 minutes",
    title,
    message: "Dites-nous quelles formations vous aimeriez suivre à Kinshasa.",
    points: points.join("\n"),
    cta: "Répondez en 3 minutes",
    caption: `📋 ${survey.title}\n\n${survey.intro ? `${survey.intro}\n\n` : ""}${points.length ? `Exemples de formations proposées :\n${points.map((point) => `✅ ${point}`).join("\n")}\n\n` : ""}👉 Répondez ici : https://${LINK}\n\nPartagez autour de vous 🙏 #CarrièresRDC #Formation #Kinshasa`,
  };
}

/** Affiche du sondage à publier (Facebook, WhatsApp, TikTok) : aperçu en direct, texte modifiable, image PNG et légende. */
export default function AdminSurveyShare({ survey }: { survey: SurveyDefinition }) {
  const base = useMemo(() => suggested(survey), [survey]);
  const [eyebrow, setEyebrow] = useState(base.eyebrow);
  const [title, setTitle] = useState(base.title);
  const [message, setMessage] = useState(base.message);
  const [points, setPoints] = useState(base.points);
  const [cta, setCta] = useState(base.cta);
  const [caption, setCaption] = useState(base.caption);
  const [format, setFormat] = useState<GreetingFormat>("square");
  const [style, setStyle] = useState<GreetingStyle>("navy");
  const [image, setImage] = useState<{ url: string; blob: Blob } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const urlRef = useRef<string | null>(null);

  function restore() {
    setEyebrow(base.eyebrow);
    setTitle(base.title);
    setMessage(base.message);
    setPoints(base.points);
    setCta(base.cta);
    setCaption(base.caption);
  }

  const pointList = useMemo(() => points.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 4), [points]);
  const payload = useMemo(() => JSON.stringify({ title, eyebrow, message, format, style, points: pointList, cta, url: LINK }), [title, eyebrow, message, format, style, pointList, cta]);

  // Aperçu régénéré peu après la dernière modification (même moteur que les affiches de la rubrique Souhaits).
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch("/api/souhait", { method: "POST", headers: { "Content-Type": "application/json", ...adminHeaders() }, body: payload, signal: controller.signal });
        if (!response.ok) throw new Error(response.status === 403 ? "Session expirée : reconnectez-vous à l’admin." : "Image indisponible, réessayez.");
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url;
        setImage({ url, blob });
      } catch (fetchError) {
        if (!controller.signal.aborted) setError(fetchError instanceof Error ? fetchError.message : "Image indisponible.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 450);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [payload]);
  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
  }, []);

  const current = GREETING_FORMATS.find((entry) => entry.id === format)!;
  const filename = `carrieres-rdc-sondage-formations-${current.label.toLowerCase()}.png`;
  const canShareFiles = typeof navigator !== "undefined" && "canShare" in navigator;

  async function share() {
    if (!image) return;
    const file = new File([image.blob], filename, { type: "image/png" });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text: caption });
      else throw new Error("partage indisponible");
    } catch (shareError) {
      if (shareError instanceof DOMException && shareError.name === "AbortError") return;
      const link = document.createElement("a");
      link.href = image.url;
      link.download = filename;
      link.click();
    }
  }

  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      void copyDialog({ title: "Copiez la légende", message: "La copie automatique n’est pas disponible sur cet appareil.", text: caption });
    }
  }

  return (
    <div className="adm-greet">
      <section className="adm-card adm-greet-form">
        <header className="adm-card-header">
          <h2>Affiche du sondage</h2>
        </header>
        <label className="adm-field">
          <span>Bandeau</span>
          <input value={eyebrow} maxLength={50} onChange={(event) => setEyebrow(event.target.value)} />
        </label>
        <label className="adm-field">
          <span>Titre</span>
          <input value={title} maxLength={60} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="adm-field">
          <span>Message</span>
          <textarea rows={2} value={message} maxLength={280} onChange={(event) => setMessage(event.target.value)} placeholder="Facultatif" />
        </label>
        <label className="adm-field">
          <span>Points forts (un par ligne, 4 au maximum)</span>
          <textarea rows={4} value={points} onChange={(event) => setPoints(event.target.value)} />
        </label>
        <div className="adm-greet-row">
          <label className="adm-field">
            <span>Phrase du bas</span>
            <input value={cta} maxLength={50} onChange={(event) => setCta(event.target.value)} />
          </label>
          <label className="adm-field">
            <span>Adresse affichée</span>
            <input value={LINK} readOnly />
          </label>
        </div>
        <div className="adm-greet-row">
          <div className="adm-field">
            <span>Format</span>
            <div className="adm-segmented" role="radiogroup" aria-label="Format">
              {GREETING_FORMATS.map((entry) => (
                <button key={entry.id} type="button" role="radio" aria-checked={format === entry.id} className={format === entry.id ? "is-active" : undefined} onClick={() => setFormat(entry.id)} title={entry.hint}>
                  {entry.label}
                </button>
              ))}
            </div>
          </div>
          <div className="adm-field">
            <span>Couleurs</span>
            <div className="adm-greet-swatches" role="radiogroup" aria-label="Couleurs">
              {GREETING_STYLES.map((entry) => (
                <button key={entry.id} type="button" role="radio" aria-checked={style === entry.id} className={`is-${entry.id}${style === entry.id ? " is-active" : ""}`} onClick={() => setStyle(entry.id)} title={entry.label}>
                  <span aria-hidden="true" />
                  {entry.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <label className="adm-field">
          <span>Légende à publier avec l’image</span>
          <textarea rows={8} value={caption} onChange={(event) => setCaption(event.target.value)} />
        </label>
        <div className="adm-form-actions">
          <button type="button" className="adm-btn adm-btn-ghost" onClick={restore} title="Revenir aux textes proposés">
            <RefreshCw size={16} /> Rétablir
          </button>
          <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void copyCaption()}>
            <Copy size={16} /> {copied ? "Légende copiée" : "Copier la légende"}
          </button>
        </div>
      </section>

      <section className="adm-card adm-greet-preview">
        <header className="adm-card-header">
          <h2>Aperçu</h2>
          <span className="adm-greet-size">
            {current.label} · {current.width} × {current.height} · {current.hint}
          </span>
        </header>
        <div className={`adm-greet-frame is-${format}${loading ? " is-loading" : ""}`}>
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element -- image générée à la demande
            <img key={image.url} src={image.url} alt={`Affiche « ${title} »`} />
          ) : (
            <div className="adm-greet-placeholder">{error ? "" : "Préparation de l’affiche…"}</div>
          )}
          {loading && <span className="adm-greet-spinner" aria-label="Génération en cours" />}
        </div>
        {error && (
          <p className="adm-alert adm-alert-error" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}
        <div className="adm-form-actions">
          {canShareFiles && (
            <button type="button" className="adm-btn adm-btn-ghost" onClick={() => void share()} disabled={!image || loading}>
              <Share2 size={16} /> Partager
            </button>
          )}
          <a
            className={`adm-btn adm-btn-primary${!image || loading ? " is-disabled" : ""}`}
            href={image?.url}
            download={filename}
            aria-disabled={!image || loading}
            onClick={(event) => (!image || loading) && event.preventDefault()}
          >
            <Download size={16} /> Télécharger l’image
          </a>
        </div>
        <p className="adm-kit-hint">Publiez l’image sur la page Facebook, la chaîne WhatsApp ou TikTok, puis collez la légende : le lien du sondage y est déjà.</p>
      </section>
    </div>
  );
}
