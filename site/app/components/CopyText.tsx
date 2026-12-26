"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyDialog } from "./Dialogs";

/** Bouton « Copier » d'une coordonnée (e-mail ou téléphone du recruteur). */
export default function CopyText({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      void copyDialog({ title: label, message: "La copie automatique n’est pas disponible sur cet appareil.", text });
    }
  }

  return (
    <button type="button" className="fe-copy" onClick={copy} aria-label={copied ? "Copié" : label} title={label}>
      {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
      <span aria-live="polite">{copied ? "Copié" : "Copier"}</span>
    </button>
  );
}
