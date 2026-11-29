// Génère app/admin-dark.css : la version « mode nuit » des couleurs écrites en dur dans les styles de l'administration
// (admin.css et la partie admin de theme.css). À relancer après une modification de ces couleurs :
//   node scripts/generate-admin-dark.cjs
// Les fonds clairs deviennent des teintes sombres de même couleur, les textes foncés deviennent clairs.
// Les documents à imprimer (.adm-report, .adm-doc) restent en clair ; le menu latéral est déjà sombre.
const fs = require("fs");
const path = require("path");
const postcss = require("postcss");

const root = path.join(__dirname, "..", "app");
const SOURCES = ["admin.css", "theme.css"];
const SKIP = /adm-report|adm-doc|adm-sidebar|adm-nav\b|adm-brand|adm-badge|adm-login-brand|viz-/;
const PREFIX = 'html[data-theme="dark"] ';

const hexToRgb = (hex) => {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
};
const lum = ({ r, g, b }) => {
  const f = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
function toHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return { h, s, l };
}
function fromHsl({ h, s, l }) {
  const hue = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r, g, b;
  if (s === 0) r = g = b = l;
  else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue(p, q, h + 1 / 3); g = hue(p, q, h); b = hue(p, q, h - 1 / 3);
  }
  return "#" + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
}

// Fond clair → surface sombre : blanc = carte (#121f38), presque blanc = surface en retrait, teinte = même teinte assombrie.
function darkSurface(hex) {
  const rgb = hexToRgb(hex);
  const hsl = toHsl(rgb);
  if (lum(rgb) < 0.4) return null; // déjà foncé (boutons bleus, dorés…) : inchangé
  if (hsl.s < 0.12 || /^#f{3}(f{3})?$/i.test(hex)) return lum(rgb) > 0.97 ? "#121f38" : "#0f1b33";
  // Teinte claire bleutée (gris-bleu) : surface en retrait ; teinte colorée : même couleur, très sombre.
  if (hsl.s < 0.45 && hsl.h > 0.55 && hsl.h < 0.7) return "#0f1b33";
  return fromHsl({ h: hsl.h, s: Math.min(0.55, hsl.s), l: 0.16 });
}
// Texte foncé → texte clair ; texte coloré foncé → même couleur, éclaircie.
function lightText(hex) {
  const rgb = hexToRgb(hex);
  if (lum(rgb) > 0.25) return null;
  const hsl = toHsl(rgb);
  if (hsl.s < 0.25 || (hsl.h > 0.55 && hsl.h < 0.7 && hsl.s < 0.8 && hsl.l < 0.3)) return hsl.l < 0.2 ? "#eef3fb" : "#c9d4e6";
  return fromHsl({ h: hsl.h, s: Math.min(0.9, hsl.s), l: 0.72 });
}
// Bordure claire → bordure sombre.
function darkBorder(hex) {
  const rgb = hexToRgb(hex);
  if (lum(rgb) < 0.4) return null;
  const hsl = toHsl(rgb);
  return hsl.s < 0.3 ? "#2c4170" : fromHsl({ h: hsl.h, s: Math.min(0.5, hsl.s), l: 0.3 });
}

const HEX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g;
const map = (value, fn) => {
  let changed = false;
  const out = value.replace(HEX, (hex) => {
    const next = fn(hex);
    if (next) changed = true;
    return next || hex;
  });
  return changed ? out : null;
};

const outRoot = postcss.root();
let count = 0;
for (const file of SOURCES) {
  const css = postcss.parse(fs.readFileSync(path.join(root, file), "utf8"));
  css.walkRules((rule) => {
    if (!/adm-/.test(rule.selector)) return;
    const media = rule.parent && rule.parent.type === "atrule" ? rule.parent : null;
    if (media && /print/.test(media.params)) return;
    if (media && media.name === "keyframes") return;
    const selectors = rule.selectors.filter((sel) => /adm-/.test(sel) && !SKIP.test(sel));
    if (!selectors.length) return;
    const decls = [];
    rule.walkDecls((decl) => {
      const prop = decl.prop;
      const value = decl.value;
      if (/var\(/.test(value) && !HEX.test(value)) return;
      HEX.lastIndex = 0;
      let next = null;
      if (prop === "background" || prop === "background-color" || prop === "background-image") next = map(value, darkSurface);
      else if (prop === "color" || prop === "fill") next = map(value, lightText);
      else if (/^border(-top|-bottom|-left|-right)?(-color)?$/.test(prop) || prop === "outline-color") next = map(value, darkBorder);
      if (next) decls.push(postcss.decl({ prop, value: next, important: decl.important }));
    });
    if (!decls.length) return;
    const out = postcss.rule({ selectors: selectors.map((sel) => PREFIX + sel.replace(/^html(\[[^\]]+\])?\s+/, "")) });
    decls.forEach((decl) => out.append(decl));
    count += decls.length;
    if (media) {
      const wrap = postcss.atRule({ name: media.name, params: media.params });
      wrap.append(out);
      outRoot.append(wrap);
    } else outRoot.append(out);
  });
}

const header = `/* =====================================================================
   FICHIER GÉNÉRÉ par scripts/generate-admin-dark.cjs — ne pas modifier à la main.
   Administration en mode nuit : équivalents sombres des couleurs écrites en dur dans admin.css et theme.css.
   Les réglages faits à la main sont dans dark.css (bloc « Administration en mode nuit »), chargé après.
   ===================================================================== */
`;
fs.writeFileSync(path.join(root, "admin-dark.css"), header + outRoot.toString().replace(/\n{3,}/g, "\n\n") + "\n");
console.log(`admin-dark.css : ${count} déclarations`);
