// Makro-Kompendium „Midgard: Makros“ im Ordner „Midgard 5“. Die Spielleitung legt es beim Start an und
// gleicht es ab: feste IDs, geänderte Namen oder Befehle werden nachgezogen, eigene Makros bleiben.
// Benutzt wird ein Makro, indem man es aus dem Kompendium in die Makroleiste zieht.
import { weltPackHolen } from "./kompendien.mjs";
import { SYSTEM_ID } from "./kategorien.mjs";

export const MAKRO_PACK = "midgard-makros";

// _id: 16 Zeichen, Buchstaben und Ziffern (Vorgabe von Foundry)
export const MAKROS = [
  {
    _id: "midgardLernmodus", name: "Lernmodus an/aus", type: "script", img: "icons/svg/book.svg",
    command: "// Midgard: Lernmodus ein- oder ausschalten. Spieler am Handy landen dann direkt im Lern-Wizard ihres Charakters.\n"
      + "// Nur für die Spielleitung. Fest schalten: game.midgard.lernmodus(true) bzw. game.midgard.lernmodus(false)\n"
      + "game.midgard.lernmodus();",
  },
];

export async function makrosAbgleichen() {
  if (!game.user?.isGM) return 0;
  const Makro = globalThis.Macro ?? globalThis.CONFIG?.Macro?.documentClass;
  if (!Makro?.createDocuments) return 0;
  const pack = await weltPackHolen(MAKRO_PACK, "Midgard: Makros", "Macro");
  const vorhanden = new Map((await pack.getDocuments()).map((d) => [d.id, d]));
  const neu = MAKROS.filter((m) => !vorhanden.has(m._id));
  const aendern = MAKROS.filter((m) => { const d = vorhanden.get(m._id); return d && (d.name !== m.name || d.command !== m.command || d.img !== m.img); })
    .map(({ _id, name, command, img }) => ({ _id, name, command, img }));
  if (neu.length || aendern.length) {
    if (pack.locked) await pack.configure({ locked: false });
    try {
      if (neu.length) await Makro.createDocuments(neu.map((m) => ({ ...m, flags: { [SYSTEM_ID]: { makro: true } } })), { pack: pack.collection, keepId: true });
      if (aendern.length) await Makro.updateDocuments(aendern, { pack: pack.collection });
    } finally {
      await pack.configure({ locked: true });
    }
  } else if (!pack.locked) await pack.configure({ locked: true });
  return neu.length + aendern.length;
}
