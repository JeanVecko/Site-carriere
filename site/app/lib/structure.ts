// Découpe la description d'une offre (texte simple) en sections lisibles : présentation, responsabilités, profil,
// documents… Les titres sont reconnus sur leur propre ligne (« Responsabilités : », « 2. Profil recherché », « PRÉREQUIS »).
// Sert à la fiche publique et à l'aperçu des formulaires de publication. Aucune donnée n'est modifiée : le texte
// enregistré reste le même, seule sa présentation change.
import { decodeEntities } from "./api";

export type SectionKind = "intro" | "tasks" | "profile" | "docs" | "perks" | "other";
export type Block = { type: "p"; text: string } | { type: "sub"; text: string } | { type: "list"; items: string[]; ordered?: boolean };
export type Section = { kind: SectionKind; title: string; blocks: Block[] };

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Mots-clés des titres de section (comparés sans accents ni majuscules).
const KINDS: Array<[SectionKind, RegExp]> = [
  ["docs", /\b(documents?|pieces?|dossiers?|comment postuler|pour postuler|postuler|modalites|candidature|soumission|how to apply|application)\b/],
  ["profile", /\b(profils?|prerequis|qualifications?|exigences|competences|criteres|aptitudes|qualites|requirements?|skills|experience requise|formation requise|niveau d.etudes)\b/],
  ["tasks", /\b(missions?|responsabilites|taches|attributions|activites|fonctions|role|duties|responsibilities)\b/],
  ["perks", /\b(avantages|conditions|remuneration|salaire|nous offrons|ce que nous offrons|benefits)\b/],
  ["intro", /\b(description|descriptif|presentation|contexte|a propos|about|resume|objectif|introduction)\b/],
];
// Puce en début de ligne (« - », « • », « 1. », « a) »…). Une étoile seule est une puce ; « ** » ouvre du gras.
const BULLET = /^\s*(?:[-–—•·▪►✓✔→]|\*(?!\*)|\d{1,2}[.)](?=\s)|[a-z][.)](?=\s))\s*/i;
const NUMBERED_ITEM = /^\s*\d{1,2}[.)]\s/;
// Gras écrit **ainsi** (éditeur de description) : retiré pour les titres, les résumés et le partage.
export const stripMarks = (value: string) => value.replace(/\*\*/g, "");

function kindOf(title: string): SectionKind | null {
  const text = fold(title);
  for (const [kind, pattern] of KINDS) if (pattern.test(text)) return kind;
  return null;
}
function cleanTitle(line: string) {
  return stripMarks(line).replace(/^[^\p{L}\d]+/u, "").replace(/^\s*(?:\d{1,2}[.)]|[IVX]{1,4}[.)])\s*/, "").replace(/\s*:\s*$/, "").trim();
}
// Une ligne est un titre de section si elle est courte, sans point final, et soit contient un mot-clé connu,
// soit est numérotée (« 2. … »), soit se termine par « : », soit est écrite en majuscules.
// Phrase d'annonce (« Le candidat doit posséder : ») : sous-titre dans la section en cours, pas une nouvelle section.
const LEAD_IN = /^(le|la|les|l['’]|le\/la|un|une|vous|il|elle|nous|ils|en|pour|afin|dans|sous|au|aux|ses|son|sa)\b/i;

function headingKind(line: string): SectionKind | "other" | "sub" | null {
  // Ligne entièrement en gras (titre collé depuis Word) : titre de section si elle est courte.
  const boldOnly = /^\*\*[^*]+\*\*\s*:?\s*$/.test(line.trim());
  const text = stripMarks(line).trim();
  if (!text || text.length > 80 || /[.;!?]$/.test(text)) return null;
  const words = text.split(/\s+/).length;
  if (boldOnly && words <= 9 && !(LEAD_IN.test(text) && /:\s*$/.test(text))) return kindOf(cleanTitle(text)) || "other";
  const colon = /:\s*$/.test(text);
  const upper = text.length >= 6 && text === text.toUpperCase() && /\p{L}{3}/u.test(text);
  const numbered = /^(?:\d{1,2}|[A-H])[.)]\s+\p{Lu}/u.test(text);
  if (colon && LEAD_IN.test(text) && !upper) return "sub";
  const keyword = kindOf(cleanTitle(text));
  // Un mot-clé seul ne suffit que pour un titre court (« Profil recherché ») ; plus long, il faut « : », des majuscules ou un numéro.
  if (keyword && words <= 9 && (words <= 4 || colon || upper || numbered)) return keyword;
  if ((numbered && words <= 9) || (colon && words <= 7) || (upper && words <= 6)) return "other";
  return null;
}

export function structureDescription(raw: string, defaultTitle = "Description du poste"): Section[] {
  const lines = decodeEntities(raw || "").replace(/\r/g, "").split("\n").map((line) => line.trim());
  const sections: Section[] = [];
  let current: Section | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (!buffer.length) return;
    if (!current) { current = { kind: "intro", title: defaultTitle, blocks: [] }; sections.push(current); }
    const listy = current.kind !== "intro" && current.kind !== "other";
    const bullets = buffer.filter((line) => BULLET.test(line)).length;
    // Lignes courtes sans point final (énumération écrite sans puces).
    const shortLines = buffer.length >= 2 && buffer.filter((line) => line.length < 200 && !/[.!?]$/.test(line)).length >= buffer.length * .6;
    // Liste : section de tâches / profil / documents, lignes qui commencent par une puce, ou énumération.
    if ((listy && buffer.length >= 2) || bullets >= 2 || (listy && bullets >= 1) || shortLines) {
      const items = buffer.map((line) => line.replace(BULLET, "").trim()).filter(Boolean);
      if (items.length) current.blocks.push({ type: "list", items, ordered: buffer.every((line) => NUMBERED_ITEM.test(line)) });
    } else if (listy && buffer.length === 1 && buffer[0].length < 160) {
      const item = buffer[0].replace(BULLET, "").trim();
      if (item) current.blocks.push({ type: "list", items: [item] });
    } else {
      for (const line of buffer) current.blocks.push({ type: "p", text: line });
    }
    buffer = [];
  };

  for (const [index, line] of lines.entries()) {
    if (!line) { flush(); continue; }
    // « 1. … » suivi ou précédé d'une autre ligne numérotée : élément de liste numérotée, pas un titre.
    const inNumberedList = NUMBERED_ITEM.test(line) && (NUMBERED_ITEM.test(lines[index - 1] || "") || NUMBERED_ITEM.test(lines[index + 1] || ""));
    const heading = inNumberedList ? null : headingKind(line);
    if (heading) {
      flush();
      const title = cleanTitle(line);
      // Sous-titre dans la section en cours : phrase d'annonce, ou titre en majuscules sans mot-clé au milieu d'une liste.
      if (current && (heading === "sub" || (heading === "other" && !/:\s*$/.test(line) && current.blocks.length > 0 && !/^\d/.test(line)))) {
        (current as Section).blocks.push({ type: "sub", text: title });
        continue;
      }
      if (heading === "sub") { current = { kind: "intro", title: defaultTitle, blocks: [{ type: "sub", text: title }] }; sections.push(current); continue; }
      current = { kind: heading === "other" ? "other" : heading, title, blocks: [] };
      sections.push(current);
      continue;
    }
    buffer.push(line);
  }
  flush();

  // Hors présentation : plusieurs phrases courtes à la suite (une par paragraphe) forment une liste.
  for (const section of sections) {
    if (section.kind === "intro") continue;
    const merged: Block[] = [];
    for (const block of section.blocks) {
      const prev = merged[merged.length - 1];
      if (block.type === "p" && block.text.length < 240) {
        if (prev && prev.type === "list") { prev.items.push(block.text); continue; }
        merged.push({ type: "list", items: [block.text] });
        continue;
      }
      if (block.type === "list" && prev && prev.type === "list") { prev.items.push(...block.items); continue; }
      merged.push(block);
    }
    // Une « liste » d'un seul élément redevient un paragraphe.
    section.blocks = merged.map((block) => (block.type === "list" && block.items.length === 1 && section.kind === "other" ? { type: "p", text: block.items[0] } : block));
  }
  // Retire les sections sans contenu (titre seul).
  const result = sections.filter((section) => section.blocks.length > 0);
  return result.length ? result : [{ kind: "intro", title: defaultTitle, blocks: [{ type: "p", text: decodeEntities(raw || "").trim() }] }];
}

// Titres proposés dans les formulaires (bouton « Insérer »).
export const SECTION_TEMPLATES: Array<{ label: string; text: string }> = [
  { label: "Responsabilités", text: "Responsabilités :\n- \n- \n- " },
  { label: "Profil recherché", text: "Profil recherché :\n- \n- \n- " },
  { label: "Documents demandés", text: "Documents demandés :\n- CV à jour\n- Lettre de motivation\n- Copies des diplômes" },
  { label: "Avantages", text: "Ce que nous offrons :\n- \n- " },
];

// Ligne reconnue comme titre de section (sert à l'éditeur visuel pour afficher les titres comme titres).
export function isTitleLine(line: string): boolean {
  const kind = headingKind(line);
  return Boolean(kind) && kind !== "sub";
}
export const isBulletLine = (line: string) => BULLET.test(line) && !NUMBERED_ITEM.test(line);
export const isNumberedLine = (line: string) => NUMBERED_ITEM.test(line);
export const bulletText = (line: string) => line.replace(BULLET, "").trim();
// Genre de section d'un titre (« Responsabilités » → tâches…), pour que l'éditeur affiche ses lignes en liste.
export function titleKind(line: string): SectionKind | null {
  const kind = headingKind(line);
  return kind && kind !== "sub" && kind !== "other" ? kind : kind === "other" ? "other" : null;
}
// Groupe de lignes qui forme une énumération (mêmes règles que la fiche publique).
export function looksLikeList(lines: string[], sectionKind: SectionKind | null): boolean {
  if (lines.length < 2) return false;
  const listy = sectionKind !== null && sectionKind !== "intro" && sectionKind !== "other";
  const shortLines = lines.filter((line) => line.length < 200 && !/[.!?]$/.test(line)).length >= lines.length * .6;
  return listy || shortLines;
}
