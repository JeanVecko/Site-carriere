"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Mail, Megaphone, MessageSquare, Phone, Send } from "lucide-react";
import { apiRequest, CONTACT_EMAIL, CONTACT_PHONE } from "../lib/api";
import SocialLinks from "./SocialLinks";
import { Brand } from "./SiteHeader";
import RevealOnScroll from "./RevealOnScroll";
import ScrollEffects from "./ScrollEffects";

// Pied de page commun. Le formulaire de contact n'est affiché que sur l'accueil (withContact).
export default function SiteFooter({ withContact = false }: { withContact?: boolean }) {
  const [feedback, setFeedback] = useState("");
  const [pending, setPending] = useState(false);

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
    <footer className="pub-footer ft2">
      {/* Animations des pages publiques (apparition au défilement, en-tête, lecture, retour en haut). */}
      <RevealOnScroll />
      <ScrollEffects />

      {/* ----- Bande recruteurs ----- */}
      <div className="pub-container">
        <div className="ft2-cta">
          <span className="ft2-cta-icon" aria-hidden="true">
            <Megaphone size={22} />
          </span>
          <div className="ft2-cta-text">
            <strong>Vous recrutez ? Publiez vos offres sur Carrières RDC</strong>
            <p>Offres vérifiées et en ligne en moins de 24 h, relayées sur Facebook, WhatsApp et TikTok.</p>
          </div>
          <div className="ft2-cta-actions">
            <Link className="pub-btn pub-btn-gold" href="/recruteurs">
              Publier une offre <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <Link className="pub-btn ft2-btn-ghost" href={withContact ? "#contact" : "/#contact"}>
              <MessageSquare size={16} aria-hidden="true" /> Écrire un message
            </Link>
          </div>
        </div>
      </div>

      {/* ----- Liens, coordonnées et formulaire ----- */}
      <div className="pub-container ft2-grid">
        <div className="ft2-about">
          <Brand />
          <p>Offres d’emploi, annonces et appels d’offres en République démocratique du Congo, vérifiés et publiés chaque jour.</p>
          <SocialLinks dark />
        </div>

        <nav className="ft2-col" aria-labelledby="ft2-candidats">
          <h3 id="ft2-candidats">Pour les candidats</h3>
          <ul>
            <li><Link href="/offres">Offres d’emploi</Link></li>
            <li><Link href="/emplois">Emplois par ville</Link></li>
            <li><Link href="/entreprises">Entreprises qui recrutent</Link></li>
            <li><Link href="/formations">Formations</Link></li>
            <li><Link href="/alertes">Alertes e-mail</Link></li>
            <li><Link href="/mes-offres">Mes offres sauvegardées</Link></li>
          </ul>
        </nav>

        <nav className="ft2-col" aria-labelledby="ft2-rubriques">
          <h3 id="ft2-rubriques">Rubriques</h3>
          <ul>
            <li><Link href="/annonces">Annonces</Link></li>
            <li><Link href="/appels-offres">Appels d’offres</Link></li>
            <li><Link href="/conseils">Conseils carrière</Link></li>
            <li><Link href="/espace-recruteur">Espace recruteur</Link></li>
            <li><Link href="/a-propos">À propos</Link></li>
          </ul>
        </nav>

        <div className="ft2-contact pub-footer-contact" id="contact">
          <h3>Nous contacter</h3>
          <ul className="ft2-coords">
            <li>
              <a href={`mailto:${CONTACT_EMAIL}`}>
                <span aria-hidden="true"><Mail size={15} /></span> {CONTACT_EMAIL}
              </a>
            </li>
            {CONTACT_PHONE && (
              <li>
                <a href={`tel:${CONTACT_PHONE.replace(/[^\d+]/g, "")}`}>
                  <span aria-hidden="true"><Phone size={15} /></span> {CONTACT_PHONE}
                </a>
              </li>
            )}
          </ul>
          {withContact && (
            <form className="ft2-form" onSubmit={handleSubmit}>
              <input name="name" type="text" placeholder="Votre nom" aria-label="Votre nom" required />
              <input name="email" type="email" placeholder="Votre e-mail" aria-label="Votre e-mail" required />
              <input className="ft2-span" name="subject" type="text" placeholder="Sujet" aria-label="Sujet" required />
              <textarea className="ft2-span" name="message" rows={3} placeholder="Décrivez l’offre à publier, ou votre question…" aria-label="Votre message" required />
              <button className="pub-btn pub-btn-gold ft2-span" type="submit" disabled={pending}>
                <Send size={15} /> {pending ? "Envoi…" : "Envoyer le message"}
              </button>
              {feedback && (
                <p className="pub-form-feedback ft2-span" role="status">
                  {feedback}
                </p>
              )}
            </form>
          )}
        </div>
      </div>

      <div className="ft2-bottom">
        <div className="pub-container">
          <span>© {new Date().getFullYear()} Carrières RDC. Tous droits réservés.</span>
          <nav aria-label="Informations légales">
            <Link href="/mentions-legales">Mentions légales et confidentialité</Link>
            <Link href="/a-propos">Qui sommes-nous ?</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
