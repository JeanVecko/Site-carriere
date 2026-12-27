"use client";

import { useRef, useState } from "react";
import { CircleCheck, FileText, Lock, Send, TriangleAlert } from "lucide-react";
import { EDUCATION_LEVELS, apiRequest } from "../lib/api";
import { visitSource } from "../lib/visitSource";

const CV_MAX_BYTES = 2 * 1024 * 1024;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
    reader.readAsDataURL(file);
  });
}

/** Candidature sur Carrières RDC (offres des entreprises partenaires) : sans compte, CV en PDF, accord du candidat.
 *  La candidature arrive directement dans l'espace recruteur de l'entreprise. */
export default function ApplyForm({ offerId, company }: { offerId: number | string; company: string }) {
  const [state, setState] = useState<{ status: "idle" | "pending" | "ok" | "error"; text: string }>({ status: "idle", text: "" });
  const [fileName, setFileName] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  function pickFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return setFileName("");
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
      event.target.value = "";
      setFileName("");
      return setState({ status: "error", text: "Le CV doit être un fichier PDF." });
    }
    if (file.size > CV_MAX_BYTES) {
      event.target.value = "";
      setFileName("");
      return setState({ status: "error", text: "Le CV dépasse 2 Mo. Enregistrez-le en PDF plus léger." });
    }
    setFileName(file.name);
    if (state.status === "error") setState({ status: "idle", text: "" });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const file = fileInput.current?.files?.[0];
    if (!file) return setState({ status: "error", text: "Joignez votre CV en PDF." });
    setState({ status: "pending", text: "" });
    try {
      const dataUrl = (await readAsDataUrl(file)).replace(/^data:[^;]*;/, "data:application/pdf;");
      await apiRequest(`/announcements/${encodeURIComponent(String(offerId))}/applications?source=${encodeURIComponent(visitSource())}`, {
        method: "POST",
        body: JSON.stringify({
          full_name: values.get("full_name"),
          email: values.get("email"),
          phone: values.get("phone"),
          message: values.get("message"),
          education_level: values.get("education_level") === "" ? null : Number(values.get("education_level")),
          experience_years: values.get("experience_years") === "" ? null : Number(values.get("experience_years")),
          consent: values.get("consent") === "on",
          website: values.get("website"),
          cv: { name: file.name, dataUrl },
        }),
      });
      setState({ status: "ok", text: "" });
    } catch (error) {
      setState({ status: "error", text: error instanceof Error ? error.message : "Envoi impossible. Réessayez." });
    }
  }

  if (state.status === "ok") {
    return (
      <div className="apf-done" role="status">
        <CircleCheck size={28} aria-hidden="true" />
        <strong>Candidature envoyée !</strong>
        <p>
          Votre CV a été transmis à {company}. C’est l’entreprise qui étudie les candidatures et qui contacte les candidats
          retenus. Une confirmation vous est envoyée par e-mail.
        </p>
      </div>
    );
  }

  return (
    <form className="apf" onSubmit={submit} noValidate={false}>
      <label className="rec-field">
        <span>Nom complet *</span>
        <input name="full_name" type="text" required minLength={3} maxLength={120} autoComplete="name" />
      </label>
      <label className="rec-field">
        <span>E-mail *</span>
        <input name="email" type="email" required maxLength={160} autoComplete="email" />
      </label>
      <label className="rec-field">
        <span>Téléphone *</span>
        <input name="phone" type="tel" required maxLength={30} autoComplete="tel" placeholder="+243 …" />
      </label>
      <div className="apf-row">
        <label className="rec-field">
          <span>Niveau d’études *</span>
          <select name="education_level" required defaultValue="">
            <option value="" disabled>
              Choisir…
            </option>
            {EDUCATION_LEVELS.map((level) => (
              <option key={level.value} value={level.value}>
                {level.label}
              </option>
            ))}
          </select>
        </label>
        <label className="rec-field">
          <span>Années d’expérience dans ce métier *</span>
          <input name="experience_years" type="number" required min={0} max={40} step={1} inputMode="numeric" placeholder="Ex. 3" />
        </label>
      </div>
      <div className="rec-field">
        <span>CV en PDF (2 Mo maximum) *</span>
        <label className={`apf-file${fileName ? " has-file" : ""}`}>
          <FileText size={18} aria-hidden="true" />
          <em>{fileName || "Choisir mon CV"}</em>
          <input ref={fileInput} name="cv" type="file" accept="application/pdf,.pdf" required onChange={pickFile} />
        </label>
      </div>
      <label className="rec-field">
        <span>Message (facultatif)</span>
        <textarea name="message" rows={3} maxLength={2000} placeholder="Quelques mots sur votre motivation" />
      </label>
      {/* Champ piège invisible : seuls les robots le remplissent. */}
      <input className="apf-trap" name="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <label className="apf-consent">
        <input name="consent" type="checkbox" required />
        <span>J’accepte que mon CV et mes coordonnées soient transmis à {company} pour ce recrutement.</span>
      </label>
      {state.status === "error" && (
        <p className="rec-alert" role="alert">
          <TriangleAlert size={16} /> {state.text}
        </p>
      )}
      <button className="pub-btn pub-btn-gold pub-btn-block" type="submit" disabled={state.status === "pending"}>
        <Send size={16} /> {state.status === "pending" ? "Envoi en cours…" : "Envoyer ma candidature"}
      </button>
      <p className="apf-privacy">
        <Lock size={13} aria-hidden="true" /> Gratuit. Votre CV n’est visible que par {company}.
      </p>
    </form>
  );
}
