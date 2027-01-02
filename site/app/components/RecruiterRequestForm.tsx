"use client";

import { useEffect, useRef, useState } from "react";
import { CircleCheck, Send, TriangleAlert } from "lucide-react";
import { API_BASE, apiRequest } from "../lib/api";
import { type PartnerLink, partnerLink } from "../lib/partnerLink";
import "../inscription-recruteur.css";

const PLANS = [
  { id: "publication", title: "Une publication", text: "Une seule offre à diffuser" },
  { id: "abonnement", title: "Abonnement mensuel", text: "Plusieurs offres chaque mois" },
];

/**
 * Demande d'un recruteur qui veut publier. Rien n'est payé ni publié ici : l'équipe vérifie la demande,
 * puis envoie les conditions et la facture.
 */
export default function RecruiterRequestForm() {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const link = useRef<PartnerLink | null>(null);
  const done = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const current = partnerLink();
    link.current = current.link;
    if (current.link && current.arrived) {
      fetch(`${API_BASE}/referrals/click?${new URLSearchParams({ source: current.link.source })}`, { method: "POST", keepalive: true }).catch(() => {});
    }
  }, []);

  // Le formulaire est remplacé par une confirmation bien plus courte : on la ramène à l’écran.
  useEffect(() => {
    if (status !== "sent") return;
    done.current?.scrollIntoView({ block: "center" });
    done.current?.focus({ preventScroll: true });
  }, [status]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setStatus("sending");
    setMessage("");
    try {
      await apiRequest("/recruiter-requests", {
        method: "POST",
        body: JSON.stringify({ ...values, consent: values.consent === "on", ...(link.current || {}) }),
        retry: true, // l'API ignore un second envoi identique
      });
      setStatus("sent");
      form.reset();
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "La demande n’a pas pu être envoyée. Réessayez.");
    }
  }

  if (status === "sent") {
    return (
      <div className="rreq-done" role="status" ref={done} tabIndex={-1}>
        <CircleCheck size={28} aria-hidden="true" />
        <h3>Votre demande est bien reçue</h3>
        <p>Nous vérifions les informations, puis nous vous envoyons les conditions et la facture. Ne payez rien avant de l’avoir reçue.</p>
        <button type="button" className="pub-btn pub-btn-outline" onClick={() => setStatus("idle")}>Envoyer une autre demande</button>
      </div>
    );
  }

  return (
    <form className="rreq-form" onSubmit={handleSubmit}>
      <label className="pub-alert-field">
        <span>Entreprise ou organisation *</span>
        <input name="company" required maxLength={120} autoComplete="organization" />
      </label>
      <label className="pub-alert-field">
        <span>Votre nom *</span>
        <input name="contact_name" required maxLength={120} autoComplete="name" />
      </label>
      <label className="pub-alert-field">
        <span>E-mail professionnel *</span>
        <input name="email" type="email" required maxLength={160} autoComplete="email" />
      </label>
      <label className="pub-alert-field">
        <span>Téléphone ou WhatsApp *</span>
        <input name="phone" type="tel" required maxLength={40} autoComplete="tel" placeholder="+243 …" />
      </label>
      <label className="pub-alert-field rreq-wide">
        <span>Poste à publier *</span>
        <input name="job_title" required maxLength={160} placeholder="Ex. : Comptable senior, Kinshasa" />
      </label>
      <fieldset className="rreq-plans rreq-wide">
        <legend>Ce que vous souhaitez *</legend>
        {PLANS.map((plan, index) => (
          <label key={plan.id}>
            <input type="radio" name="plan" value={plan.id} defaultChecked={index === 0} />
            <span>
              <strong>{plan.title}</strong>
              <small>{plan.text}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="pub-alert-field rreq-wide">
        <span>Détails de l’offre (facultatif)</span>
        <textarea name="details" rows={4} maxLength={3000} placeholder="Missions, profil recherché, date limite, lien ou e-mail pour postuler…" />
      </label>
      <label className="rreq-trap" aria-hidden="true">
        Site web
        <input name="website" tabIndex={-1} autoComplete="off" />
      </label>
      <label className="rreq-consent rreq-wide">
        <input type="checkbox" name="consent" required />
        <span>
          J’accepte que Carrières RDC utilise ces informations pour traiter ma demande et me contacter. Si je viens par le
          lien d’un partenaire, il verra le nom de mon entreprise, la formule choisie et les paiements qui lui donnent une
          commission, jamais mes coordonnées.
        </span>
      </label>
      <div className="pub-alert-actions">
        <button className="pub-btn pub-btn-gold" type="submit" disabled={status === "sending"}>
          <Send size={16} /> {status === "sending" ? "Envoi…" : "Envoyer ma demande"}
        </button>
        <small>Aucun paiement à cette étape.</small>
      </div>
      {status === "error" && (
        <p className="pub-alert-feedback is-error" role="alert">
          <TriangleAlert size={16} /> {message}
        </p>
      )}
    </form>
  );
}
