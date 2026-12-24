"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import Link from "./Link";
import "../fetes.css";

// Vœux de Noël : affichés jusqu'au 26 décembre 2026 inclus (heure de Kinshasa), puis plus jamais.
const START = Date.parse("2026-12-24T00:00:00+01:00");
const END = Date.parse("2026-12-27T00:00:00+01:00");
const SEEN_KEY = "carrieres-voeux-noel-2026";
const IMAGE = "/fetes/noel-2026.webp";
const SPLASH_EXIT_MS = 600; // le voile de l'écran d'accueil finit de remonter

function alreadySeen() {
  try {
    return localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    return true; // stockage indisponible : on ne risque pas de montrer les vœux à chaque visite
  }
}

/**
 * Carte de vœux sur la page d'accueil : juste après l'écran d'accueil. Elle reste ouverte tant que le visiteur n'a pas cliqué
 * sur « Voir les offres » ou sur la croix (rester sur l'accueil) ; Échap et un clic à côté ne la ferment pas.
 * Après l'un de ces deux clics, il ne la revoit plus.
 */
export default function HolidayGreeting() {
  const [show, setShow] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const now = Date.now();
    if (now < START || now >= END || alreadySeen()) return;
    const image = new Image(); // chargée pendant l'écran d'accueil
    image.src = IMAGE;
    let timer = 0;
    const waitForSplash = () => {
      const splashing = document.documentElement.classList.contains("is-splashing");
      timer = window.setTimeout(splashing ? waitForSplash : () => setShow(true), splashing ? 150 : SPLASH_EXIT_MS);
    };
    timer = window.setTimeout(waitForSplash, 100);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!show || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
  }, [show]);

  if (!show) return null;
  function accept() {
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      // stockage indisponible
    }
    setShow(false);
  }

  return (
    <dialog
      ref={dialog}
      className="voeux"
      aria-labelledby="voeux-title"
      onCancel={(event) => event.preventDefault()}
      onClose={() => dialog.current?.showModal()} // fermée par le navigateur (Échap répété, bouton Retour d’Android)
    >
      <div className="voeux-card">
        {/* eslint-disable-next-line @next/next/no-img-element -- image statique déjà compressée */}
        <img src={IMAGE} width={880} height={440} alt="Des collègues fêtent Noël près d’un sapin" />
        <button type="button" className="voeux-close" onClick={accept} aria-label="Fermer et rester sur l’accueil">
          <X size={22} aria-hidden="true" />
        </button>
        <div className="voeux-text">
          <h2 id="voeux-title">Joyeux <em>Noël</em></h2>
          <p>Paix, santé et réussite à vous et à vos proches.</p>
          <p className="voeux-sign">L’équipe Carrières RDC</p>
          <Link className="pub-btn pub-btn-gold" href="/offres" onClick={accept}>
            Voir les offres <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </dialog>
  );
}
