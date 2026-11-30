"use client";

import { useEffect, useRef, useState } from "react";
import { Eye, MapPin, MousePointerClick, Newspaper } from "lucide-react";
import type { PublicStats as Stats } from "../lib/api";

// Bloc « Carrières RDC en chiffres » (page Recruteurs) : vrais totaux, affichés seulement si l'administrateur l'a activé.
const ITEMS = [
  { key: "views", label: "consultations d’offres", icon: Eye },
  { key: "applies", label: "clics « Postuler »", icon: MousePointerClick },
  { key: "offers", label: "offres publiées", icon: Newspaper },
  { key: "cities", label: "villes couvertes", icon: MapPin },
] as const;

function useCountUp(target: number, start: boolean, duration = 1600) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!start) return;
    // Sans animation si le visiteur l'a demandé : la valeur finale s'affiche dès la première image.
    const length = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration;
    let frame = 0;
    const begin = performance.now();
    const tick = (now: number) => {
      const k = length ? Math.min(1, (now - begin) / length) : 1;
      setValue(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, start, duration]);
  return value;
}

function Figure({ value, label, icon: Icon, start, delay }: { value: number; label: string; icon: typeof Eye; start: boolean; delay: number }) {
  const shown = useCountUp(value, start);
  return (
    <li className={start ? "is-in" : undefined} style={{ transitionDelay: `${delay}ms` }}>
      <span className="pub-stats-icon" aria-hidden="true">
        <Icon size={22} />
      </span>
      <strong>{shown.toLocaleString("fr-FR")}</strong>
      <span>{label}</span>
    </li>
  );
}

export default function PublicStats({ stats }: { stats: Stats }) {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const items = ITEMS.filter((item) => typeof stats[item.key] === "number");

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.3 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  if (!stats.enabled || items.length === 0) return null;
  return (
    <section ref={ref} className="pub-stats" aria-labelledby="stats-title">
      <h2 id="stats-title">
        Carrières RDC <em>en chiffres</em>
      </h2>
      <p>Les résultats réels de la plateforme, mis à jour automatiquement.</p>
      <ul className={`pub-stats-grid is-${items.length}`}>
        {items.map((item, index) => (
          <Figure key={item.key} value={stats[item.key] as number} label={item.label} icon={item.icon} start={visible} delay={index * 120} />
        ))}
      </ul>
    </section>
  );
}
