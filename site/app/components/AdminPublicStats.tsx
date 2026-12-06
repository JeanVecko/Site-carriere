"use client";

import { useEffect, useState } from "react";
import Link from "@/app/components/Link";
import { BarChart3, ExternalLink } from "lucide-react";
import { adminHeaders, apiRequest, type PublicStatsSettings } from "../lib/api";

type Values = { views: number; applies: number; offers: number; cities: number };
type Response = { settings: PublicStatsSettings; values: Values };

const FIGURES: Array<{ key: keyof Values; label: string }> = [
  { key: "views", label: "Consultations d’offres" },
  { key: "applies", label: "Clics « Postuler »" },
  { key: "offers", label: "Offres publiées" },
  { key: "cities", label: "Villes couvertes" },
];

// Réglage du bloc « Carrières RDC en chiffres » de la page Recruteurs (masqué tant qu'il n'est pas activé).
export default function AdminPublicStats({ onSaved }: { onSaved: () => void }) {
  const [data, setData] = useState<Response | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest<Response>("/admin/settings/public-stats", { headers: adminHeaders() })
      .then(setData)
      .catch(() => setData(null));
  }, []);

  if (!data) return null;
  const { settings, values } = data;

  async function save(next: PublicStatsSettings) {
    setSaving(true);
    setError("");
    try {
      setData(await apiRequest<Response>("/admin/settings/public-stats", { method: "PUT", headers: adminHeaders(), body: JSON.stringify(next) }));
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="adm-card adm-pubstats">
      <header className="adm-card-header">
        <h2>
          <BarChart3 size={17} /> Carrières RDC en chiffres
        </h2>
        <Link href="/recruteurs" target="_blank" className="adm-pubstats-link">
          Voir la page Recruteurs <ExternalLink size={13} />
        </Link>
      </header>
      <label className="adm-pubstats-switch">
        <input type="checkbox" checked={settings.enabled} disabled={saving} onChange={(event) => save({ ...settings, enabled: event.target.checked })} />
        <span className="adm-pubstats-track" aria-hidden="true" />
        <span>{settings.enabled ? "Affiché sur la page Recruteurs" : "Masqué (les visiteurs ne voient rien)"}</span>
      </label>
      <ul className="adm-pubstats-list">
        {FIGURES.map((figure) => (
          <li key={figure.key} className={settings[figure.key] ? "is-on" : undefined}>
            <label>
              <input type="checkbox" checked={settings[figure.key]} disabled={saving} onChange={(event) => save({ ...settings, [figure.key]: event.target.checked })} />
              <span>{figure.label}</span>
            </label>
            <strong>{values[figure.key].toLocaleString("fr-FR")}</strong>
          </li>
        ))}
      </ul>
      <p className="adm-pubstats-note">
        Totaux réels, offres supprimées comprises. Cochez seulement les chiffres que vous voulez montrer ; la page se met à jour en quelques minutes.
      </p>
      {error && <p className="adm-pubstats-error">{error}</p>}
    </section>
  );
}
