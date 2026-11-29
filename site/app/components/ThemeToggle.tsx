"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { THEME_EVENT, THEME_KEY } from "../lib/theme";

function subscribe(callback: () => void) {
  window.addEventListener(THEME_EVENT, callback);
  return () => window.removeEventListener(THEME_EVENT, callback);
}
const readTheme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** Thème clair / sombre en cours et bascule (choix gardé dans ce navigateur, partagé par le site et l'administration). */
export function useTheme(): ["dark" | "light", () => void] {
  const theme = useSyncExternalStore(subscribe, readTheme, () => "light" as const);
  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // stockage indisponible : le choix vaut pour cette page seulement
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }
  return [theme, toggle];
}

/** Bouton de l'en-tête : bascule entre le thème clair et le thème sombre. */
export default function ThemeToggle() {
  const [theme, toggle] = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="pub-theme-toggle"
      onClick={toggle}
      aria-label={next === "dark" ? "Passer au thème sombre" : "Passer au thème clair"}
      title={next === "dark" ? "Thème sombre" : "Thème clair"}
    >
      {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

/** Même bascule, dans le menu de l'administration (« Mode nuit » / « Mode jour »). */
export function AdminThemeButton() {
  const [theme, toggle] = useTheme();
  return (
    <button type="button" onClick={toggle} aria-label={theme === "dark" ? "Passer au mode jour" : "Passer au mode nuit"} title={theme === "dark" ? "Mode jour" : "Mode nuit"}>
      {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />} <span>{theme === "dark" ? "Mode jour" : "Mode nuit"}</span>
    </button>
  );
}
