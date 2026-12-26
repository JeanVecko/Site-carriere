"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { SOCIAL_NETWORKS } from "./SocialLinks";
import { copyDialog } from "./Dialogs";

const icon = (name: string) => SOCIAL_NETWORKS.find((network) => network.name === name)?.path || "";

const LINKEDIN_PATH =
  "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z";

// Boutons de partage d'une offre (WhatsApp, Facebook, LinkedIn sur les offres d'emploi, copie du lien).
export default function ShareButtons({ url, title, linkedin = false }: { url: string; title: string; linkedin?: boolean }) {
  const [copied, setCopied] = useState(false);
  // Liens partagés marqués ?src=… : le bilan du recruteur sait que la visite vient de WhatsApp ou de Facebook.
  const tagged = (src: string) => `${url}${url.includes("?") ? "&" : "?"}src=${src}`;
  const text = `${title} — ${tagged("whatsapp")}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      void copyDialog({ title: "Copiez le lien de l’offre", message: "La copie automatique n’est pas disponible sur cet appareil.", text: url });
    }
  }

  return (
    <div className="pub-share-buttons">
      <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path fill="currentColor" d={icon("WhatsApp")} />
        </svg>
        WhatsApp
      </a>
      <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(tagged("facebook"))}`} target="_blank" rel="noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path fill="currentColor" d={icon("Facebook")} />
        </svg>
        Facebook
      </a>
      {linkedin && (
        <a href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(tagged("linkedin"))}`} target="_blank" rel="noreferrer">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path fill="currentColor" d={LINKEDIN_PATH} />
          </svg>
          LinkedIn
        </a>
      )}
      <button type="button" onClick={copy}>
        {copied ? <Check size={15} /> : <Link2 size={15} />} {copied ? "Lien copié" : "Copier le lien"}
      </button>
    </div>
  );
}
