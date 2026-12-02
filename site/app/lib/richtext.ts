// Éditeur visuel de description : conversion entre le texte enregistré (texte simple) et l'affichage mis en forme.
// Format du texte : un titre de section par ligne terminé par « : », une puce « - » ou « 1. » par élément,
// le gras écrit **ainsi**, une ligne vide entre deux blocs. Aucun HTML n'est jamais enregistré.
import { bulletText, isBulletLine, isNumberedLine, isTitleLine, looksLikeList, titleKind } from "./structure";

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const inlineHtml = (value: string) => escapeHtml(value).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*\*/g, "");

/** Texte enregistré → HTML de l'éditeur (titres, paragraphes, listes, gras). */
export function textToHtml(text: string): string {
  const raw = (text || "").replace(/\r/g, "").split("\n").map((line) => line.trim());
  // Énumérations écrites sans puces (anciennes offres) : mêmes règles que la fiche publique, pour qu'elles s'ouvrent en liste.
  const lines: string[] = [];
  let kind: ReturnType<typeof titleKind> = null;
  for (let i = 0; i < raw.length; i++) {
    const line = raw[i];
    if (!line || isBulletLine(line) || isNumberedLine(line)) { lines.push(line); continue; }
    if (isTitleLine(line)) { kind = titleKind(line); lines.push(line); continue; }
    const group: string[] = [];
    while (i < raw.length && raw[i] && !isTitleLine(raw[i]) && !isBulletLine(raw[i]) && !isNumberedLine(raw[i])) group.push(raw[i++]);
    i--;
    lines.push(...(looksLikeList(group, kind) ? group.map((item) => `- ${item}`) : group));
  }
  const out: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  const closeList = () => {
    if (list) out.push(`<${list.tag}>${list.items.map((item) => `<li>${inlineHtml(item) || "<br>"}</li>`).join("")}</${list.tag}>`);
    list = null;
  };
  lines.forEach((line, index) => {
    if (!line) { closeList(); return; }
    const numbered = isNumberedLine(line) && (isNumberedLine(lines[index - 1] || "") || isNumberedLine(lines[index + 1] || ""));
    if (numbered || isBulletLine(line)) {
      const tag = numbered ? "ol" : "ul";
      if (!list || list.tag !== tag) { closeList(); list = { tag, items: [] }; }
      list.items.push(bulletText(line));
      return;
    }
    closeList();
    if (isTitleLine(line)) out.push(`<h3>${inlineHtml(line.replace(/\*\*/g, "").replace(/\s*:\s*$/, ""))}</h3>`);
    else out.push(`<p>${inlineHtml(line)}</p>`);
  });
  closeList();
  return out.join("");
}

const BLOCK_TAGS = new Set(["P", "DIV", "SECTION", "ARTICLE", "BLOCKQUOTE", "HEADER", "FOOTER", "MAIN", "TABLE", "TBODY", "THEAD", "TR", "TD", "TH", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "PRE", "CENTER", "FORM", "FIGURE"]);
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "META", "LINK", "TITLE", "HEAD", "XML", "NOSCRIPT", "IFRAME", "OBJECT", "SVG", "IMG", "BUTTON", "INPUT", "SELECT", "TEXTAREA"]);

function isBold(el: HTMLElement) {
  if (el.tagName === "B" || el.tagName === "STRONG") return true;
  const weight = el.style?.fontWeight || "";
  return weight === "bold" || weight === "bolder" || Number(weight) >= 600;
}
// Puces « fantômes » de Word (span mso-list:Ignore) et symboles de puce en début de ligne.
const isMsoIgnore = (el: HTMLElement) => /mso-list:\s*ignore/i.test(el.getAttribute("style") || "");
const isMsoListItem = (el: HTMLElement) => /MsoListParagraph/i.test(el.className || "") || /mso-list:\s*l\d/i.test(el.getAttribute("style") || "");

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent || "").replace(/[\s ]+/g, " ");
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  if (SKIP_TAGS.has(el.tagName) || isMsoIgnore(el)) return "";
  if (el.tagName === "BR") return "\n";
  const inner = Array.from(el.childNodes).map(inline).join("");
  if (isBold(el) && inner.trim()) {
    const lead = inner.match(/^\s*/)?.[0] || "";
    const trail = inner.match(/\s*$/)?.[0] || "";
    return `${lead}**${inner.trim().replace(/\*\*/g, "")}**${trail}`;
  }
  return inner;
}
const tidy = (value: string) => value.split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").replace(/\*\*\s*\*\*/g, "");

/** HTML (contenu de l'éditeur ou texte collé depuis Word, un PDF, un site) → texte enregistré. */
export function htmlToText(root: HTMLElement): string {
  const blocks: string[] = [];
  let listLines: string[] = [];
  const flushList = () => { if (listLines.length) blocks.push(listLines.join("\n")); listLines = []; };
  const pushPara = (text: string) => { const clean = tidy(text); if (!clean) return; flushList(); blocks.push(clean); };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) { if ((node.textContent || "").trim()) pushPara(node.textContent || ""); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (SKIP_TAGS.has(el.tagName)) return;
    const tag = el.tagName;
    // Titre qui contient des blocs (listes, paragraphes imbriqués par le navigateur) : son texte propre devient
    // le titre, et les blocs sont lus normalement à la suite.
    if (/^H[1-6]$/.test(tag) && Array.from(el.children).some((child) => BLOCK_TAGS.has(child.tagName))) {
      const own = Array.from(el.childNodes).filter((child) => !(child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as HTMLElement).tagName))).map(inline).join("");
      const title = tidy(own).replace(/\*\*/g, "").replace(/\s*:\s*$/, "");
      if (title) { flushList(); blocks.push(`${title} :`); }
      for (const child of Array.from(el.children)) if (BLOCK_TAGS.has(child.tagName)) walk(child);
      return;
    }
    if (/^H[1-6]$/.test(tag)) {
      const title = tidy(inline(el)).replace(/\*\*/g, "").replace(/\s*:\s*$/, "");
      if (title) { flushList(); blocks.push(`${title} :`); }
      return;
    }
    if (tag === "UL" || tag === "OL") {
      let n = 0;
      for (const child of Array.from(el.children)) {
        if (child.tagName === "LI") {
          // Sous-liste : ses éléments rejoignent la liste.
          const nested = Array.from(child.children).filter((c) => c.tagName === "UL" || c.tagName === "OL");
          nested.forEach((c) => c.remove());
          const text = tidy(inline(child)).replace(/\n/g, " ");
          if (text) listLines.push(tag === "OL" ? `${++n}. ${text}` : `- ${text}`);
          nested.forEach(walk);
        } else walk(child);
      }
      return;
    }
    if (tag === "LI") { const text = tidy(inline(el)).replace(/\n/g, " "); if (text) listLines.push(`- ${text}`); return; }
    if (isMsoListItem(el)) {
      const text = tidy(inline(el)).replace(/\n/g, " ").replace(/^[·•o§▪➢✓\-–]\s*/, "");
      if (text) listLines.push(`- ${text}`);
      return;
    }
    const hasBlocks = Array.from(el.children).some((child) => BLOCK_TAGS.has(child.tagName));
    if (hasBlocks || el === root) {
      // Texte libre entre des blocs : regroupé en paragraphes.
      let run = "";
      for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((child as HTMLElement).tagName)) { if (run.trim()) pushPara(run); run = ""; walk(child); }
        else run += inline(child);
      }
      if (run.trim()) pushPara(run);
      return;
    }
    const text = tidy(inline(el));
    if (!text) return;
    // Paragraphe avec retours à la ligne : chaque ligne qui ressemble à une puce rejoint une liste.
    const lines = text.split("\n");
    if (lines.every((line) => isBulletLine(line))) { listLines.push(...lines.map((line) => `- ${bulletText(line)}`)); return; }
    pushPara(text);
  };

  walk(root);
  flushList();
  return blocks.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Contenu collé (HTML de Word / d'un site, ou texte brut d'un PDF) → texte enregistré. */
export function pastedToText(html: string, plain: string): string {
  if (html && /<[a-z]/i.test(html)) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const text = htmlToText(doc.body);
    if (text) return text;
  }
  // Texte brut : on garde les lignes ; les puces « • » deviennent des « - ».
  return (plain || "").replace(/\r/g, "").split("\n").map((line) => line.replace(/^\s*[•·▪➢✓]\s*/, "- ").trimEnd()).join("\n");
}
