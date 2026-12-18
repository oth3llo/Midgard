// Handy-Ansicht: Spieler, die sich mit dem Handy anmelden, landen nicht auf der Spielfläche, sondern im
// Charakterbogen ihres zugewiesenen Charakters, bildschirmfüllend und als App gestaltet (handy.css, Klasse
// html.midgard-app): Leiste unten, kompakter Kopf mit LP/AP, Tabellen als Listenzeilen. Während der Erschaffung öffnet sich „Erschaffung & Lernen“; mit der Übergabe steigen sie
// bei den Fertigkeiten ein. Die Spielfläche (WebGL) wird auf Handys abgeschaltet, das spart Ladezeit.
// Im Tischmodus des Hauptmenüs (module/tisch.mjs) ist das Hauptmenü der Einstieg: Der Bogen öffnet sich dann erst
// über „Mein Charakter“ und hat oben links „Menü“ als Weg zurück.
// Lernmodus: Schaltet die Spielleitung ihn ein (Makro „Lernmodus an/aus“ im Kompendium „Midgard: Makros“),
// landen Spieler am Handy sofort im Lern-Wizard ihres Charakters, auch im Tischmodus. Am PC ändert sich nichts.
import { SYSTEM_ID } from "./kategorien.mjs";
import { hauptmenueOffen, inErschaffung, nurLesen } from "./tisch.mjs";

const el = (tag, attrs = {}, ...kinder) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "text") e.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kinder.flat(Infinity)) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
};

export function einstellungenRegistrieren() {
  game.settings.register(SYSTEM_ID, "handyAnsicht", {
    name: "Handy-Ansicht",
    hint: "Auf dem Handy öffnet sich statt der Spielfläche der eigene Charakterbogen, bildschirmfüllend und als App gestaltet; die Spielfläche wird auf diesem Gerät abgeschaltet. „Automatisch“ erkennt Handys an Touch-Bedienung und schmalem Bildschirm. Gilt nur für dieses Gerät; die Spielleitung bekommt die Ansicht nie automatisch.",
    scope: "client", config: true, type: String, default: "auto",
    choices: { auto: "Automatisch", immer: "Immer", nie: "Nie" },
    requiresReload: true,
  });
  // Lernmodus: von der Spielleitung per Makro geschaltet, wirkt auf alle verbundenen Handys sofort
  game.settings.register(SYSTEM_ID, "lernmodus", {
    scope: "world", config: false, type: Boolean, default: false,
    onChange: (an) => { lernmodusGeaendert(!!an).catch((e) => console.error(`${SYSTEM_ID} | Lernmodus`, e)); },
  });
}

// Startschutz des Hauptmenüs (fantasy-hauptmenue, startAnsichtSichern): Beim Betreten der Welt schließt es jeden
// Bogen, der sich von selbst öffnet, bis der Spieler zum ersten Mal tippt oder eine Taste drückt (höchstens 15 s
// nach dem Öffnen des Menüs). Der Lern-Wizard soll das überstehen. Solange niemand getippt hat, kann auch niemand
// den Bogen selbst geschlossen haben; ein Schließen in dieser Zeit kommt also vom Startschutz und wird im
// Lernmodus übergangen (AbenteurerBogen.close). Eigene Aufrufe übergeben { midgard: true }.
const START = Date.now();
let startEingabe = false;
for (const art of ["pointerdown", "keydown"]) document.addEventListener(art, (ev) => { if (ev.isTrusted) startEingabe = true; }, { capture: true, once: false });
/** Läuft noch die Startphase, in der das Hauptmenü selbst geöffnete Bögen schließt? */
export function startschutzAktiv() { return !startEingabe && Date.now() - START < 60000; }

/** Ist der Lernmodus eingeschaltet? */
export function lernmodusAktiv() {
  try { return !!game.settings.get(SYSTEM_ID, "lernmodus"); } catch { return false; }
}

/** Spielleitung: Lernmodus schalten (an: true/false; ohne Angabe umschalten). Für das Makro. */
export async function lernmodusSchalten(an) {
  if (!game.user?.isGM) {
    ui.notifications?.warn("Midgard: Den Lernmodus schaltet die Spielleitung.");
    return null;
  }
  const neu = typeof an === "boolean" ? an : !lernmodusAktiv();
  await game.settings.set(SYSTEM_ID, "lernmodus", neu);
  ui.notifications?.info(neu
    ? "Midgard: Lernmodus an. Spieler am Handy landen im Lern-Wizard ihres Charakters."
    : "Midgard: Lernmodus aus. Spieler am Handy sehen wieder ihren Bogen.");
  return neu;
}

/** Nur Geräte in der Handy-Ansicht folgen dem Lernmodus (beimStartHandy hat sie gekennzeichnet). */
const handyAktiv = () => document.documentElement.classList.contains("midgard-handy-aktiv");

async function lernmodusGeaendert(an) {
  if (!handyAktiv() || game.user?.isGM) return;
  if (an) { await lernWizardOeffnen(); return; }
  const bogen = eigenerCharakter()?.sheet;
  if (bogen?.imLernmodus) await lernmodusVerlassen(bogen);
}

/** „Lernen beenden“ oder Lernmodus aus: zurück zum Bogen bzw. im Tischmodus zum Hauptmenü. */
async function lernmodusVerlassen(bogen) {
  bogen.lernmodusSetzen?.(false, { zeichnen: false });
  bogen.element?.classList.remove("ma-lernmodus-aktiv");
  if (nurLesen()) { await bogen.close({ midgard: true }); return; }
  await handyBogenOeffnen(bogen.actor);
}

/** Über dem Hauptmenü geöffnet: deutlicher Weg zurück statt nur des Schließen-X. */
function menueKnopf(bogen) {
  const kopf = bogen.element?.querySelector(".window-header");
  if (kopf && hauptmenueOffen() && !kopf.querySelector(".midgard-zum-menue")) {
    kopf.prepend(el("button", { type: "button", class: "midgard-zum-menue", "aria-label": "Zurück zum Menü", onclick: () => bogen.close() }, el("i", { class: "fa-solid fa-chevron-left" }), " Menü"));
  }
}

/** Lern-Wizard des Charakters bildschirmfüllend öffnen (Lernmodus); während der Erschaffung den Bogen. */
export async function lernWizardOeffnen(actor = eigenerCharakter()) {
  if (!actor) return handyBogenOeffnen(actor);
  if (inErschaffung(actor)) return handyBogenOeffnen(actor);
  const bogen = actor.sheet;
  bogen.lernmodusSetzen?.(true, { zeichnen: false, beenden: () => lernmodusVerlassen(bogen) });
  await bogen.render({ force: true });
  bogen.element?.classList.add("midgard-handy", "ma-lernmodus-aktiv");
  menueKnopf(bogen);
  return bogen;
}

/** Läuft dieses Gerät in der Handy-Ansicht? (Spielleitung nur, wenn ausdrücklich „Immer“) */
export function istHandy() {
  let wahl = "auto";
  try { wahl = game.settings.get(SYSTEM_ID, "handyAnsicht") ?? "auto"; } catch { /* vor der Registrierung */ }
  if (wahl === "immer") return true;
  if (wahl === "nie" || game.user?.isGM) return false;
  const touch = window.matchMedia?.("(pointer: coarse)")?.matches ?? false;
  const schmal = Math.min(window.innerWidth, window.screen?.width || window.innerWidth) < 820;
  return touch && schmal;
}

/** Charakter des Spielers: zugewiesener Charakter, sonst der einzige eigene Abenteurer. */
export function eigenerCharakter() {
  if (game.user?.character) return game.user.character;
  const eigene = (game.actors?.filter?.((a) => a.type === "abenteurer" && a.isOwner) ?? []);
  return eigene.length === 1 ? eigene[0] : null;
}

/** Bogen des Charakters bildschirmfüllend öffnen; während der Erschaffung im Werkzeug. */
export async function handyBogenOeffnen(actor = eigenerCharakter()) {
  if (!actor) {
    ui.notifications?.warn("Midgard: Dir ist noch kein Charakter zugewiesen. Die Spielleitung trägt ihn unter Benutzerkonfiguration › Charakter ein.", { permanent: true });
    return null;
  }
  const bogen = actor.sheet;
  if (bogen.imLernmodus) bogen.lernmodusSetzen(false, { zeichnen: false });
  bogen.reiterWaehlen?.(inErschaffung(actor) ? "werkzeug" : "uebersicht", { zeichnen: false });
  await bogen.render({ force: true });
  bogen.element?.classList.add("midgard-handy");
  menueKnopf(bogen);
  return bogen;
}

/**
 * Sicherheitsnetz gegen ein altes Stylesheet aus dem Zwischenspeicher des Handys: Fehlt der App-Stil
 * (handy.css setzt --nav-h an html.midgard-app), wird cmt.css mit der Systemversion als Kennung nachgeladen.
 */
function stilSicherstellen() {
  const da = () => getComputedStyle(document.documentElement).getPropertyValue("--nav-h").trim() !== "";
  if (da() || document.getElementById("midgard-stil-nachgeladen")) return;
  const v = encodeURIComponent(game.system?.version ?? String(Date.now()));
  document.head.append(el("link", { id: "midgard-stil-nachgeladen", rel: "stylesheet", href: new URL(`systems/${SYSTEM_ID}/styles/cmt.css?v=${v}`, document.baseURI).href }));
  console.warn(`${SYSTEM_ID} | Handy-Ansicht: Stylesheet war veraltet, neu geladen (Version ${v})`);
}

/**
 * Foundry meldet beim Start dauerhaft „requires a usable window dimensions of 1024px by 768px“
 * (ERROR.LowResolution bzw. ERROR.LowResolutionScaled). In der Handy-Ansicht ist das schmale Fenster
 * gewollt; die Meldung verdeckt nur den Bogen. Darum fängt das System sie dort ab (Aufruf im init-Hook,
 * bevor Foundry die Größe prüft). Andere Meldungen bleiben unberührt.
 */
function istAufloesungsWarnung(text) {
  const t = String(text ?? "");
  if (/usable window dimensions|1024\s*px\s*(by|x|×)\s*768\s*px/i.test(t)) return true;
  for (const key of ["ERROR.LowResolution", "ERROR.LowResolutionScaled"]) {
    const vorlage = game.i18n?.has?.(key) ? game.i18n.localize(key) : "";
    if (!vorlage) continue;
    // Platzhalter wie {width} durch beliebigen Text ersetzen
    const muster = vorlage.split(/\{\w+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*?");
    if (new RegExp(muster, "s").test(t)) return true;
  }
  return false;
}

export function aufloesungsWarnungAbfangen() {
  const Klasse = foundry.applications?.ui?.Notifications ?? globalThis.Notifications;
  const proto = Klasse?.prototype;
  if (!proto?.notify || proto.notify.midgardAbgefangen) return;
  const original = proto.notify;
  const notify = function (message, ...rest) {
    if (istHandy() && istAufloesungsWarnung(message)) return null;
    return original.call(this, message, ...rest);
  };
  notify.midgardAbgefangen = true;
  proto.notify = notify;
}

/** Falls die Meldung doch schon steht (anderer Weg in künftigen Foundry-Fassungen): wieder entfernen. */
function aufloesungsWarnungEntfernen() {
  for (const n of document.querySelectorAll("#notifications .notification")) {
    if (istAufloesungsWarnung(n.textContent)) n.remove();
  }
}

/** Beim Start: Handy erkennen, Spielfläche abschalten, App-Stil setzen, Bogen öffnen. */
export async function beimStartHandy() {
  if (!istHandy()) return false;
  // Spielfläche abschalten (gilt ab dem nächsten Laden; einmal neu laden, damit das Handy gleich entlastet ist)
  try {
    if (!game.settings.get("core", "noCanvas")) {
      await game.settings.set("core", "noCanvas", true);
      if (game.canvas?.ready || globalThis.canvas?.ready) { window.location.reload(); return true; }
    }
  } catch { /* Einstellung fehlt (ältere/neuere Foundry): ohne weiter */ }
  document.documentElement.classList.add("midgard-app", "midgard-handy-aktiv");
  stilSicherstellen();
  aufloesungsWarnungEntfernen();
  const tisch = nurLesen(); // Tischmodus: Einstieg ist das Hauptmenü („Mein Charakter“)
  // Knopf zum Wiederöffnen, falls der Bogen geschlossen wird
  if (!tisch && !document.querySelector(".midgard-handy-knopf")) {
    document.body.append(el("button", { type: "button", class: "midgard-handy-knopf", onclick: () => handyBogenOeffnen() }, el("i", { class: "fa-solid fa-user" }), " Mein Charakter"));
  }
  if (lernmodusAktiv()) await lernWizardOeffnen(); // Lernmodus der Spielleitung: gleich in den Wizard, auch am Tisch
  else if (!tisch) await handyBogenOeffnen();
  return true;
}

/**
 * Journale am Handy (Regelwerke, Tabellensammlung, alles, was ein Verweis im Text öffnet): bildschirmfüllend wie
 * der Bogen, im Kopf nur „Zurück“. Foundrys Seitenleiste (am Handy nur Seitennummern) und der Titelkopf über der
 * Seite sind ausgeblendet (handy.css); stattdessen steht oben eine eigene Seitenwahl mit vor/zurück.
 * Läuft bei jedem Zeichnen, also auch nach jedem Seitenwechsel.
 */
export function journalHandy(app, element) {
  if (!handyAktiv()) return;
  const fenster = app?.element ?? element;
  if (!fenster?.classList) return;
  fenster.classList.add("midgard-handy", "midgard-journal-handy");

  const kopf = fenster.querySelector(".window-header");
  if (kopf && !kopf.querySelector(".midgard-zum-menue")) {
    kopf.prepend(el("button", { type: "button", class: "midgard-zum-menue", "aria-label": "Zurück", onclick: () => app.close() }, el("i", { class: "fa-solid fa-chevron-left" }), " Zurück"));
  }

  const inhalt = fenster.querySelector(".window-content");
  if (!inhalt) return;
  inhalt.setAttribute("lang", "de"); // Silbentrennung im Fließtext (handy.css), die Texte sind deutsch
  inhalt.querySelector(":scope > .midgard-journal-wahl")?.remove();
  const seiten = [...(app.document?.pages?.contents ?? [])]
    .filter((p) => p.testUserPermission?.(game.user, "OBSERVER") ?? true)
    .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  if (seiten.length < 2) return;

  const aktuell = (() => {
    const id = app.pageId
      ?? fenster.querySelector("[data-page-id].active")?.dataset.pageId
      ?? fenster.querySelector(".journal-entry-page[data-page-id]")?.dataset.pageId;
    const i = seiten.findIndex((p) => p.id === id);
    return i < 0 ? 0 : i;
  })();
  const gehe = (i) => {
    const seite = seiten[i];
    if (!seite) return;
    if (typeof app.goToPage === "function") app.goToPage(seite.id);
    else app.render({ pageId: seite.id });
  };
  const wahl = el("select", { class: "midgard-journal-seite", "aria-label": "Seite wählen", onchange: (ev) => gehe(Number(ev.target.value)) },
    seiten.map((p, i) => el("option", { value: String(i), selected: i === aktuell, text: p.name })));
  inhalt.prepend(el("nav", { class: "midgard-journal-wahl" },
    el("button", { type: "button", class: "midgard-journal-pfeil", "aria-label": "Vorige Seite", disabled: aktuell === 0, onclick: () => gehe(aktuell - 1) }, el("i", { class: "fa-solid fa-chevron-left" })),
    wahl,
    el("button", { type: "button", class: "midgard-journal-pfeil", "aria-label": "Nächste Seite", disabled: aktuell === seiten.length - 1, onclick: () => gehe(aktuell + 1) }, el("i", { class: "fa-solid fa-chevron-right" }))));
}
