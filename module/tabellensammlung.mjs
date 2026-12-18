// Tabellensammlung („Tabellen, Lern- und Trainingslisten, Lerntabellen“ aus Kodex und Arkanum) als Kompendien für den
// GM-Screen (Modul „GM Screen“ von samulopez): Würfeltabellen als Rolltabellen, Nachschlagetabellen als Journaleinträge
// mit kleinen Seiten (eine Tabelle je Seite, damit sie in eine Zelle des Screens passen).
//
// Der Wortlaut liegt nur verschlüsselt im System (tabellensammlung-daten.mjs). Den Schlüssel liefert das eigene PDF der
// Tabellensammlung (Verfahren wie bei der Weltkarte, siehe weltkarte-schluessel.mjs). Erst der PDF-Import schreibt die
// Kompendien „Midgard: Würfeltabellen“ und „Midgard: Tabellensammlung“ in die Welt; ein erneuter Import ersetzt sie.
import DATEN_VERSCHLUESSELT from "./tabellensammlung-daten.mjs";
import { schluesselAusSeiten, entschluesseln, sha256 } from "./weltkarte-schluessel.mjs";
import { weltPackHolen } from "./kompendien.mjs";
import { SYSTEM_ID } from "./kategorien.mjs";

export const TABELLEN_PACK = "midgard-tabellen";
export const SAMMLUNG_PACK = "midgard-tabellensammlung";
/** Die Tabellensammlung hat 15 Seiten; der Schlüssel bildet sich aus dem Text aller Seiten. */
export const TS_SEITEN = 15;
export const TS_KENNUNG = "midgard5-cmt|tabellensammlung|1|";
const SEITEN = Array.from({ length: TS_SEITEN }, (_, i) => i + 1);

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Feste, 16 Zeichen lange Dokument-ID aus einer Kennung (damit ein erneuter Import dieselben IDs erzeugt). */
export function festeId(kennung) {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const h = sha256(new TextEncoder().encode(`midgard5-cmt|tabellensammlung|${kennung}`));
  return Array.from({ length: 16 }, (_, i) => alphabet[h[i] % alphabet.length]).join("");
}

function blockHtml(b) {
  if (b.h) return `<h3>${esc(b.h)}</h3>`;
  if (b.p) return `<p>${esc(b.p)}</p>`;
  if (b.liste) return `<ul>${b.liste.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
  if (b.q) return `<p class="midgard-quelle"><em>Quelle: ${esc(b.q)}</em></p>`;
  if (b.tabelle) {
    const { kopf, zeilen } = b.tabelle;
    const kopfZeile = kopf.some((t) => t) ? `<thead><tr>${kopf.map((t) => `<th>${esc(t)}</th>`).join("")}</tr></thead>` : "";
    return `<table class="midgard-tabelle">${kopfZeile}<tbody>${zeilen.map((z) => `<tr>${z.map((c, i) => (i === 0 ? `<th scope="row">${esc(c)}</th>` : `<td>${esc(c)}</td>`)).join("")}</tr>`).join("")}</tbody></table>`;
  }
  return "";
}

/** Rolltabelle (1W100) aus einer Würfeltabelle der Daten. */
export function rolltabelleDaten(t, sort) {
  const beschr = [t.beschreibung && `<p>${esc(t.beschreibung)}</p>`, t.fuss && `<p>${t.fuss}</p>`].filter(Boolean).join("");
  return {
    _id: festeId(`tabelle|${t.id}`), name: t.name, description: beschr, formula: "1d100", replacement: true, displayRoll: true, sort,
    results: t.zeilen.map(([von, bis, titel, text], i) => ({
      _id: festeId(`ergebnis|${t.id}|${i}`), type: "text", name: titel, description: text ? `<p>${text}</p>` : "", range: [von, bis], weight: bis - von + 1, drawn: false, flags: {},
    })),
    flags: { [SYSTEM_ID]: { tabellensammlung: t.id } },
  };
}

/** Journaleintrag mit einer Seite je Tabelle. */
export function journalDaten(j, sort) {
  return {
    _id: festeId(`journal|${j.id}`), name: j.name, sort,
    pages: j.seiten.map((s, i) => ({
      _id: festeId(`seite|${j.id}|${i}`), name: s.name, type: "text", sort: (i + 1) * 100,
      title: { show: true, level: 2 }, text: { format: 1, content: s.bloecke.map(blockHtml).join("") },
    })),
    flags: { [SYSTEM_ID]: { tabellensammlung: j.id } },
  };
}

async function packErsetzen(name, label, type, Dokument, daten) {
  const pack = await weltPackHolen(name, label, type);
  const gesperrt = pack.locked;
  if (gesperrt) await pack.configure({ locked: false });
  try {
    const alt = (await pack.getDocuments()).map((d) => d.id);
    if (alt.length) await Dokument.deleteDocuments(alt, { pack: pack.collection });
    await Dokument.createDocuments(daten, { pack: pack.collection, keepId: true });
  } finally {
    await pack.configure({ locked: true });
  }
  return pack;
}

/**
 * Prüft, ob das PDF die Tabellensammlung ist (Schlüssel passt), und schreibt dann beide Kompendien.
 * @returns {{ok: true, tabellen: number, eintraege: number, seiten: number} | {ok: false, fremd: true}} fremd: andere PDF, nichts geschrieben
 */
export async function tabellensammlungImportieren(doc) {
  if (!DATEN_VERSCHLUESSELT || doc.numPages !== TS_SEITEN) return { ok: false, fremd: true };
  let daten;
  try {
    daten = entschluesseln(await schluesselAusSeiten(doc, SEITEN, TS_KENNUNG), DATEN_VERSCHLUESSELT);
  } catch {
    return { ok: false, fremd: true };
  }
  await packErsetzen(TABELLEN_PACK, "Midgard: Würfeltabellen", "RollTable", RollTable, daten.wuerfeltabellen.map((t, i) => rolltabelleDaten(t, (i + 1) * 100)));
  await packErsetzen(SAMMLUNG_PACK, "Midgard: Tabellensammlung", "JournalEntry", JournalEntry, daten.journale.map((j, i) => journalDaten(j, (i + 1) * 100)));
  return {
    ok: true, tabellen: daten.wuerfeltabellen.length, eintraege: daten.journale.length,
    seiten: daten.journale.reduce((s, j) => s + j.seiten.length, 0),
  };
}
