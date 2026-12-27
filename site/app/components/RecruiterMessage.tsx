"use client";

import { useEffect, useState } from "react";
import { MessageCircle, RotateCcw, Send, TriangleAlert, X } from "lucide-react";
import { MESSAGE_KINDS, apiRequest, decodeEntities, formatDate, recruiterHeaders, type JobApplication, type MessageKind } from "../lib/api";

type Interview = { date: string; time: string; place: string };

const longDate = (value: string) =>
  new Date(`${value}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

// Modèles de messages : le recruteur relit et modifie le texte avant l'envoi.
function template(kind: MessageKind, item: JobApplication, organization: string, interview: Interview) {
  const job = decodeEntities(item.offer_title);
  const intro = `Bonjour ${item.full_name},\n\n`;
  const end = `\n\nBien cordialement,\n${organization}`;
  if (kind === "entretien")
    return {
      subject: `Invitation à un entretien : ${job}`,
      text: `${intro}Votre candidature au poste « ${job} » a retenu notre attention. Nous vous invitons à un entretien :\n\nDate : ${interview.date ? longDate(interview.date) : "[date]"}\nHeure : ${interview.time ? interview.time.replace(":", " h ") : "[heure]"}\nLieu : ${interview.place.trim() || "[lieu]"}\n\nMerci de confirmer votre présence en répondant à ce message.${end}`,
    };
  if (kind === "preselection")
    return {
      subject: `Votre candidature est présélectionnée : ${job}`,
      text: `${intro}Votre candidature au poste « ${job} » est présélectionnée. Nous reviendrons vers vous pour la suite du recrutement.${end}`,
    };
  if (kind === "retenue")
    return {
      subject: `Votre candidature est retenue : ${job}`,
      text: `${intro}Nous avons le plaisir de vous informer que votre candidature au poste « ${job} » est retenue. Nous vous contacterons très vite pour les prochaines étapes.${end}`,
    };
  if (kind === "refus")
    return {
      subject: `Votre candidature : ${job}`,
      text: `${intro}Nous vous remercions de l’intérêt porté à notre entreprise et du temps consacré à votre candidature au poste « ${job} ».\n\nAprès étude, nous ne pouvons pas y donner une suite favorable. Cette décision ne remet pas en cause vos compétences, et nous vous souhaitons une pleine réussite dans vos recherches.${end}`,
    };
  return { subject: `Votre candidature : ${job}`, text: `${intro}${end.trimStart()}` };
}

/** Message à un candidat : modèle choisi, relu par le recruteur, puis envoyé par e-mail ou ouvert dans WhatsApp. */
export default function RecruiterMessage({
  item,
  organization,
  whatsapp,
  onClose,
  onSent,
}: {
  item: JobApplication;
  organization: string;
  whatsapp: string;
  onClose: () => void;
  onSent: (item: JobApplication) => void;
}) {
  const [kind, setKind] = useState<MessageKind>("entretien");
  const [interview, setInterview] = useState<Interview>({ date: "", time: "", place: "" });
  const [edited, setEdited] = useState<{ subject?: string; text?: string }>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const model = template(kind, item, organization, interview);
  const subject = edited.subject ?? model.subject;
  const text = edited.text ?? model.text;
  const info = MESSAGE_KINDS.find((entry) => entry.value === kind);
  const incomplete = /\[(date|heure|lieu)\]/.test(text);

  useEffect(() => {
    const close = (event: KeyboardEvent) => event.key === "Escape" && !pending && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose, pending]);

  const checkComplete = () => {
    if (incomplete) setError("Complétez la date, l’heure et le lieu de l’entretien.");
    return !incomplete;
  };

  async function send() {
    if (!checkComplete()) return;
    setPending(true);
    setError("");
    try {
      onSent(
        await apiRequest<JobApplication>(`/recruiter/applications/${encodeURIComponent(String(item.id))}/message`, {
          method: "POST",
          headers: recruiterHeaders(),
          body: JSON.stringify({ kind, subject, text }),
        })
      );
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Envoi impossible.");
      setPending(false);
    }
  }

  return (
    <div className="rec-modal-backdrop" onClick={() => !pending && onClose()}>
      <div className="rec-card rec-modal rmsg" role="dialog" aria-modal="true" aria-labelledby="message-title" onClick={(event) => event.stopPropagation()}>
        <div className="rec-modal-head">
          <h2 id="message-title">Écrire à {item.full_name}</h2>
          <button type="button" className="rec-modal-close" onClick={onClose} disabled={pending} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        {item.last_message_at && <p className="rec-muted">Dernier message envoyé le {formatDate(item.last_message_at)}.</p>}

        <label className="rec-field">
          <span>Type de message</span>
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as MessageKind);
              setEdited({});
              setError("");
            }}
          >
            {MESSAGE_KINDS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>

        {kind === "entretien" && edited.text === undefined && (
          <div className="rmsg-interview">
            <label className="rec-field">
              <span>Date</span>
              <input type="date" value={interview.date} onChange={(event) => setInterview({ ...interview, date: event.target.value })} />
            </label>
            <label className="rec-field">
              <span>Heure</span>
              <input type="time" value={interview.time} onChange={(event) => setInterview({ ...interview, time: event.target.value })} />
            </label>
            <label className="rec-field">
              <span>Lieu</span>
              <input type="text" value={interview.place} maxLength={160} placeholder="Adresse ou appel vidéo" onChange={(event) => setInterview({ ...interview, place: event.target.value })} />
            </label>
          </div>
        )}

        <label className="rec-field">
          <span>Objet</span>
          <input type="text" value={subject} maxLength={160} onChange={(event) => setEdited({ ...edited, subject: event.target.value })} />
        </label>
        <label className="rec-field">
          <span>Message</span>
          <textarea rows={11} value={text} maxLength={4000} onChange={(event) => setEdited({ ...edited, text: event.target.value })} />
        </label>
        {(edited.text !== undefined || edited.subject !== undefined) && (
          <button type="button" className="rap-why-toggle" onClick={() => setEdited({})}>
            <RotateCcw size={14} aria-hidden="true" /> Reprendre le modèle
          </button>
        )}

        <p className="rec-muted rmsg-note">
          {item.email ? "La réponse du candidat arrivera dans votre boîte e-mail." : "Ce candidat n’a pas donné d’adresse e-mail."}
          {item.email && info?.status ? ` À l’envoi, son statut devient « ${info.status} ».` : ""}
        </p>
        {error && (
          <p className="rec-alert" role="alert">
            <TriangleAlert size={16} /> {error}
          </p>
        )}
        <div className="rmsg-actions">
          {whatsapp && (
            <a
              className="pub-btn pub-btn-outline"
              href={`${whatsapp}?text=${encodeURIComponent(text)}`}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => {
                if (!checkComplete()) event.preventDefault();
              }}
            >
              <MessageCircle size={16} /> Ouvrir dans WhatsApp
            </a>
          )}
          {item.email && (
            <button type="button" className="pub-btn pub-btn-gold" onClick={() => void send()} disabled={pending}>
              <Send size={16} /> {pending ? "Envoi…" : "Envoyer l’e-mail"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
