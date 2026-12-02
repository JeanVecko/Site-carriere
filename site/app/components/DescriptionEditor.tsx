"use client";

import { useEffect, useRef, useState } from "react";
import { Bold, Eye, EyeOff, Heading, List, ListOrdered, Pilcrow } from "lucide-react";
import OfferDescription from "./OfferDescription";
import { SECTION_TEMPLATES } from "../lib/structure";
import { htmlToText, pastedToText, textToHtml } from "../lib/richtext";

type Props = {
  defaultValue?: string;
  placeholder?: string;
  rows?: number;
  minLength?: number;
  required?: boolean;
  maxLength?: number;
  // Titre de la première section quand le texte commence sans titre (« Description du poste »).
  defaultTitle?: string;
};
type Active = { bold: boolean; ul: boolean; ol: boolean; title: boolean };

// Bouton de la barre d'outils (le clic ne retire pas le curseur de la zone de texte).
function Tool({ label, icon: Icon, on, onClick }: { label: string; icon: typeof Bold; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`desc-editor-tool${on ? " is-on" : ""}`} title={label} aria-label={label} aria-pressed={on} onMouseDown={(event) => event.preventDefault()} onClick={onClick}>
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

// execCommand est ancien mais reste la seule commande d'édition prise en charge partout pour une zone modifiable.
const exec = (command: string, value?: string) => document.execCommand(command, false, value);

// Zone « Description » des formulaires de publication, mise en forme comme dans Word : titres de section, gras,
// listes à puces et numérotées. Le collage depuis Word, un PDF ou un site garde les titres, les puces et le gras.
// Ce qui est enregistré reste un texte simple (champ « description » du formulaire), jamais du HTML.
export default function DescriptionEditor({ defaultValue = "", placeholder, rows = 8, minLength = 0, required, maxLength, defaultTitle }: Props) {
  const editorRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [preview, setPreview] = useState(false);
  const [active, setActive] = useState<Active>({ bold: false, ul: false, ol: false, title: false });
  const [error, setError] = useState("");

  // Contenu initial (et après « Vider le formulaire » / publication réussie).
  useEffect(() => {
    if (editorRef.current) editorRef.current.innerHTML = textToHtml(defaultValue);
    const form = valueRef.current?.form;
    if (!form) return;
    const onReset = () => {
      if (editorRef.current) editorRef.current.innerHTML = textToHtml(defaultValue);
      setValue(defaultValue);
      setError("");
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [defaultValue]);

  // Validation du formulaire : obligatoire et longueur minimale (le champ caché ne le fait pas tout seul).
  useEffect(() => {
    const field = valueRef.current;
    if (!field) return;
    const length = value.replace(/\*\*/g, "").trim().length;
    field.setCustomValidity(required && length === 0 ? "La description est obligatoire." : length > 0 && length < minLength ? `La description doit faire au moins ${minLength} caractères.` : "");
  }, [value, required, minLength]);

  function sync() {
    if (!editorRef.current) return;
    const text = htmlToText(editorRef.current);
    setValue(maxLength ? text.slice(0, maxLength) : text);
    if (error) setError("");
  }
  function refreshActive() {
    try {
      const block = String(document.queryCommandValue("formatBlock") || "").toLowerCase();
      setActive({ bold: document.queryCommandState("bold"), ul: document.queryCommandState("insertUnorderedList"), ol: document.queryCommandState("insertOrderedList"), title: /h[1-6]/.test(block) });
    } catch {
      // navigateur sans queryCommandState : boutons sans état actif
    }
  }
  function run(action: () => void) {
    editorRef.current?.focus();
    exec("defaultParagraphSeparator", "p");
    action();
    sync();
    refreshActive();
  }
  // Titre et listes s'excluent : on sort d'abord de l'un avant d'appliquer l'autre (sinon le navigateur les imbrique).
  function toggleTitle() {
    run(() => {
      if (document.queryCommandState("insertUnorderedList")) exec("insertUnorderedList");
      if (document.queryCommandState("insertOrderedList")) exec("insertOrderedList");
      exec("formatBlock", active.title ? "p" : "h3");
    });
  }
  function toggleList(command: "insertUnorderedList" | "insertOrderedList") {
    run(() => {
      if (/h[1-6]/i.test(String(document.queryCommandValue("formatBlock") || ""))) exec("formatBlock", "p");
      exec(command);
    });
  }
  function insertTemplate(text: string) {
    run(() => {
      const editor = editorRef.current!;
      // Sans curseur dans la zone, la rubrique s'ajoute à la fin.
      const selection = window.getSelection();
      if (!selection || !selection.rangeCount || !editor.contains(selection.anchorNode)) {
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      exec("insertHTML", textToHtml(text));
    });
  }
  function onPaste(event: React.ClipboardEvent<HTMLDivElement>) {
    event.preventDefault();
    const text = pastedToText(event.clipboardData.getData("text/html"), event.clipboardData.getData("text/plain"));
    if (!text) return;
    exec("insertHTML", textToHtml(text));
    sync();
  }

  const empty = !value.trim();

  return (
    <div className="desc-editor">
      <div className="desc-editor-bar" role="toolbar" aria-label="Mise en forme de la description">
        <Tool label="Titre de section" icon={Heading} on={active.title} onClick={toggleTitle} />
        <Tool label="Paragraphe normal" icon={Pilcrow} on={false} onClick={() => run(() => exec("formatBlock", "p"))} />
        <Tool label="Gras" icon={Bold} on={active.bold} onClick={() => run(() => exec("bold"))} />
        <Tool label="Liste à puces" icon={List} on={active.ul} onClick={() => toggleList("insertUnorderedList")} />
        <Tool label="Liste numérotée" icon={ListOrdered} on={active.ol} onClick={() => toggleList("insertOrderedList")} />
        <span className="desc-editor-sep" aria-hidden="true" />
        {SECTION_TEMPLATES.map((template) => (
          <button key={template.label} type="button" className="desc-editor-chip" onMouseDown={(event) => event.preventDefault()} onClick={() => insertTemplate(template.text)}>
            + {template.label}
          </button>
        ))}
        <button type="button" className={`desc-editor-chip desc-editor-preview-btn${preview ? " is-on" : ""}`} onClick={() => setPreview((on) => !on)} aria-pressed={preview}>
          {preview ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />} Aperçu de la fiche
        </button>
      </div>
      <div
        ref={editorRef}
        className={`desc-editor-area${empty ? " is-empty" : ""}${error ? " is-invalid" : ""}`}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Description"
        data-placeholder={placeholder}
        style={{ minHeight: `${Math.max(rows, 4) * 1.6 + 1.5}em` }}
        onInput={sync}
        onPaste={onPaste}
        onKeyUp={refreshActive}
        onMouseUp={refreshActive}
        onFocus={() => exec("defaultParagraphSeparator", "p")}
      />
      {/* Valeur envoyée avec le formulaire (texte simple). */}
      <textarea
        ref={valueRef}
        className="desc-editor-value"
        name="description"
        value={value}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
        onInvalid={(event) => {
          setError((event.target as HTMLTextAreaElement).validationMessage);
          editorRef.current?.focus();
        }}
      />
      {error && <p className="desc-editor-error" role="alert">{error}</p>}
      <p className="desc-editor-hint">
        Mettez en forme comme dans Word, ou collez directement le texte d’un document Word, d’un PDF ou d’un site : les titres, les puces et le
        gras sont conservés. Chaque titre de section devient une carte sur la fiche de l’offre.
      </p>
      {preview && (
        <div className="desc-editor-preview" aria-label="Aperçu de la description">
          {empty ? <p className="desc-editor-hint">L’aperçu apparaît ici dès que vous écrivez la description.</p> : <OfferDescription text={value} defaultTitle={defaultTitle} asCards={false} />}
        </div>
      )}
    </div>
  );
}
