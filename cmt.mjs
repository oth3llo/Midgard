// Midgard 5 als Foundry-System (Foundry VTT 14).
// Charakterbogen mit Reitern (module/abenteurer-bogen.mjs); Erschaffung und Lernen laufen vorerst
// über das eingebettete Werkzeug der Browser-Fassung (app.js), dessen Ergebnisse in die Bogenwerte
// und eingebetteten Gegenstände übernommen werden. Die Regeldaten liegen in Welt-Kompendien
// (module/kompendien.mjs) und sind über den Kompendium-Browser erreichbar.
import "./daten/kodex.js?v=9f291e4e5d";
import "./daten/lernkosten.js?v=9f291e4bca";
import "./daten/zauber.js?v=08e4b284a2";
import "./app.js?v=d983120292";
import { GEGENSTAND_MODELLE } from "./module/datenmodelle.mjs";
import { einstellungRegistrieren as textFormatRegistrieren, texteUmstellen, kaestenAufwerten } from "./module/textformat.mjs";
import { einstellungenRegistrieren, kompendienAufbauen, kompendienOhnePdf, kodexImportiertPruefen, KOMPENDIUM_STAND } from "./module/kompendien.mjs";
import { KompendiumBrowser, knopfEinbauen } from "./module/browser.mjs";
import { GegenstandBogen, textSperreEinrichten } from "./module/gegenstand-bogen.mjs";
import { AbenteurerDaten } from "./module/akteur.mjs";
import { AbenteurerBogen } from "./module/abenteurer-bogen.mjs";
import { GegnerDaten, GegnerBogen, tokenHookEinrichten, gegnerAuswuerfeln, einstellungenRegistrieren as gegnerEinstellungen } from "./module/gegner.mjs";
import { pdfImportStarten, pdfImportieren, einstellungenRegistrieren as importEinstellungen } from "./module/pdf-import.mjs";
import { einstellungenRegistrieren as wurfEinstellungen } from "./module/wuerfe.mjs";
import { einstellungenRegistrieren as kampfEinstellungen, socketEinrichten, karteEinrichten, angreifen } from "./module/kampf.mjs";
import { tabellenwurfEinrichten } from "./module/tabellenwurf.mjs";
import { knopfEinrichten as weltImportEinrichten, packInWelt, importDialog } from "./module/kompendium-import.mjs";
import { knopfEinrichten as bildKnopfEinrichten, bildmaterialVerschieben } from "./module/bildmaterial.mjs";
import { CharakterImportFenster, charakterImportieren, knopfEinbauen as importKnopfEinbauen } from "./module/charakter-import.mjs";
import { einstellungenRegistrieren as handyEinstellungen, beimStartHandy, aufloesungsWarnungAbfangen, handyBogenOeffnen, lernmodusSchalten, lernWizardOeffnen, journalHandy } from "./module/handy.mjs";
import { makrosAbgleichen } from "./module/makros.mjs";
import { einstellungenRegistrieren as weltkarteEinstellungen, Weltkarte, knopfEinbauen as weltkarteKnopf, akteurGeaendert as weltkarteAkteur } from "./module/weltkarte.mjs";
import { tischEinrichten } from "./module/tisch.mjs";
import { einstellungenRegistrieren as systemEinstellungen, beimStart, journalDarstellen, chatKarteAnpassen, StartDialog, RegelwerkeFenster, EpFenster, epVerteilen } from "./module/einstellungen.mjs";

const SYSTEM_ID = "midgard5-cmt";

Hooks.once("init", () => {
  aufloesungsWarnungAbfangen(); // Handy: keine Meldung „1024 × 768 Pixel nötig“ (module/handy.mjs)
  CONFIG.Actor.dataModels.abenteurer = AbenteurerDaten;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, SYSTEM_ID, AbenteurerBogen, {
    types: ["abenteurer"],
    makeDefault: true,
    label: "MIDGARD.Bogen",
  });
  CONFIG.Actor.dataModels.gegner = GegnerDaten;
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, SYSTEM_ID, GegnerBogen, {
    types: ["gegner"],
    makeDefault: true,
    label: "MIDGARD.GegnerBogen",
  });
  Object.assign(CONFIG.Item.dataModels, GEGENSTAND_MODELLE);
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Item, SYSTEM_ID, GegenstandBogen, {
    types: Object.keys(GEGENSTAND_MODELLE),
    makeDefault: true,
    label: "MIDGARD.GegenstandBogen",
  });
  textSperreEinrichten(); // Texte aus Regelwerk und Kompendium nur für die Spielleitung
  systemEinstellungen(); // zuerst, damit sie oben in den Spieleinstellungen stehen
  einstellungenRegistrieren();
  wurfEinstellungen();
  importEinstellungen();
  kampfEinstellungen();
  gegnerEinstellungen();
  tokenHookEinrichten();
  weltImportEinrichten();
  bildKnopfEinrichten();
  textFormatRegistrieren();
  handyEinstellungen();
  weltkarteEinstellungen();
  game.midgard = { browser: (kat) => KompendiumBrowser.oeffnen(kat), kompendienAufbauen, kompendienOhnePdf, angreifen, gegnerAuswuerfeln, inWelt: (id, o) => packInWelt(game.packs.get(id), o), inWeltDialog: (id) => importDialog(game.packs.get(id)), bildVerschieben: bildmaterialVerschieben, pdfImport: pdfImportStarten, pdfImportieren, texteUmstellen, kaestenAufwerten, stand: KOMPENDIUM_STAND,
    start: () => StartDialog.oeffnen(), regelwerke: () => new RegelwerkeFenster().render({ force: true }),
    epVerteilen: (verteilung, anlass) => (verteilung ? epVerteilen(verteilung, anlass) : new EpFenster().render({ force: true })),
    // Charakter-Code oder exportiertes JSON übernehmen; Handy-Ansicht des eigenen Bogens
    charakterImport: (text, o) => (text ? charakterImportieren(text, o) : CharakterImportFenster.oeffnen()), handyBogen: handyBogenOeffnen,
    // Lernmodus (Makro im Kompendium „Midgard: Makros“): Spieler am Handy direkt im Lern-Wizard
    lernmodus: lernmodusSchalten, lernWizard: lernWizardOeffnen,
    weltkarte: () => Weltkarte.oeffnen() };
  console.log(`${SYSTEM_ID} | Midgard-CMT ${game.system.version} geladen`);
});

Hooks.once("ready", async () => {
  socketEinrichten();
  tabellenwurfEinrichten();
  try {
    await kompendienAufbauen();
    await kodexImportiertPruefen();
    await texteUmstellen();
  } catch (fehler) {
    console.error(`${SYSTEM_ID} | Kompendien konnten nicht eingerichtet werden`, fehler);
    ui.notifications.error("Midgard: Kompendien konnten nicht eingerichtet werden (Details in der Konsole).");
  }
  await makrosAbgleichen().catch((e) => console.warn(`${SYSTEM_ID} | Makro-Kompendium nicht eingerichtet`, e)); // „Midgard: Makros“ (Lernmodus)
  // Tischmodus des Hauptmenüs: offene Bögen beim Umschalten neu zeichnen (schreibgeschützt bzw. wieder bearbeitbar)
  tischEinrichten(() => {
    const offen = foundry.applications?.instances ? [...foundry.applications.instances.values()] : Object.values(ui.windows ?? {});
    for (const app of offen) if ((app instanceof AbenteurerBogen || app instanceof GegenstandBogen) && app.rendered) app.render();
  });
  await beimStartHandy().catch((e) => console.error(`${SYSTEM_ID} | Handy-Ansicht`, e)); // Spieler am Handy: direkt in den eigenen Bogen
  beimStart(); // Farbschema und Startfenster (nach der Kodex-Prüfung, damit der Hinweis stimmt)
});

// Regel-Journale in der Leseansicht (Foundry ruft den Hook je Klasse der Vererbungskette auf)
for (const h of ["renderJournalEntrySheet", "renderJournalEntryPageSheet"]) Hooks.on(h, journalDarstellen);
// Am Handy: jedes Journal bildschirmfüllend mit „Zurück“ und eigener Seitenwahl (module/handy.mjs)
Hooks.on("renderJournalEntrySheet", journalHandy);

Hooks.on("renderCompendiumDirectory", knopfEinbauen);
Hooks.on("renderActorDirectory", importKnopfEinbauen);
// Weltkarte: Knopf im Journal-Reiter; Wissen der Charaktere von der Spielleitung geändert
Hooks.on("renderJournalDirectory", weltkarteKnopf);
Hooks.on("updateActor", weltkarteAkteur);
// Werkzeug-Zustand oder Phase von jemand anderem geändert (Übergabe zwischen Spielleitung und Spieler):
// ausWerkzeug speichert ohne Neuzeichnen, deshalb hier den offenen Bogen nachziehen
Hooks.on("updateActor", (actor, aenderung, _optionen, benutzer) => {
  if (benutzer === game.user.id) return;
  if (aenderung?.system?.zustand === undefined && !aenderung?.flags?.[SYSTEM_ID]) return;
  if (actor.sheet?.rendered) actor.sheet.render();
  Hooks.callAll("midgardWerkzeugGeaendert", actor);
});
Hooks.on("midgardKompendienGeaendert", () => KompendiumBrowser.zuruecksetzen());
// Kodex importiert oder entfernt: offene Abenteurerbögen neu zeichnen, damit die Sperre verschwindet bzw. erscheint
Hooks.on("midgardKodexStatus", () => {
  const offen = foundry.applications?.instances ? [...foundry.applications.instances.values()] : Object.values(ui.windows ?? {});
  for (const app of offen) if ((app instanceof AbenteurerBogen || app instanceof StartDialog || app instanceof RegelwerkeFenster) && app.rendered) app.render();
});
Hooks.on("renderChatMessageHTML", karteEinrichten);
Hooks.on("renderChatMessageHTML", chatKarteAnpassen);
