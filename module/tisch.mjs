// Tischmodus des Hauptmenüs (Modul fantasy-hauptmenue, oth3llo/Landingpage): Am Spieltisch bleiben Spieler im
// Hauptmenü und sehen ihren Charakter nach. Gewürfelt und notiert wird am Tisch, darum sind die Felder des Bogens
// dann schreibgeschützt (keine Eingaben, keine Würfe in den Chat). Lernen, Steigern und Grad bestätigen gehen im
// Werkzeug weiter; eine laufende Erschaffung bleibt ganz offen (Übergabe zwischen Spielleitung und Spieler).
// Ohne das Modul oder bei ausgeschaltetem Modus ändert sich nichts.
import { SYSTEM_ID } from "./kategorien.mjs";

const MENUE = "fantasy-hauptmenue";

/** Ist dieser Nutzer gerade im Tischmodus (Spieler, kein Anzeigekonto)? Die Spielleitung nie. */
export function nurLesen() {
  if (game.user?.isGM) return false;
  const modul = game.modules?.get?.(MENUE);
  if (!modul?.active) return false;
  if (typeof modul.api?.gesperrt === "function") return !!modul.api.gesperrt();
  try { return !!game.settings.get(MENUE, "tischModus"); } catch { return false; }
}

/** Läuft für diesen Abenteurer noch die Erschaffung (Übergabe offen oder noch kein Typ)? */
export function inErschaffung(actor) {
  const phase = actor?.getFlag?.(SYSTEM_ID, "phase");
  return phase === "sl" || phase === "spieler" || !actor?.system?.typ;
}

/** Bogen dieses Abenteurers im Tischmodus schreibgeschützt? */
export const bogenGesperrt = (actor) => nurLesen() && !inErschaffung(actor);

/** Ist das Hauptmenü gerade offen (für den Zurück-Knopf auf dem Handy)? */
export function hauptmenueOffen() {
  try { return !!game.modules?.get?.(MENUE)?.api?.istOffen?.(); } catch { return false; }
}

/** Klasse am Dokument setzen und bei jeder Änderung des Modus die übergebene Funktion aufrufen. */
export function tischEinrichten(geaendert) {
  const setzen = () => document.documentElement.classList.toggle("midgard-tisch", nurLesen());
  setzen();
  Hooks.on("fantasyHauptmenueTischmodus", () => { setzen(); geaendert?.(); });
}
