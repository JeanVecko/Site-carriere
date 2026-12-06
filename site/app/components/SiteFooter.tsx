"use client";

import { useEffect, useState } from "react";
import Link from "@/app/components/Link";
import { Mail, MessageSquare, Phone, Send, X } from "lucide-react";
import { apiRequest, CONTACT_EMAIL, CONTACT_PHONE } from "../lib/api";
import SocialLinks from "./SocialLinks";
import { Brand } from "./SiteHeader";
import RevealOnScroll from "./RevealOnScroll";
import ScrollEffects from "./ScrollEffects";

// Pied de page commun, volontairement sobre : marque, trois colonnes de liens, coordonnées.
// Le formulaire de contact (accueil seulement, withContact) s'ouvre au clic sur « Écrire un message »
// ou quand on arrive par le lien /#contact.
export default function SiteFooter({ withContact = false }: { withContact?: boolean }) {
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    if (!withContact) return;
    const openOnHash = () => { if (window.location.hash === "#contact") setFormOpen(true); };
    const frame = requestAnimationFrame(openOnHash);
    window.addEventListener("hashchange", openOnHash);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("hashchange", openOnHash); };
  }, [withContact]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    try {
      await apiRequest("/messages", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      form.reset();
      setFeedback("Merci ! Votre message a bien été envoyé.");
    } catch {
      setFeedback("L’envoi a échoué. Réessayez dans un instant ou écrivez-nous par e-mail.");
    } finally {
      setPending(false);
    }
  }

  return (
    <footer className="pub-footer ft3">
      {/* Animations des pages publiques (apparition au défilement, en-tête, lecture, retour en haut). */}
      <RevealOnScroll />
      <ScrollEffects />

      <div className="pub-container ft3-grid">
        <div className="ft3-about">
          <Brand />
          <p>Les offres d’emploi, annonces et appels d’offres vérifiés en République démocratique du Congo.</p>
          <SocialLinks dark />
        </div>

        <nav className="ft3-col" aria-labelledby="ft3-candidats">
          <h3 id="ft3-candidats">Candidats</h3>
          <ul>
            <li><Link href="/offres">Offres d’emploi</Link></li>
            <li><Link href="/emplois">Emplois par ville</Link></li>
            <li><Link href="/entreprises">Entreprises qui recrutent</Link></li>
            <li><Link href="/formations">Formations</Link></li>
            <li><Link href="/alertes">Alertes e-mail</Link></li>
          </ul>
        </nav>

        <nav className="ft3-col" aria-labelledby="ft3-ressources">
          <h3 id="ft3-ressources">Ressources</h3>
          <ul>
            <li><Link href="/annonces">Annonces</Link></li>
            <li><Link href="/appels-offres">Appels d’offres</Link></li>
            <li><Link href="/conseils">Conseils carrière</Link></li>
            <li><Link href="/a-propos">À propos</Link></li>
          </ul>
        </nav>

        <div className="ft3-col pub-footer-contact" id="contact">
          <h3>Recruteurs et contact</h3>
          <ul>
            <li><Link href="/recruteurs">Publier une offre</Link></li>
            <li><Link href="/espace-recruteur">Espace recruteur</Link></li>
            <li>
              <a className="ft3-coord" href={`mailto:${CONTACT_EMAIL}`}>
                <Mail size={15} aria-hidden="true" /> {CONTACT_EMAIL}
              </a>
            </li>
            {CONTACT_PHONE && (
              <li>
                <a className="ft3-coord" href={`tel:${CONTACT_PHONE.replace(/[^\d+]/g, "")}`}>
                  <Phone size={15} aria-hidden="true" /> {CONTACT_PHONE}
                </a>
              </li>
            )}
          </ul>
          {withContact ? (
            !formOpen && (
              <button type="button" className="ft3-write" onClick={() => setFormOpen(true)} aria-expanded={false} aria-controls="ft3-form">
                <MessageSquare size={15} aria-hidden="true" /> Écrire un message
              </button>
            )
          ) : (
            <Link className="ft3-write" href="/#contact">
              <MessageSquare size={15} aria-hidden="true" /> Écrire un message
            </Link>
          )}
        </div>
      </div>

      {/* Formulaire de contact : replié par défaut, sur toute la largeur quand il est ouvert. */}
      {withContact && formOpen && (
        <div className="pub-container">
          <form className="ft3-form" id="ft3-form" onSubmit={handleSubmit}>
            <div className="ft3-form-head">
              <strong>Écrire à Carrières RDC</strong>
              <button type="button" onClick={() => setFormOpen(false)} aria-label="Fermer le formulaire">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <input name="name" type="text" placeholder="Votre nom" aria-label="Votre nom" required />
            <input name="email" type="email" placeholder="Votre e-mail" aria-label="Votre e-mail" required />
            <input name="subject" type="text" placeholder="Sujet" aria-label="Sujet" required />
            <textarea name="message" rows={3} placeholder="Décrivez l’offre à publier, ou votre question…" aria-label="Votre message" required />
            <button className="pub-btn pub-btn-gold" type="submit" disabled={pending}>
              <Send size={15} /> {pending ? "Envoi…" : "Envoyer"}
            </button>
            {feedback && (
              <p className="pub-form-feedback" role="status">
                {feedback}
              </p>
            )}
          </form>
        </div>
      )}

      <div className="ft3-bottom">
        <div className="pub-container">
          <span>© {new Date().getFullYear()} Carrières RDC</span>
          <Link href="/mentions-legales">Mentions légales et confidentialité</Link>
        </div>
      </div>
    </footer>
  );
}
