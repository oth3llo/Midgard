/* Midgard 5 Charaktererschaffung und Lernen nach dem Kodex.
   Einbettbar: MidgardCMT.starte({ wurzel, modus, zustand, speichere, cssUrl })
   - modus "browser": eigenständige Seite, mehrere Charaktere im Browser-Speicher
   - modus "foundry": ein Charakter je Aufruf, gespeichert über speichere(zustand)
   Vorgaben der Spielleitung (Foundry-Einstellungen): wuerfelModus "frei" | "digital" | "tisch",
   methode "I" | "II" (sonst freie Wahl), wurfMelden({ aktion, schritt, wuerfe: [[Seiten, Ergebnis], …] }),
   mindestsumme (Hausregel, 0 = aus), neuanfaenge (erlaubte Neuanfänge der Eigenschaften, 0 = unbegrenzt),
   sperren() → { erschaffung: Text|null, lernen: Text|null, (Freigabe durch die Spielleitung)
     schritte: { ids: [Schritt-IDs], text, springen } (einzelne Schritte gesperrt, z. B. Würfelschritte nur
     durch die Spielleitung; springen: beim Öffnen zum ersten freien Schritt), abschliessen: Knopftext|null }
   abschliessen(): Spieler gibt die Erschaffung an die Spielleitung zurück (Knopf im letzten Schritt)
   Handy-Fassung (erschaffung.html): tisch: true blendet das Lernen aus, protokolliert digitale Würfe und
   bietet am Ende „An die Spielleitung schicken“ (Text für WhatsApp mit Charakter-Code für den Foundry-Import). */
(function () {
  "use strict";

  // Ein Wertfeld löst beim Verlassen ein Neuzeichnen aus. Passiert das mitten in einem Klick
  // (Maustaste schon gedrückt), würde der Klick ins Leere gehen. Dann wird erst danach gezeichnet.
  let zeigerUnten = false;
  const wartend = new Set();
  document.addEventListener("pointerdown", () => { zeigerUnten = true; }, true);
  document.addEventListener("pointerup", () => {
    setTimeout(() => { zeigerUnten = false; for (const f of [...wartend]) { wartend.delete(f); f(); } }, 0);
  }, true);

  function starte(opts) {
  const FOUNDRY = opts.modus === "foundry";
  const TISCH = !FOUNDRY && !!opts.tisch;   // Handy-Fassung am Spieltisch: nur Erschaffung, Versand an die Spielleitung
  const wurzel = opts.wurzel;
  const K = window.KODEX;
  const L = window.LERNKOSTEN;
  const ZAUBER = window.ZAUBER || []; // Zauber des Arkanums mit Gruppe und Spruchstufe
  const SPEICHER = "midgard5-charakter";        // alte Einzelablage (wird übernommen)
  const BIBLIOTHEK = "midgard5-bibliothek";     // alle Charaktere dieses Browsers
  // Hausregel: Summe der 6 Basiseigenschaften, darunter darf neu gewürfelt werden (0 = Hausregel aus)
  const MINDESTSUMME = Number.isFinite(opts.mindestsumme) ? opts.mindestsumme : 420;
  const NEUANFAENGE = Number.isFinite(opts.neuanfaenge) && opts.neuanfaenge > 0 ? opts.neuanfaenge : null;
  const sperren = () => { try { return (opts.sperren && opts.sperren()) || {}; } catch (e) { return {}; } };
  // EP gutschreiben und Praxispunkte vergeben darf in Foundry nur die Spielleitung (ohne Angabe: alle, z. B. Browser-Fassung)
  const darfVergeben = () => { try { return typeof opts.spielleitung === "function" ? !!opts.spielleitung() : true; } catch (e) { return false; } };

  // ---------------------------------------------------------------- Hilfen
  const $ = (sel) => wurzel.querySelector(sel);
  function h(tag, attrs, ...kinder) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "html") el.innerHTML = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kind of kinder.flat(Infinity)) {
      if (kind === null || kind === undefined || kind === false) continue;
      el.append(kind instanceof Node ? kind : document.createTextNode(String(kind)));
    }
    return el;
  }
  // Würfe eines Würfeln-Knopfs werden gesammelt und danach gemeldet (z. B. in den Foundry-Chat)
  let wurfPuffer = null;
  const W = (n) => { const w = 1 + Math.floor(Math.random() * n); if (wurfPuffer) wurfPuffer.push([n, w]); return w; };
  const WUERFEL_MODUS = ["digital", "tisch"].includes(opts.wuerfelModus) ? opts.wuerfelModus : "frei";
  const METHODE_FEST = ["I", "II"].includes(opts.methode) ? opts.methode : null;
  const Wn = (anzahl, seiten) => Array.from({ length: anzahl }, () => W(seiten));
  const summe = (a) => a.reduce((x, y) => x + y, 0);
  const fl = Math.floor;
  const zahl = (v) => (v === "" || v === null || v === undefined || isNaN(+v) ? null : +v);
  const vz = (n) => (n === null || n === undefined ? "–" : n > 0 ? "+" + n : n < 0 ? "–" + Math.abs(n) : "0");
  const fmt = (n) => (n === null || n === undefined ? "–" : n.toLocaleString("de-DE"));
  const lernName = (name) => K.lernName[name] || name;
  const fertigkeitDaten = (name) => L.fertigkeiten.find((f) => f.name.toLowerCase() === lernName(name).toLowerCase());
  const waffenDaten = (name) => L.waffen.find((w) => w.name === name);

  // ---------------------------------------------------------------- Zustand
  function leererZustand() {
    return {
      version: 1, id: neueId(), schritt: 0, ansicht: null,
      name: "", spieler: "", geschlecht: "m", rasse: "Mensch",
      methode: "II", eig: { St: null, Gs: null, Gw: null, Ko: null, In: null, Zt: null },
      toolWuerfel: false, m1: {}, groesseWurf: null, gewichtWurf: null,
      wuerfe: {}, m2: { wuerfe: Array(9).fill(null), zuordnung: {} },
      pAwurf: null, Wkwurf: null, Au: null, festPA: null, festWk: null,
      klasse: null,
      lpWurf: null, apWurf: null, bWurf: null,
      haendigkeitWurf: null, gestaltGroesse: "mittelgroß", gestaltFigur: "normal",
      groesse: null, gewicht: null, alter: "",
      standWurf: null, heimat: "", muttersprache: "", gemeinsprache: "Comentang", glaube: "",
      besondereWurf: null, besondereFrei: "", besondereZweit: null,
      typischWahl: {}, typischSpez: {},
      kaeufe: [],   // {name, spez, wert, le, topf, kosten, extra}
      waffen: [],   // {name, wert, kosten, topf}
      zauber: [],   // {name, gruppe, le}
      typischerZauber: null, magierSpezial: null,
      spezialwaffen: [], ausruestung: "",
      spiel: leeresSpiel(),
    };
  }
  // Spielverlauf: EP-Konto, Gold, Praxispunkte, Steigerungen, später gelernte Fertigkeiten/Zauber, Protokoll
  function leeresSpiel() {
    // zahlungen: je Fertigkeit und Stufe, was tatsächlich bezahlt wurde ({ ep, gold, pp }), für Erstattungen bei Korrekturen
    return { es: 0, ep: 0, gold: 0, pp: {}, werte: {}, neu: [], protokoll: [], apPlus: 0, gradBestaetigt: 1, zahlungen: {} };
  }
  function neueId() { return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function normalisieren(obj) {
    const c = Object.assign(leererZustand(), obj);
    c.spiel = Object.assign(leeresSpiel(), obj.spiel || {});
    if (!obj.id) c.id = neueId();
    return c;
  }
  function bibliothekLaden() {
    try {
      const t = localStorage.getItem(BIBLIOTHEK);
      if (t) {
        const b = JSON.parse(t);
        for (const id of Object.keys(b.charaktere)) b.charaktere[id] = normalisieren(b.charaktere[id]);
        if (Object.keys(b.charaktere).length) return b;
      }
      const alt = localStorage.getItem(SPEICHER);
      if (alt) { const c = normalisieren(JSON.parse(alt)); return { aktiv: c.id, charaktere: { [c.id]: c } }; }
    } catch (e) { /* gesperrter oder kaputter Speicher: neu beginnen */ }
    const c = leererZustand();
    return { aktiv: c.id, charaktere: { [c.id]: c } };
  }
  let BIBL, S;
  // Vorgaben der Spielleitung (Foundry-Einstellungen bzw. URL der Handy-Fassung) gehen den eigenen Einstellungen vor
  function vorgabenAnwenden(c) {
    if (WUERFEL_MODUS !== "frei") c.toolWuerfel = WUERFEL_MODUS === "digital";
    // feste Methode nur, solange noch keine Eigenschaft steht (bestehende Charaktere behalten ihre Würfe)
    if (METHODE_FEST && Object.values(c.eig || {}).every((v) => v === null || v === undefined)) c.methode = METHODE_FEST;
    return c;
  }
  if (FOUNDRY) {
    S = vorgabenAnwenden(normalisieren(opts.zustand || {}));
    BIBL = { aktiv: S.id, charaktere: { [S.id]: S } };
  } else {
    BIBL = bibliothekLaden();
    S = vorgabenAnwenden(BIBL.charaktere[BIBL.aktiv] || Object.values(BIBL.charaktere)[0]);
  }
  function speichern() {
    if (FOUNDRY) {
      if (!opts.speichere) return;
      // Lernkorb offen: Vormerken ändert den gespeicherten Stand nicht; nur echte Änderungen schreiben,
      // sonst überschriebe das verzögerte Speichern eine Änderung der Spielleitung mit dem alten Stand
      const z = zustandOhneKorb(), text = korb ? JSON.stringify(z) : null;
      if (korb && text === zuletztGespeichert) return;
      zuletztGespeichert = text ?? JSON.stringify(z);
      opts.speichere(z, mitBasis(auswertung));
      return;
    }
    BIBL.charaktere[S.id] = S; BIBL.aktiv = S.id;
    try { localStorage.setItem(BIBLIOTHEK, JSON.stringify(BIBL)); } catch (e) { /* privat/gesperrt: ohne Speicher weiter */ }
  }

  // ---------------------------------------------------------------- Regeln
  const bonus = (w) => (w === null ? null : w <= 5 ? -2 : w <= 20 ? -1 : w <= 80 ? 0 : w <= 95 ? 1 : 2);
  const klasse = () => (S.klasse ? K.klassen[S.klasse] : null);
  const istZauberer = () => klasse() && klasse().art === "Z";
  const istKaempfer = () => klasse() && klasse().art !== "Z";
  const kannZaubern = () => klasse() && (klasse().art === "Z" || klasse().art === "ZK");
  const istKlein = () => ["Gnom", "Halbling"].includes(S.rasse);

  // pA und Wk werden bei der Erschaffung aus Wurf, In und Ko berechnet. Ab dem ersten Gradaufstieg
  // sind sie festgeschrieben: steigen später In oder Ko, ändern sie sich nicht mit (Kodex S. 166).
  function pARoh() { return S.pAwurf === null || S.eig.In === null ? null : Math.min(100, Math.max(1, S.pAwurf + 4 * fl(S.eig.In / 10) - 20)); }
  function WkRoh() { return S.Wkwurf === null || S.eig.Ko === null || S.eig.In === null ? null : Math.min(100, Math.max(1, S.Wkwurf + 2 * (fl(S.eig.Ko / 10) + fl(S.eig.In / 10)) - 20)); }
  function pA() { return S.festPA !== null && S.festPA !== undefined ? S.festPA : pARoh(); }
  function Wk() { return S.festWk !== null && S.festWk !== undefined ? S.festWk : WkRoh(); }
  function festschreiben() { if (S.festPA === null || S.festPA === undefined) { S.festPA = pARoh(); S.festWk = WkRoh(); } }
  function wert(e) { return e === "pA" ? pA() : e === "Wk" ? Wk() : e === "Au" ? S.Au : S.eig[e]; }

  function berechne() {
    const e = S.eig, r = {};
    r.AnB = bonus(e.Gs); r.AbB = bonus(e.Gw); r.ZauB = bonus(e.Zt);
    const zus = istZauberer() ? [2, 2] : istKaempfer() ? [0, 1] : [0, 0];
    if (S.rasse === "Mensch") {
      r.ResG = bonus(e.In) === null ? null : bonus(e.In) + zus[0];
      r.ResK = bonus(e.Ko) === null ? null : bonus(e.Ko) + zus[1];
    } else {
      const fest = { Elf: 2, Gnom: 4, Halbling: 4, Zwerg: 3 }[S.rasse];
      r.ResG = fest + zus[0]; r.ResK = fest + zus[1];
    }
    r.AusB = e.Ko === null || e.St === null ? null : fl(e.Ko / 10) + fl(e.St / 20);
    r.SchB = e.St === null || e.Gs === null ? null : fl(e.St / 20) + fl(e.Gs / 30) - 3;
    const lpRasse = { Gnom: -3, Halbling: -2, Zwerg: 1 }[S.rasse] || 0;
    r.LP = S.lpWurf === null || e.Ko === null ? null : S.lpWurf + 7 + fl(e.Ko / 10) + lpRasse;
    r.AP = S.apWurf === null || r.AusB === null || !klasse() ? null : S.apWurf + 1 + r.AusB + klasse().ap;
    r.B = S.bWurf === null ? null : S.bWurf + bFormel().plus;
    r.Raufen = e.St === null || e.Gw === null ? null : fl((e.St + e.Gw) / 20) + r.AnB + (S.rasse === "Zwerg" ? 1 : 0);
    r.Trinken = e.Ko === null ? null : fl(e.Ko / 10);
    r.Wahrnehmung = 6;
    // besondere Fähigkeiten zusammenführen
    const f = {};
    for (const [n, w] of K.rassenFaehigkeiten[S.rasse]) f[n] = w;
    for (const b of besondereListe()) {
      if (b.name === "Trinken") { r.Trinken = 12; continue; }
      if (b.name === "Wahrnehmung") { r.Wahrnehmung = 8; continue; }
      // Abzug auf einen angeborenen Sinn hebt ihn auf (S. 27), sonst zählt der bessere Wert
      if (f[b.name] !== undefined && b.wert < 0) f[b.name] += b.wert;
      else f[b.name] = Math.max(f[b.name] ?? -99, b.wert);
    }
    r.faehigkeiten = Object.entries(f).filter(([, w]) => w !== 0).map(([n, w]) => ({ name: n, wert: w }));
    r.SG = S.rasse === "Halbling" ? 4 : 0;
    return r;
  }
  function bFormel() {
    return { Gnom: { n: 2, plus: 8 }, Halbling: { n: 2, plus: 8 }, Zwerg: { n: 3, plus: 12 } }[S.rasse] || { n: 4, plus: 16 };
  }
  function besondereAus(w) {
    if (w === null) return null;
    const z = K.besondere.find(([bis]) => w <= bis);
    if (!z) return null;
    let [, name, wertB] = z;
    if (name === "Berserkergang") wertB = Wk() === null ? null : 18 - fl(Wk() / 5);
    return { name, wert: wertB };
  }
  function besondereListe() {
    const out = [];
    const a = besondereAus(S.besondereWurf);
    if (!a) return out;
    if (a.name === "freie Wahl") {
      const frei = K.besondere.find((b) => b[1] === S.besondereFrei);
      if (frei) out.push({ name: frei[1], wert: frei[1] === "Berserkergang" ? (Wk() === null ? 0 : 18 - fl(Wk() / 5)) : frei[2] });
      const z = besondereAus(S.besondereZweit);
      if (z && z.name !== "freie Wahl") out.push(z);
    } else out.push(a);
    return out;
  }
  function stand() {
    if (S.standWurf === null || !klasse()) return null;
    const w = S.standWurf + klasse().standMod;
    return K.stand.find((s) => w <= s.bis);
  }
  function haendigkeit() {
    if (S.rasse === "Gnom") return "beidhändig";
    const w = S.haendigkeitWurf;
    return w === null ? null : w <= 15 ? "Rechtshänder" : w <= 19 ? "Linkshänder" : "Beidhänder";
  }

  // LE-Töpfe für Fertigkeiten
  function toepfe() {
    const k = klasse();
    if (!k) return [];
    const t = Object.entries(k.le).map(([g, n]) => ({ id: g, gruppe: g, le: n, titel: g === "Körper" ? "Körperbeherrschung" : g }));
    const st = stand();
    if (st) t.push({ id: "Stand", gruppe: st.gruppe, le: 2, nurLeicht: !!st.nurLeicht, titel: `Stand (${st.name}): ${st.gruppe}${st.nurLeicht ? ", nur leicht" : ""}` });
    return t;
  }
  function verbraucht(topfId) {
    return summe(S.kaeufe.filter((x) => x.topf === topfId).map((x) => x.kosten)) +
      summe(S.waffen.filter((x) => x.topf === topfId).map((x) => x.kosten));
  }
  function typischeFertigkeiten() {
    const k = klasse();
    if (!k) return [];
    return k.typisch.map((slot, i) => {
      const wahl = slot[S.typischWahl[i] || 0] || slot[0];
      return Object.assign({}, wahl, { spez: S.typischSpez[i] || wahl.spez || "" , quelle: "typisch" });
    });
  }
  function alleFertigkeiten() {
    const liste = [];
    liste.push({ name: "Muttersprache", spez: S.muttersprache || (S.rasse !== "Mensch" ? S.rasse + "isch" : ""), wert: 12, le: "In", quelle: "alle" });
    liste.push({ name: "Gemeinsprache", spez: S.gemeinsprache, wert: 12, le: "In", quelle: "alle" });
    for (const t of typischeFertigkeiten()) liste.push(t);
    for (const k of S.kaeufe) liste.push(Object.assign({ quelle: k.extra ? "Alltag (Rest-LE)" : k.topf }, k));
    return liste;
  }
  function besitzt(name, spez) {
    return alleFertigkeiten().some((f) => f.name === name && (!K.mitAngabe[name] || (f.spez || "").trim().toLowerCase() === (spez || "").trim().toLowerCase()));
  }
  function elfVerbot(name) { return S.rasse === "Elf" && K.elfenVerboten.includes(name); }

  // Lernkosten
  function epTE(lname) {
    const f = L.fertigkeiten.find((x) => x.name === lname);
    if (f) return f.kosten[S.klasse];
    if (waffenDaten(lname)) return L.waffenKosten[S.klasse];
    return null;
  }
  function gruppeVon(lname) {
    const f = L.fertigkeiten.find((x) => x.name === lname);
    if (f) return f.gruppe;
    const w = waffenDaten(lname);
    return w ? w.gruppe : null;
  }
  // TE für das Steigern auf Stufe "ziel" (null = Stufe gibt es nicht)
  function teFuer(gruppe, ziel) {
    const g = L.te[gruppe];
    const i = ziel - g.start - 1;
    return i >= 0 && i < g.stufen.length ? g.stufen[i] : null;
  }
  const elfZuschlag = () => (S.rasse === "Elf" ? 6 : 0);

  // ---------------------------------------------------------------- Schritte
  const schritte = [
    { id: "start", titel: "Rasse und Name", render: schrittStart, pruefen: () => (S.name.trim() ? [] : [hinweis("Noch kein Name eingetragen (kann auch später folgen).")]) },
    { id: "typ", titel: "Abenteurertyp", render: schrittTyp, pruefen: () => (S.klasse ? [] : [fehler("Bitte einen Abenteurertyp wählen.")]) },
    { id: "eig", titel: "Basiseigenschaften", render: schrittEigenschaften, pruefen: pruefeEigenschaften },
    { id: "abg", titel: "pA, Willenskraft, Aussehen", render: schrittAbgeleitet, pruefen: pruefeAbgeleitet },
    { id: "koerper", titel: "LP, AP, Bewegung, Gestalt", render: schrittKoerper, pruefen: pruefeKoerper },
    { id: "herkunft", titel: "Stand, Herkunft, Begabung", render: schrittHerkunft, pruefen: () => (stand() ? [] : [fehler("Stand auswürfeln oder eintragen.")]) },
    { id: "fert", titel: "Fertigkeiten", render: schrittFertigkeiten, pruefen: pruefeFertigkeiten },
    { id: "waffen", titel: "Waffenfertigkeiten", render: schrittWaffen, pruefen: pruefeWaffen },
    { id: "zauber", titel: "Zauber", render: schrittZauber, pruefen: pruefeZauber, nur: kannZaubern },
    { id: "spez", titel: "Spezialisierung, Ausrüstung", render: schrittSpezial, pruefen: pruefeSpezial },
    { id: "ende", titel: TISCH ? "Bogen und Abschicken" : "Bogen und Lerntabelle", render: schrittEnde, pruefen: () => [] },
  ];
  const sichtbar = () => schritte.filter((s) => !s.nur || s.nur());
  const fehler = (t) => ({ art: "fehler", text: t });
  const hinweis = (t) => ({ art: "hinweis", text: t });

  // ---------------------------------------------------------------- Bausteine
  function feld(label, inhalt, hilfe) {
    return h("label", { class: "feld" }, h("span", { class: "feld-label" }, label), inhalt, hilfe ? h("small", { class: "hilfe" }, hilfe) : null);
  }
  function zahlFeld(wertAkt, setzen, opt = {}) {
    return h("input", {
      type: "number", inputmode: "numeric", class: "zahl" + (opt.breit ? " breit" : ""), value: wertAkt ?? "",
      min: opt.min, max: opt.max, placeholder: opt.platzhalter || "", "aria-label": opt.label || null,
      onchange: (ev) => { setzen(zahl(ev.target.value)); spaeterZeichnen(); },
    });
  }
  function textFeld(wertAkt, setzen, platzhalter) {
    return h("input", { type: "text", value: wertAkt || "", placeholder: platzhalter || "", oninput: (ev) => { setzen(ev.target.value); speichern(); kopfzeile(); } });
  }
  function auswahl(wertAkt, optionen, setzen, label) {
    return h("select", { "aria-label": label || null, onchange: (ev) => { setzen(ev.target.value); neuZeichnen(); } },
      optionen.map(([w, t]) => h("option", { value: w, selected: w === wertAkt }, t)));
  }
  function wuerfelKnopf(text, aktion) {
    if (!S.toolWuerfel) return null;
    return h("button", { type: "button", class: "wuerfel", onclick: () => {
      wurfPuffer = [];
      try { aktion(); } finally {
        const wuerfe = wurfPuffer; wurfPuffer = null;
        // Handy-Fassung: digitale Würfe wandern mit dem Charakter zur Spielleitung (im Code und in der Nachricht)
        if (wuerfe.length && TISCH) (S.wurfProtokoll = S.wurfProtokoll || []).push({ zeit: new Date().toISOString(), aktion: text, schritt: (schritte[S.schritt] || {}).titel || "", wuerfe });
        if (wuerfe.length && opts.wurfMelden) {
          try { opts.wurfMelden({ aktion: text, schritt: (schritte[S.schritt] || {}).titel || "", wuerfe }); } catch (e) { console.warn("Midgard-CMT | Wurf nicht gemeldet", e); }
        }
      }
      neuZeichnen();
    } }, text);
  }
  function wurfZeile(label, formel, wertAkt, setzen, wuerfeln, ergebnis, opt = {}) {
    return h("div", { class: "wurfzeile" },
      h("div", { class: "wz-label" }, h("strong", {}, label), h("small", {}, formel)),
      h("div", { class: "wz-eingabe" }, zahlFeld(wertAkt, setzen, { label, ...opt }), wuerfelKnopf("Würfeln", wuerfeln)),
      h("div", { class: "wz-ergebnis" }, ergebnis ?? ""));
  }
  function info(...t) { return h("p", { class: "info" }, ...t); }
  function karte(titel, ...inhalt) { return h("section", { class: "karte" }, titel ? h("h3", {}, titel) : null, ...inhalt); }

  // ---------------------------------------------------------------- 1 Start
  function schrittStart() {
    return [
      WUERFEL_MODUS === "digital"
        ? info("Die Spielleitung hat festgelegt: Es wird digital im Bogen gewürfelt. Nutze die Würfeln-Knöpfe in den folgenden Schritten" + (opts.wurfMelden ? "; jedes Ergebnis erscheint im Chat." : "."))
        : info("Gewürfelt wird am Tisch. Trag die Würfe so ein, wie sie fallen: das Programm rechnet Formeln, Rassengrenzen und Boni aus und sagt, wann nachgewürfelt werden muss."),
      WUERFEL_MODUS === "frei" ? h("label", { class: "schalter" }, h("input", { type: "checkbox", checked: S.toolWuerfel, onchange: (ev) => { S.toolWuerfel = ev.target.checked; neuZeichnen(); } }),
        " Würfeln-Knöpfe anzeigen (falls doch einmal das Programm würfeln soll, z. B. ohne Spieler am Tisch)") : null,
      karte("Abenteurer",
        h("div", { class: "raster2" },
          feld("Name des Abenteurers", textFeld(S.name, (v) => (S.name = v))),
          feld("Spieler/in", textFeld(S.spieler, (v) => (S.spieler = v))),
          feld("Geschlecht", auswahl(S.geschlecht, [["m", "männlich"], ["w", "weiblich"]], (v) => (S.geschlecht = v)), "Wirkt sich nur auf die optionale Körpergröße aus."),
          feld("Rasse", auswahl(S.rasse, Object.keys(K.rassen).map((r) => [r, r]), (v) => { S.rasse = v; if (S.klasse && !K.klassenFuerRasse[v].includes(S.klasse)) S.klasse = null; }),
            "Muss vor dem Auswürfeln feststehen (Kodex S. 21).")),
        rassenInfo()),
    ];
  }
  function rassenInfo() {
    const r = K.rassen[S.rasse];
    if (S.rasse === "Mensch") return info("Menschen haben keine Grenzwerte und können alle 15 Abenteurertypen wählen.");
    const teile = [];
    for (const [e, v] of Object.entries(r.min)) teile.push(`${e} mindestens ${v}`);
    for (const [e, v] of Object.entries(r.max)) teile.push(`${e} höchstens ${v}`);
    return info(`${S.rasse}: ${teile.join(", ")}. Wählbare Typen: ${K.klassenFuerRasse[S.rasse].map((k) => K.klassen[k].name).join(", ")}.`);
  }

  // ---------------------------------------------------------------- 2 Eigenschaften
  // Für den Typ wichtige Eigenschaften (Kodex S. 23): "Gs, Gw/In" -> Gs wichtig, Gw oder In
  function wichtigeEig() {
    const kl = klasse();
    if (!kl) return { haupt: [], alt: [] };
    const haupt = [], alt = [];
    for (const teil of kl.wichtig.split(",").map((x) => x.trim())) {
      if (teil.includes("/")) alt.push(...teil.split("/").map((x) => x.trim())); else haupt.push(teil);
    }
    return { haupt, alt };
  }
  function wichtigArt(e) { const w = wichtigeEig(); return w.haupt.includes(e) ? "haupt" : w.alt.includes(e) ? "alt" : null; }
  function wichtigMarke(e) {
    const a = wichtigArt(e);
    return a ? h("span", { class: "marke " + a }, a === "haupt" ? `wichtig für ${klasse().name}` : `${klasse().name}: alternativ wichtig`) : null;
  }
  function wichtigZeile(e) { const a = wichtigArt(e); return a ? " wichtig-" + a : ""; }
  function wichtigInfo() {
    const kl = klasse();
    if (!kl) return info("Tipp: Wähle zuerst den Abenteurertyp, dann werden die für ihn wichtigen Eigenschaften hier markiert.");
    const w = wichtigeEig();
    const teile = [w.haupt.join(" und ")];
    if (w.alt.length) teile.push(w.alt.join(" oder "));
    const abgeleitet = [...w.haupt, ...w.alt].filter((e) => !K.eigenschaften.includes(e));
    return h("p", { class: "wichtig-info" }, h("strong", {}, `${kl.name}: `), `Hohe Werte gehören auf ${teile.filter(Boolean).join(", dazu ")} (Kodex S. 23).`,
      abgeleitet.length ? ` ${abgeleitet.join(", ")} wird im nächsten Schritt gewürfelt.` : "");
  }
  function grenzen(e) {
    const r = K.rassen[S.rasse];
    return { min: r.min[e] || 1, max: r.max[e] || 100 };
  }
  function gueltig(e, w) { const g = grenzen(e); return w !== null && w >= g.min && w <= g.max; }
  function wuerfleMethode1(e) {
    const g = grenzen(e), protokoll = [];
    const schwach = K.rassen[S.rasse].schwach === e;
    let w;
    if (schwach) {
      do { w = W(100); protokoll.push(w); } while (w > g.max);
    } else {
      const a = W(100), b = W(100);
      protokoll.push(a, b);
      w = Math.max(a, b);
      while (w < g.min) { w = W(100); protokoll.push(w); }
    }
    S.m1[e] = schwach ? { a: protokoll[0], b: null, nach: protokoll.length > 1 ? w : null }
      : { a: protokoll[0], b: protokoll[1], nach: protokoll.length > 2 ? w : null };
    m1Uebernehmen(e);
  }
  // Methode I aus den eingetragenen Würfen: der bessere von zwei Würfen, bei der
  // schwachen Eigenschaft der Nichtmenschen nur ein Wurf; reicht er nicht, zählt der Nachwurf.
  function m1Status(e) {
    const m = S.m1[e] || {}, g = grenzen(e);
    const schwach = K.rassen[S.rasse].schwach === e;
    const basis = schwach ? m.a ?? null : (m.a == null || m.b == null ? null : Math.max(m.a, m.b));
    if (basis === null) return { wert: null, nachNoetig: false };
    const ok = basis >= g.min && basis <= g.max;
    if (ok) return { wert: basis, nachNoetig: false, basis };
    return { wert: m.nach ?? null, nachNoetig: true, basis, grund: basis > g.max ? `höchstens ${g.max}` : `mindestens ${g.min}` };
  }
  function m1Uebernehmen(e) { S.eig[e] = m1Status(e).wert; }
  function m2Werte() {
    const nichtMensch = S.rasse !== "Mensch";
    const n = nichtMensch ? 8 : 9;
    const w = S.m2.wuerfe.slice(0, n);
    if (w.some((x) => x === null)) return null;
    return [...w].sort((a, b) => b - a).slice(0, nichtMensch ? 5 : 6);
  }
  function wuerfleMethode2() {
    const nm = S.rasse !== "Mensch";
    S.m2.wuerfe = Wn(nm ? 8 : 9, 100).concat(nm ? [null] : []);
    S.m2.zuordnung = {};
    if (nm) { const e = K.rassen[S.rasse].schwach; S.eig[e] = null; wuerfleSchwach(); }
    m2Uebernehmen();
  }
  function wuerfleSchwach() {
    const e = K.rassen[S.rasse].schwach, g = grenzen(e), p = [];
    let w; do { w = W(100); p.push(w); } while (w > g.max);
    S.eig[e] = w; S.wuerfe[e] = p;
  }
  function m2Uebernehmen() {
    const werte = m2Werte();
    for (const e of K.eigenschaften) {
      if (S.rasse !== "Mensch" && e === K.rassen[S.rasse].schwach) continue;
      const idx = S.m2.zuordnung[e];
      if (idx === "x") continue;
      S.eig[e] = werte && idx !== undefined && idx !== null && idx !== "" ? werte[+idx] : null;
    }
  }
  function schrittEigenschaften() {
    const teile = [wichtigInfo()];
    teile.push(karte("Methode",
      h("div", { class: "methoden" },
        h("label", {}, h("input", { type: "radio", name: "m", checked: S.methode === "I", disabled: METHODE_FEST === "II", onchange: () => { S.methode = "I"; neuZeichnen(); } }), " Methode I: je Eigenschaft 2×W%, der bessere Wert zählt (für Überraschungen)"),
        h("label", {}, h("input", { type: "radio", name: "m", checked: S.methode === "II", disabled: METHODE_FEST === "I", onchange: () => { S.methode = "II"; neuZeichnen(); } }), " Methode II: 9×W%, die 3 schlechtesten streichen, Rest frei verteilen (mehr Kontrolle)")),
      METHODE_FEST ? info(`Die Spielleitung hat Methode ${METHODE_FEST} festgelegt.`) : null,
      neuanfangZeile()));
    if (S.methode === "I") {
      teile.push(karte("Methode I",
        h("div", { class: "eig-raster" },
          K.eigenschaften.map((e) => {
            const g = grenzen(e);
            const schwach = K.rassen[S.rasse].schwach === e;
            const m = S.m1[e] || (S.m1[e] = {});
            const st = m1Status(e);
            const setze = (k) => (v) => { m[k] = v; m1Uebernehmen(e); };
            return h("div", { class: "eig-zeile m1" + wichtigZeile(e) + (S.eig[e] !== null && !gueltig(e, S.eig[e]) ? " ungueltig" : "") },
              h("div", {}, h("strong", {}, `${K.eigenschaftNamen[e]} (${e})`), h("small", {}, g.min > 1 || g.max < 100 ? ` ${g.min}–${g.max}` : ""), wichtigMarke(e)),
              h("div", { class: "inline" },
                zahlFeld(m.a, setze("a"), { min: 1, max: 100, platzhalter: schwach ? "W%" : "1. W%", label: `${K.eigenschaftNamen[e]}, 1. Wurf` }),
                schwach ? h("small", {}, "nur 1 Wurf") : zahlFeld(m.b, setze("b"), { min: 1, max: 100, platzhalter: "2. W%", label: `${K.eigenschaftNamen[e]}, 2. Wurf` }),
                wuerfelKnopf("Würfeln", () => wuerfleMethode1(e))),
              st.nachNoetig ? h("div", { class: "inline nachwurf" }, h("small", {}, `${st.basis} reicht nicht (${st.grund}): nachwürfeln, bis es passt, gültigen Wurf eintragen`),
                zahlFeld(m.nach, setze("nach"), { min: g.min, max: g.max, platzhalter: "Nachwurf", label: `${K.eigenschaftNamen[e]}, Nachwurf` })) : h("span"),
              h("strong", { class: "m1-ergebnis" }, S.eig[e] ?? ""));
          })),
        S.toolWuerfel ? h("div", { class: "knopfreihe" }, wuerfelKnopf("Alle würfeln", () => K.eigenschaften.forEach(wuerfleMethode1))) : null,
        S.rasse !== "Mensch" ? info(`Für ${K.rassen[S.rasse].schwach} wird nur einmal gewürfelt und bei zu hohem Ergebnis wiederholt; für Mindestwerte wird so lange nachgewürfelt, bis der Wert reicht (S. 21).`) : null));
    } else {
      const nm = S.rasse !== "Mensch";
      const schwach = nm ? K.rassen[S.rasse].schwach : null;
      const n = nm ? 8 : 9;
      const werte = m2Werte();
      const vergeben = Object.values(S.m2.zuordnung).filter((x) => x !== "" && x !== null && x !== undefined && x !== "x").map(Number);
      teile.push(karte("Methode II",
        nm ? h("div", { class: "eig-zeile" },
          h("div", {}, h("strong", {}, `Zuerst ${K.eigenschaftNamen[schwach]} (${schwach})`), h("small", {}, ` 1×W%, höchstens ${grenzen(schwach).max}`)),
          zahlFeld(S.eig[schwach], (v) => { S.eig[schwach] = v; }, { min: 1, max: 100, label: K.eigenschaftNamen[schwach] }),
          wuerfelKnopf("Würfeln", wuerfleSchwach),
          h("small", { class: "protokoll" }, S.wuerfe[schwach] ? "Würfe: " + S.wuerfe[schwach].join(", ") : "")) : null,
        h("p", {}, `${n} W%-Würfe:`),
        h("div", { class: "wurfreihe" },
          Array.from({ length: n }, (_, i) => zahlFeld(S.m2.wuerfe[i], (v) => { S.m2.wuerfe[i] = v; S.m2.zuordnung = {}; m2Uebernehmen(); }, { min: 1, max: 100, label: `W%-Wurf ${i + 1}` })),
          wuerfelKnopf(`${n}× würfeln`, wuerfleMethode2)),
        werte ? h("div", {},
          h("p", {}, `Die besten ${werte.length}: `, h("strong", {}, werte.join(", ")), ". Verteile sie auf die Eigenschaften:"),
          m2Hinweis(),
          h("div", { class: "eig-raster" },
            K.eigenschaften.filter((e) => e !== schwach).map((e) => {
              const g = grenzen(e);
              const akt = S.m2.zuordnung[e];
              return h("div", { class: "eig-zeile" + wichtigZeile(e) + (S.eig[e] !== null && !gueltig(e, S.eig[e]) ? " ungueltig" : "") },
                h("div", {}, h("strong", {}, `${K.eigenschaftNamen[e]} (${e})`), h("small", {}, g.min > 1 ? ` ab ${g.min}` : g.max < 100 ? ` bis ${g.max}` : ""), wichtigMarke(e)),
                h("select", { "aria-label": `Wurf für ${K.eigenschaftNamen[e]}`,
                  onchange: (ev) => { S.m2.zuordnung[e] = ev.target.value; if (ev.target.value === "x") { S.eig[e] = null; delete S.wuerfe[e]; } m2Uebernehmen(); neuZeichnen(); },
                }, h("option", { value: "" }, "–"),
                // nur Würfe anbieten, die die Grenzen der Rasse für diese Eigenschaft erfüllen
                werte.map((w, i) => (w < g.min || w > g.max) ? null :
                  h("option", { value: i, selected: akt !== undefined && akt !== "" && akt !== "x" && +akt === i, disabled: vergeben.includes(i) && +akt !== i }, w)),
                g.min > 1 ? h("option", { value: "x", selected: akt === "x" }, "Nachwurf") : null),
                (akt !== "x" && (gueltig(e, S.eig[e]) || S.eig[e] === null)) ? h("span") : !S.toolWuerfel ? h("div", { class: "inline nachwurf" },
                  h("small", {}, akt === "x" ? `Nachwurf: würfeln, bis mindestens ${g.min} erreicht ist` : `reicht nicht (ab ${g.min}): nachwürfeln, bis es passt, gültigen Wurf eintragen`),
                  zahlFeld(akt === "x" ? S.eig[e] : null, (v) => { S.eig[e] = v; S.m2.zuordnung[e] = "x"; }, { min: g.min, max: 100, platzhalter: "Nachwurf", label: `${K.eigenschaftNamen[e]}, Nachwurf` })) : wuerfelKnopf("Neu würfeln bis ausreichend", () => {
                  let w, p = []; do { w = W(100); p.push(w); } while (w < g.min || w > g.max);
                  S.eig[e] = w; S.wuerfe[e] = p; S.m2.zuordnung[e] = "x";
                }),
                h("small", { class: "protokoll" }, S.m2.zuordnung[e] === "x" && S.wuerfe[e] ? "nachgewürfelt: " + S.wuerfe[e].join(", ") : ""));
            })),
          null)
          : null));
    }
    teile.push(eigenschaftsUebersicht());
    return teile;
  }
  function m2Hinweis() {
    const fehlt = m2Fehlende();
    const erledigt = K.eigenschaften.filter((e) => S.m2.zuordnung[e] === "x" && gueltig(e, S.eig[e])).length;
    if (!fehlt.length || erledigt >= fehlt.length) return null;
    const gruppen = {};
    for (const [e, m] of fehlt) (gruppen[m] = gruppen[m] || []).push(e);
    const alle = Object.entries(K.rassen[S.rasse].min);
    const teile = Object.entries(gruppen).map(([m, es]) => {
      const kandidaten = alle.filter(([, x]) => x === +m).map(([e]) => e);
      return `${es.length}× mindestens ${m} (${kandidaten.join(" oder ")})`;
    });
    return h("p", { class: "nachwurf-hinweis" },
      h("strong", {}, "Nachwürfeln nötig: "),
      `Mit diesen Würfen sind nicht alle Mindestwerte erreichbar. Es fehlt ${teile.join(", ")}. `,
      "Verteile die übrigen Werte; für die Eigenschaft, die leer ausgeht, so lange würfeln, bis der Mindestwert erreicht ist (S. 21).");
  }
  function eigSumme() {
    return K.eigenschaften.some((e) => S.eig[e] === null) ? null : summe(K.eigenschaften.map((e) => S.eig[e]));
  }
  // Werte, deren Summe geprüft wird: bei Methode II direkt nach dem Eintragen der Würfe
  // (die behaltenen Würfe, bei Nichtmenschen plus schwache Eigenschaft), bei Methode I die sechs Endwerte.
  function pruefWerte() {
    if (S.methode === "II") {
      const w = m2Werte();
      if (!w) return null;
      if (S.rasse === "Mensch") return w;
      const sw = S.eig[K.rassen[S.rasse].schwach];
      return sw === null ? null : w.concat([sw]);
    }
    return eigSumme() === null ? null : K.eigenschaften.map((e) => S.eig[e]);
  }
  function summeZuNiedrig() { const w = pruefWerte(); return MINDESTSUMME > 0 && w !== null && summe(w) < MINDESTSUMME; }
  // Methode II: Welche Mindestwerte lassen sich mit den behaltenen Würfen nicht erreichen?
  // Höchste Anforderung zuerst, jeweils mit dem höchsten noch freien Wurf.
  function m2Fehlende() {
    const werte = m2Werte();
    if (!werte) return [];
    const r = K.rassen[S.rasse];
    const mins = Object.entries(r.min).sort((a, b) => b[1] - a[1]);
    const frei = [...werte];
    const fehlt = [];
    for (const [e, m] of mins) {
      if (frei.length && frei[0] >= m) frei.shift();
      else fehlt.push([e, m]);
    }
    return fehlt;
  }
  function eigenschaftsUebersicht() {
    return [
      h("div", { class: "eig-uebersicht" }, K.eigenschaften.map((e) =>
        h("div", { class: "eig-kachel" + wichtigZeile(e) + (S.eig[e] !== null && !gueltig(e, S.eig[e]) ? " ungueltig" : "") }, h("small", {}, e), h("strong", {}, S.eig[e] ?? "–")))),
    ];
  }
  // Hausregel: Sobald alle 6 Werte stehen und ihre Summe unter MINDESTSUMME liegt, wird einmal
  // nachgefragt, ob neu gewürfelt werden soll. "Nein" merkt sich genau diese Werte.
  function summenAbfrage() {
    if (!summeZuNiedrig() || S.spiel.protokoll.length || document.querySelector(".dialog-hintergrund")) return;
    const schluessel = S.methode + ":" + pruefWerte().join(",");
    if (S.summeGefragt === schluessel) return;
    let schliessen = () => {};
    const hg = h("div", { class: "dialog-hintergrund" },
      h("div", { class: "dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "dialog-titel" },
        h("h3", { id: "dialog-titel" }, "Neu würfeln?"),
        h("p", {}, `Hey, du hast theoretisch weniger als ${MINDESTSUMME} Punkte in Summe. Möchtest du neu würfeln?`),
        h("div", { class: "knopfreihe" },
          h("button", { type: "button", class: "haupt", onclick: () => { schliessen(); S.summeGefragt = null; eigZuruecksetzen(); neuZeichnen(); } }, "Ja, neu würfeln"),
          h("button", { type: "button", onclick: () => { schliessen(); S.summeGefragt = schluessel; speichern(); } }, "Nein, weiter"))));
    schliessen = ueberlagern(hg);
    hg.querySelector("button.haupt").focus();
  }
  // Neuanfang: alle Basiseigenschaften verwerfen (Kodex S. 21: drei- bis viermal); Grenze aus den Einstellungen
  function neuanfangZeile() {
    const genutzt = S.neuanfaenge || 0;
    const rest = NEUANFAENGE === null ? null : NEUANFAENGE - genutzt;
    const gewuerfelt = K.eigenschaften.some((e) => S.eig[e] !== null) || (S.m2.wuerfe || []).some((w) => w !== null);
    return h("div", { class: "neuanfang" },
      info(NEUANFAENGE === null ? "Kodex S. 21: Bei Pech darfst du bis zu drei- oder viermal ganz von vorn anfangen."
        : `Die Spielleitung erlaubt ${NEUANFAENGE} Neuanfänge; ${rest > 0 ? `noch ${rest} übrig` : "keiner mehr übrig"}.`),
      gewuerfelt ? h("button", { type: "button", class: "neuanfang-knopf", disabled: rest !== null && rest <= 0, onclick: () => {
        frage("Ganz von vorn anfangen?", "Alle gewürfelten Basiseigenschaften werden verworfen.", "Von vorn", () => {
          S.neuanfaenge = genutzt + 1; S.summeGefragt = null; eigZuruecksetzen(); neuZeichnen();
        });
      } }, "Von vorn anfangen") : null);
  }
  function eigZuruecksetzen() {
    S.m1 = {}; S.m2 = { wuerfe: Array(9).fill(null), zuordnung: {} }; S.wuerfe = {};
    for (const e of K.eigenschaften) S.eig[e] = null;
  }
  function pruefeEigenschaften() {
    const f = [];
    for (const e of K.eigenschaften) {
      if (S.eig[e] === null) f.push(fehler(`${K.eigenschaftNamen[e]} fehlt noch.`));
      else if (!gueltig(e, S.eig[e])) { const g = grenzen(e); f.push(fehler(`${K.eigenschaftNamen[e]} ${S.eig[e]} liegt außerhalb ${g.min}–${g.max} (${S.rasse}).`)); }
    }
    return f;
  }

  // ---------------------------------------------------------------- 3 abgeleitete Eigenschaften
  function schrittAbgeleitet() {
    const e = S.eig;
    const au = K.rassen[S.rasse].au;
    return [
      info("Persönliche Ausstrahlung und Willenskraft: ein W%-Wurf, verändert durch In bzw. Ko und In (S. 22). Ergebnisse unter 1 oder über 100 werden auf 1 bzw. 100 gesetzt."),
      S.festPA !== null && S.festPA !== undefined ? h("p", { class: "warnung" }, `Seit dem ersten Gradaufstieg festgeschrieben: pA ${S.festPA}, Wk ${S.festWk}. Spätere Änderungen an In oder Ko wirken sich nicht mehr aus (Kodex S. 166); Änderungen der Würfe hier auch nicht. Rückgängig machen lässt sich das nur über das Protokoll.`) : null,
      karte(null,
        wurfZeile("Persönliche Ausstrahlung (pA)", `W% + 4×In/10 – 20 = W% ${vz(4 * fl((e.In || 0) / 10) - 20)}`, S.pAwurf, (v) => (S.pAwurf = v), () => (S.pAwurf = W(100)), pA() !== null ? h("strong", {}, "pA " + pA()) : null, { min: 1, max: 100, platzhalter: "W%" }),
        wurfZeile("Willenskraft (Wk)", `W% + 2×(Ko/10 + In/10) – 20 = W% ${vz(2 * (fl((e.Ko || 0) / 10) + fl((e.In || 0) / 10)) - 20)}`, S.Wkwurf, (v) => (S.Wkwurf = v), () => (S.Wkwurf = W(100)), Wk() !== null ? h("strong", {}, "Wk " + Wk()) : null, { min: 1, max: 100, platzhalter: "W%" }),
        wurfZeile("Aussehen (Au)", au ? `W%, ${au.min ? "mindestens " + au.min : "höchstens " + au.max} (sonst nachwürfeln)` : "W%", S.Au, (v) => (S.Au = v),
          () => { let w; do { w = W(100); } while (au && ((au.min && w < au.min) || (au.max && w > au.max))); S.Au = w; },
          S.Au !== null ? h("strong", {}, "Au " + S.Au) : null, { min: 1, max: 100, platzhalter: "W%" })),
    ];
  }
  function pruefeAbgeleitet() {
    const f = [];
    if (pA() === null) f.push(fehler("pA-Wurf fehlt."));
    if (Wk() === null) f.push(fehler("Wk-Wurf fehlt."));
    if (S.Au === null) f.push(fehler("Aussehen fehlt."));
    const au = K.rassen[S.rasse].au;
    if (au && S.Au !== null && ((au.min && S.Au < au.min) || (au.max && S.Au > au.max))) f.push(fehler(`Aussehen ${S.Au} passt nicht zu ${S.rasse}.`));
    return f;
  }

  // ---------------------------------------------------------------- 4 Typ
  function schrittTyp() {
    const erlaubt = K.klassenFuerRasse[S.rasse];
    const gruppen = [["K", "Kämpfer"], ["ZK", "Zauberkundige Kämpfer"], ["Z", "Zauberer"]];
    return [
      info(`Wählbar für ${S.rasse === "Elf" ? "Elfen" : S.rasse === "Mensch" ? "Menschen" : S.rasse + "e"}. Hinter jedem Typ stehen die Eigenschaften, die nicht zu niedrig sein sollten (S. 23); sie werden beim Würfeln markiert.`),
      gruppen.map(([art, titel]) => {
        const liste = erlaubt.filter((k) => K.klassen[k].art === art);
        if (!liste.length) return null;
        return karte(titel, h("div", { class: "typen" }, liste.map((k) => {
          const kl = K.klassen[k];
          const eigs = kl.wichtig.split(/[,/]\s*/).map((x) => x.trim());
          return h("button", { type: "button", class: "typ" + (S.klasse === k ? " gewaehlt" : ""), onclick: () => { if (S.klasse !== k) { S.klasse = k; S.typischWahl = {}; S.typischSpez = {}; S.kaeufe = []; S.waffen = []; S.zauber = []; S.typischerZauber = null; S.spezialwaffen = []; S.magierSpezial = null; } neuZeichnen(); } },
            h("strong", {}, kl.name),
            eigs.every((e) => wert(e) === null) ? h("span", { class: "typ-eig" }, kl.wichtig) : h("span", { class: "typ-eig" }, eigs.map((e) => {
              const w = wert(e);
              return h("span", { class: w === null ? "" : w >= 61 ? "gut" : w < 41 ? "schlecht" : "" }, w === null ? e : `${e} ${w}`);
            })),
            h("small", {}, `Waffen ${kl.waffenLE} LE` + (kl.zauberLE ? `, Zauber ${kl.zauberLE} LE` : "")));
        })));
      }),
    ];
  }

  // ---------------------------------------------------------------- 5 Körper
  function schrittKoerper() {
    const r = berechne(), e = S.eig, kl = klasse();
    const lpR = { Gnom: " – 3 (Gnom)", Halbling: " – 2 (Halbling)", Zwerg: " + 1 (Zwerg)" }[S.rasse] || "";
    const bf = bFormel();
    const klein = ["Gnom", "Halbling", "Zwerg"].includes(S.rasse);
    return [
      karte("Lebens- und Ausdauerpunkte, Bewegungsweite (S. 24-25)",
        wurfZeile("Lebenspunkte (LP)", `1W3 + 7 + Ko/10 (${fl((e.Ko || 0) / 10)})${lpR}`, S.lpWurf, (v) => (S.lpWurf = v), () => (S.lpWurf = W(3)), r.LP !== null ? h("strong", {}, "LP " + r.LP) : null, { min: 1, max: 3, platzhalter: "1W3" }),
        wurfZeile("Ausdauerpunkte (AP)", `1W3 + 1 + AusB (${vz(r.AusB)})${kl && kl.ap ? " + " + kl.ap + " (" + kl.name + ")" : ""}`, S.apWurf, (v) => (S.apWurf = v), () => (S.apWurf = W(3)), r.AP !== null ? h("strong", {}, "AP " + r.AP) : null, { min: 1, max: 3, platzhalter: "1W3" }),
        wurfZeile("Bewegungsweite (B)", `${bf.n}W3 + ${bf.plus}: hier die Summe der ${bf.n} W3 eintragen`, S.bWurf, (v) => (S.bWurf = v), () => (S.bWurf = summe(Wn(bf.n, 3))), r.B !== null ? h("strong", {}, "B " + r.B) : null, { min: bf.n, max: bf.n * 3, platzhalter: bf.n + "W3" })),
      karte("Gestalt und Händigkeit (S. 28, 33)",
        h("div", { class: "raster2" },
          feld("Größe", klein ? h("strong", {}, "klein (Rasse)") : auswahl(S.gestaltGroesse, [["klein", "klein"], ["mittelgroß", "mittelgroß"], ["groß", "groß"]], (v) => (S.gestaltGroesse = v))),
          feld("Statur", auswahl(S.gestaltFigur, [["schlank", "schlank"], ["normal", "normal"], ["breit", "breit"]], (v) => (S.gestaltFigur = v))),
          S.rasse === "Gnom" ? feld("Händigkeit", h("strong", {}, "beidhändig (Gnom)")) :
            feld("Händigkeit (1W20)", h("div", { class: "inline" }, zahlFeld(S.haendigkeitWurf, (v) => (S.haendigkeitWurf = v), { min: 1, max: 20, platzhalter: "W20" }), wuerfelKnopf("Würfeln", () => (S.haendigkeitWurf = W(20))), h("strong", {}, haendigkeit() || "")),
              "1-15 Rechtshänder, 16-19 Linkshänder, 20 Beidhänder"),
          feld("Alter", h("div", { class: "inline" }, textFeld(S.alter, (v) => (S.alter = v), "frei oder 1W6+17"), wuerfelKnopf("1W6+17", () => (S.alter = String(W(6) + 17)))))),
        h("details", { open: !!S.koerperOffen || S.groesseWurf !== null, ontoggle: (ev) => { S.koerperOffen = ev.target.open; speichern(); } },
          h("summary", {}, "Optional: Körpergröße und Gewicht auswürfeln (Zusatzregel S. 33)"),
          h("div", { class: "raster2" },
            feld(`Körpergröße: Summe der ${formelText("groesse")}`, h("div", { class: "inline" }, zahlFeld(S.groesseWurf, (v) => { S.groesseWurf = v; rechneKoerper(); }), wuerfelKnopf("Würfeln", wuerfleGroesse), h("strong", {}, S.groesse !== null ? S.groesse + " cm" : "")),
              `+ St/10 ${koerperPlus("groesse")}`),
            feld(`Gewicht: Summe der ${formelText("gewicht")}`, h("div", { class: "inline" }, zahlFeld(S.gewichtWurf, (v) => { S.gewichtWurf = v; rechneKoerper(); }), wuerfelKnopf("Würfeln", wuerfleGewicht), h("strong", {}, S.gewicht !== null ? S.gewicht + " kg" : "")),
              `${koerperPlus("gewichtMod")} + St/10 + Körpergröße ${koerperPlus("gewicht")}`)),
          gestaltVorschlag())),
    ];
  }
  function formelTeil(tab) { const t = K[tab][S.rasse]; return t.a || (S.geschlecht === "w" ? t.w : t.m); }
  function formelText(tab) { const f = formelTeil(tab); return tab === "groesse" ? `${f[0]}W${f[1]}` : `${f[0]}W6`; }
  function koerperPlus(art) {
    const z = art === "groesse" ? formelTeil("groesse")[2] : art === "gewichtMod" ? formelTeil("gewicht")[1] : formelTeil("gewicht")[2];
    return art === "gewichtMod" && z === 0 ? "" : (z >= 0 ? "+ " : "– ") + Math.abs(z) + (art === "gewichtMod" ? "" : art === "groesse" ? " cm" : " kg");
  }
  function rechneKoerper() {
    const st = S.eig.St === null ? null : fl(S.eig.St / 10);
    S.groesse = S.groesseWurf === null || st === null ? null : S.groesseWurf + st + formelTeil("groesse")[2];
    const [, mod, minus] = formelTeil("gewicht");
    S.gewicht = S.gewichtWurf === null || S.groesse === null ? null : S.gewichtWurf + mod + st + S.groesse + minus;
  }
  function wuerfleGroesse() { const [n, s] = formelTeil("groesse"); S.groesseWurf = summe(Wn(n, s)); rechneKoerper(); }
  function wuerfleGewicht() { if (S.groesseWurf === null) wuerfleGroesse(); S.gewichtWurf = summe(Wn(formelTeil("gewicht")[0], 6)); rechneKoerper(); }
  function gestaltVorschlag() {
    if (S.groesse === null || S.gewicht === null) return null;
    const mensch = ["Mensch", "Elf"].includes(S.rasse);
    const groesse = !mensch ? "klein" : S.groesse < 166 ? "klein" : S.groesse > 180 ? "groß" : "mittelgroß";
    const normal = S.groesse - (mensch ? 100 : 70);
    const figur = S.gewicht < normal * 0.9 ? "schlank" : S.gewicht > normal * 1.1 ? "breit" : "normal";
    return h("p", { class: "info" }, `Nach Größe und Gewicht: ${groesse}, ${figur} (Normalgewicht ${normal} kg). `,
      h("button", { type: "button", onclick: () => { if (mensch) S.gestaltGroesse = groesse; S.gestaltFigur = figur; neuZeichnen(); } }, "Übernehmen"));
  }
  function pruefeKoerper() {
    const f = [], r = berechne();
    if (r.LP === null) f.push(fehler("LP-Wurf fehlt."));
    if (r.AP === null) f.push(fehler("AP-Wurf fehlt."));
    if (r.B === null) f.push(fehler("Wurf für die Bewegungsweite fehlt."));
    if (S.rasse !== "Gnom" && S.haendigkeitWurf === null) f.push(hinweis("Händigkeit ist noch offen."));
    return f;
  }

  // ---------------------------------------------------------------- 6 Herkunft
  function schrittHerkunft() {
    const kl = klasse(), st = stand();
    const b = besondereAus(S.besondereWurf);
    return [
      karte("Stand (S. 31)",
        wurfZeile("Stand", `W%${kl && kl.standMod ? " " + vz(kl.standMod) + " (" + kl.name + ")" : ""}: bis 10 unfrei, 11-50 Volk, 51-90 Mittelschicht, über 90 Adel`,
          S.standWurf, (v) => (S.standWurf = v), () => (S.standWurf = W(100)), st ? h("strong", {}, st.name) : null, { min: 1, max: 100, platzhalter: "W%" }),
        st ? info(`Der Stand bringt 2 zusätzliche LE für ${st.gruppe}${st.nurLeicht ? " (nur leichte soziale Fertigkeiten)" : ""}.`) : null),
      karte("Herkunft (S. 28-35)",
        info("Heimat, Muttersprache und Glaube können Einsteiger auch erst nach ein, zwei Spielsitzungen festlegen (S. 28)."),
        h("div", { class: "raster2" },
          feld("Heimat", textFeld(S.heimat, (v) => (S.heimat = v), "z. B. Alba")),
          feld("Muttersprache", textFeld(S.muttersprache, (v) => (S.muttersprache = v), S.rasse === "Mensch" ? "z. B. Albisch" : "Sprache der Rasse"), "Nichtmenschen sprechen die Sprache ihrer Rasse (S. 36)."),
          feld("Gemeinsprache", textFeld(S.gemeinsprache, (v) => (S.gemeinsprache = v)), "Standard ist Comentang (S. 36)."),
          feld("Glaube", textFeld(S.glaube, (v) => (S.glaube = v))))),
      karte("Besondere Fähigkeit (S. 26-27)",
        info("Freiwillig: ein W%-Wurf. Wer darauf verzichtet, lässt das Feld leer."),
        wurfZeile("Wurf", "W%, 100 = freie Wahl und zweiter Wurf", S.besondereWurf, (v) => (S.besondereWurf = v), () => (S.besondereWurf = W(100)),
          b ? h("strong", {}, b.name === "freie Wahl" ? "freie Wahl" : `${b.name}${b.wert !== null ? vz(b.wert) : ""}`) : null, { min: 1, max: 100, platzhalter: "W%" }),
        b && b.name === "freie Wahl" ? h("div", { class: "raster2" },
          feld("Frei gewählte Fähigkeit", auswahl(S.besondereFrei, [["", "–"]].concat(K.besondere.filter((x) => x[1] !== "freie Wahl").map((x) => [x[1], x[1] + (x[2] !== null ? vz(x[2]) : "")]))
            .filter((v, i, a) => a.findIndex((y) => y[0] === v[0]) === i), (v) => (S.besondereFrei = v))),
          feld("Zweiter Wurf", h("div", { class: "inline" }, zahlFeld(S.besondereZweit, (v) => (S.besondereZweit = v), { min: 1, max: 99 }), wuerfelKnopf("Würfeln", () => { let w; do { w = W(100); } while (w === 100); S.besondereZweit = w; }),
            h("strong", {}, besondereAus(S.besondereZweit) ? besondereAus(S.besondereZweit).name + (besondereAus(S.besondereZweit).wert !== null ? vz(besondereAus(S.besondereZweit).wert) : "") : "")))) : null,
        S.rasse !== "Mensch" ? info(`${S.rasse} hat von Natur aus: ${K.rassenFaehigkeiten[S.rasse].map(([n, w]) => n + vz(w)).join(", ")}. Gleiche Sinne werden verrechnet (z. B. Halbling mit Riechen–2 riecht nur normal), eine schon vorhandene Fähigkeit bringt keinen neuen Wurf.`) : null),
    ];
  }

  // ---------------------------------------------------------------- 7 Fertigkeiten
  function optionenFuer(gruppe, nurLeicht) {
    const out = [];
    for (const [stufe, le, ...liste] of K.startFertigkeiten[gruppe] || []) {
      if (nurLeicht && stufe !== "leicht") continue;
      for (const [name, w, attr] of liste) out.push({ name, wert: w, le: attr, kosten: le, stufe });
    }
    return out;
  }
  function alltagExtraOptionen() {
    return optionenFuer("Alltag").filter((o) => o.stufe !== "schwer");
  }
  function ueberlebenFest() {
    return { Elf: "Wald", Zwerg: "Gebirge", Halbling: "Gebirge" }[S.rasse] || null;
  }
  function kaufen(opt, topf, extra) {
    if (K.mitAngabe[opt.name] && !(opt.name === "Überleben" && ueberlebenFest())) {
      eingabe(opt.name, `${K.mitAngabe[opt.name]} angeben:`, "", (spez) => { if (spez) { kaufAbschliessen(opt, topf, extra, spez); neuZeichnen(); } });
      return;
    }
    kaufAbschliessen(opt, topf, extra, opt.name === "Überleben" ? ueberlebenFest() || "" : "");
  }
  function kaufAbschliessen(opt, topf, extra, spez) {
    if (besitzt(opt.name, spez)) { meldung("Schon vorhanden", `${opt.name}${spez ? " (" + spez + ")" : ""} ist schon vorhanden.`); return; }
    let w = opt.wert;
    if (opt.name === "Schreiben" && S.muttersprache && spez.toLowerCase() === S.muttersprache.trim().toLowerCase()) w = 12;
    S.kaeufe.push({ name: opt.name, spez, wert: w, le: opt.le, topf, kosten: extra ? 1 : opt.kosten, extra: !!extra });
  }
  function schrittFertigkeiten() {
    const kl = klasse();
    if (!kl) return [info("Zuerst einen Abenteurertyp wählen.")];
    const teile = [];
    // typische Fertigkeiten
    teile.push(karte("Typische Fertigkeiten (S. 38-39)",
      kl.typisch.map((slot, i) => {
        const gewaehlt = S.typischWahl[i] || 0;
        const t = slot[gewaehlt];
        return h("div", { class: "typisch" },
          slot.length > 1 ? h("div", { class: "wahl" }, slot.map((o, j) => {
            const verboten = elfVerbot(o.name);
            return h("label", {}, h("input", { type: "radio", name: "typ" + i, checked: gewaehlt === j, disabled: verboten, onchange: () => { S.typischWahl[i] = j; neuZeichnen(); } }), ` ${o.name}+${o.wert} (${o.le})${verboten ? " (für Elfen verboten)" : ""}`);
          })) : h("strong", {}, `${t.name}+${t.wert} (${t.le})`),
          t.spez ? h("div", { class: "inline" }, h("span", {}, "für: "), textFeld(S.typischSpez[i] ?? (t.spez === "Muttersprache" ? S.muttersprache : ""), (v) => (S.typischSpez[i] = v), t.spez)) : null);
      })));
    // Töpfe
    for (const t of toepfe()) {
      const rest = t.le - verbraucht(t.id);
      const opts = optionenFuer(t.gruppe, t.nurLeicht);
      const extraGekauft = S.kaeufe.some((k) => k.topf === t.id && k.extra);
      teile.push(karte(null,
        h("div", { class: "topf-kopf" }, h("h3", {}, t.titel), h("span", { class: "topf-rest" + (rest < 0 ? " ueber" : rest === 0 ? " leer" : "") }, `${rest} von ${t.le} LE frei`)),
        (() => {
          // nur, was jetzt mit den freien LE gelernt werden kann
          const waehlbar = opts.filter((o) => !(!K.mitAngabe[o.name] && besitzt(o.name)) && !elfVerbot(o.name) && o.kosten <= rest);
          return [
            waehlbar.length ? h("div", { class: "optionen" }, waehlbar.map((o) => h("button", {
              type: "button", class: "option",
              onclick: () => lernenBestaetigen(o.name, `+${o.wert}`, `${o.kosten} LE`, () => { kaufen(o, t.id, false); neuZeichnen(); }, null, { lname: fertigkeitDaten(o.name)?.name || o.name }),
            }, h("span", {}, `${o.name}+${o.wert}`), h("small", {}, `${o.le} · ${o.stufe} · ${o.kosten} LE`))))
              : info(rest > 0 ? "Mit den freien LE ist hier nichts mehr lernbar." : "Alle LE dieser Gruppe sind verteilt."),
            ausgeblendet(opts.length - waehlbar.length, "zu teuer, schon vorhanden oder nicht erlaubt"),
          ];
        })(),
        t.gruppe !== "Alltag" ? h("div", { class: "extra" },
          h("small", {}, "1 LE dieser Gruppe darf für eine leichte oder normale Alltagsfertigkeit verwendet werden (S. 37): "),
          extraGekauft ? h("small", {}, "bereits genutzt.") :
            alltagAuswahl(t.id, rest)) : null,
        gekaufteListe(t.id)));
    }
    return teile;
  }
  function alltagAuswahl(topf, rest) {
    if (rest < 1) return h("small", {}, "kein LE frei.");
    const waehlbar = alltagExtraOptionen().filter((o) => !(!K.mitAngabe[o.name] && besitzt(o.name)) && !elfVerbot(o.name));
    return h("select", { "aria-label": "Alltagsfertigkeit für das übrige LE", onchange: (ev) => {
      const o = waehlbar.find((x) => x.name === ev.target.value);
      ev.target.value = "";
      if (o) lernenBestaetigen(o.name, `+${o.wert}`, "1 LE", () => { kaufen(o, topf, true); neuZeichnen(); }, null, { lname: fertigkeitDaten(o.name)?.name || o.name });
    } }, h("option", { value: "" }, "Alltagsfertigkeit wählen …"), waehlbar.map((o) => h("option", { value: o.name }, `${o.name}+${o.wert} (${o.le})`)));
  }
  function gekaufteListe(topf) {
    const liste = S.kaeufe.map((k, i) => [k, i]).filter(([k]) => k.topf === topf);
    if (!liste.length) return null;
    return h("ul", { class: "gekauft" }, liste.map(([k, i]) => h("li", {},
      h("span", {}, `${k.name}${k.spez ? " (" + k.spez + ")" : ""}+${k.wert} (${k.le})`, k.extra ? h("small", {}, " Alltag mit Rest-LE") : null),
      h("small", {}, `${k.kosten} LE`),
      h("button", { type: "button", class: "entfernen", onclick: () => { S.kaeufe.splice(i, 1); neuZeichnen(); } }, "entfernen"))));
  }
  function pruefeFertigkeiten() {
    const f = [];
    for (const t of toepfe()) {
      const rest = t.le - verbraucht(t.id);
      if (rest < 0) f.push(fehler(`${t.titel}: ${-rest} LE zu viel ausgegeben.`));
      else if (rest > 0) f.push(hinweis(`${t.titel}: ${rest} LE noch nicht verwendet.`));
    }
    typischeFertigkeiten().forEach((t) => { if (elfVerbot(t.name)) f.push(fehler(`${t.name} dürfen Elfen nicht wählen.`)); });
    return f;
  }

  // ---------------------------------------------------------------- 8 Waffen
  /**
   * Waffen einer Waffenfertigkeit mit Nutzbarkeit für diesen Charakter (Mindestwerte, Größe, nur Zauberer),
   * damit Spieler Fertigkeiten danach wählen können, welche Waffen sie damit führen (jetzt oder später).
   */
  function waffenDerFertigkeit(fert) {
    const liste = (K.waffenListe[fert] || []).concat(K.weitereWaffen.filter((x) => x[0] === fert).map((x) => x.slice(1)));
    return liste.map(([name, anf]) => {
      let grund = null;
      if (anf && !anforderungErfuellt(anf)) grund = anf;
      else if (istKlein() && K.kleineVerboten.waffen.includes(name)) grund = "zu groß";
      return { name, grund };
    });
  }
  /** Für die Rückfrage beim Lernen: jetzt nutzbare Waffen mit Schaden und Mindestwerten, darunter die späteren. */
  function waffenTabelle(fert) {
    const daten = new Map((K.waffenListe[fert] || []).concat(K.weitereWaffen.filter((x) => x[0] === fert).map((x) => x.slice(1))).map((x) => [x[0], x]));
    const w = waffenDerFertigkeit(fert);
    if (!w.length) return null;
    const jetzt = w.filter((x) => !x.grund), spaeter = w.filter((x) => x.grund);
    return h("div", { class: "waffen-tabelle" },
      h("h4", {}, `Damit nutzbar (${jetzt.length} von ${w.length})`),
      jetzt.length ? h("table", { class: "kosten" },
        h("thead", {}, h("tr", {}, h("th", {}, "Waffe"), h("th", {}, "Schaden"), h("th", {}, "Mindestwerte"))),
        h("tbody", {}, jetzt.map((x) => { const d = daten.get(x.name) || []; return h("tr", {}, h("th", {}, x.name), h("td", { class: "schaden" }, d[2] || "–"), h("td", {}, d[1] || "keine")); })))
        : info("Mit den jetzigen Werten noch keine Waffe dieser Fertigkeit nutzbar."),
      spaeter.length ? h("small", { class: "spaeter" }, `Später: ${spaeter.map((x) => { const d = daten.get(x.name) || []; return `${x.name} ${d[2] || ""} (${x.grund})`; }).join(", ")}`) : null);
  }
  function waffenInhalt(fert) {
    const w = waffenDerFertigkeit(fert);
    if (!w.length) return null;
    const jetzt = w.filter((x) => !x.grund), spaeter = w.filter((x) => x.grund);
    return h("small", { class: "waffen-inhalt" },
      jetzt.length ? jetzt.map((x) => x.name).join(", ") : "jetzt keine nutzbar",
      spaeter.length ? h("span", { class: "spaeter" }, ` · später: ${spaeter.map((x) => `${x.name} (${x.grund})`).join(", ")}`) : null);
  }
  function waffenErlaubt(name) {
    if (K.nurZauberer.includes(name) && !istZauberer()) return "nur für Zauberer";
    if (istKlein() && K.kleineVerboten.fertigkeiten.includes(name)) return `für ${S.rasse === "Gnom" ? "Gnome" : "Halblinge"} nicht nutzbar`;
    return null;
  }
  function schrittWaffen() {
    const kl = klasse();
    if (!kl) return [info("Zuerst einen Abenteurertyp wählen.")];
    const rest = kl.waffenLE - verbraucht("Waffen");
    const extraGekauft = S.kaeufe.some((k) => k.topf === "Waffen" && k.extra);
    return [
      info("Waffenfertigkeiten beginnen mit +5, Schilde und Parierwaffen mit +1 (S. 40-41). Unter jeder Fertigkeit stehen ihre Waffen; was mit den jetzigen Werten noch nicht geht, steht unter „später“ mit dem fehlenden Mindestwert."),
      karte(null,
        h("div", { class: "topf-kopf" }, h("h3", {}, "Waffen"), h("span", { class: "topf-rest" + (rest < 0 ? " ueber" : rest === 0 ? " leer" : "") }, `${rest} von ${kl.waffenLE} LE frei`)),
        (() => {
          let versteckt = 0;
          const stufen = K.startWaffen.map(([stufe, le, ...namen]) => {
            const waehlbar = namen.filter((n) => { const ok = !waffenErlaubt(n) && !S.waffen.some((w) => w.name === n) && le <= rest; if (!ok) versteckt++; return ok; });
            return waehlbar.length ? h("div", { class: "waffenstufe" }, h("h4", {}, `${stufe}: ${le} LE`),
              h("div", { class: "optionen" }, waehlbar.map((n) => {
                const start = K.verteidigungsWaffen.includes(n) ? 1 : 5;
                return h("button", { type: "button", class: "option",
                  onclick: () => lernenBestaetigen(n, `+${start}`, `${le} LE`, () => { S.waffen.push({ name: n, wert: start, kosten: le, topf: "Waffen" }); neuZeichnen(); }, waffenTabelle(n), { lname: n, waffe: true }),
                }, h("span", {}, `${n}+${start}`), h("small", {}, `${le} LE`), waffenInhalt(n));
              }))) : null;
          });
          return [stufen.some(Boolean) ? stufen : info(rest > 0 ? "Mit den freien LE ist keine weitere Waffenfertigkeit lernbar." : "Alle Waffen-LE sind verteilt."),
            ausgeblendet(versteckt, "zu teuer, schon gewählt oder nicht nutzbar")];
        })(),
        h("div", { class: "extra" },
          h("small", {}, "Übrige LE: 1 LE darf für eine leichte oder normale Alltagsfertigkeit verwendet werden (S. 37): "),
          extraGekauft ? h("small", {}, "bereits genutzt.") :
            alltagAuswahl("Waffen", rest)),
        S.waffen.length ? h("ul", { class: "gekauft" }, S.waffen.map((w, i) => h("li", {},
          h("span", {}, `${w.name}+${w.wert}`), h("small", {}, `${w.kosten} LE`),
          h("button", { type: "button", class: "entfernen", onclick: () => { S.waffen.splice(i, 1); S.spezialwaffen = S.spezialwaffen.filter((s) => waffenZuSpez(s) !== w.name); neuZeichnen(); } }, "entfernen")))) : null,
        gekaufteListe("Waffen") ),
    ];
  }
  function pruefeWaffen() {
    const kl = klasse(); if (!kl) return [];
    const rest = kl.waffenLE - verbraucht("Waffen");
    if (rest < 0) return [fehler(`${-rest} LE zu viel für Waffen ausgegeben.`)];
    if (rest > 0) return [hinweis(`${rest} Waffen-LE noch nicht verwendet.`)];
    return [];
  }

  // ---------------------------------------------------------------- 9 Zauber
  function zauberTopf() { const kl = klasse(); return kl && kl.zauberLE ? kl.zauberLE : 0; }
  function zauberVerbraucht() { return summe(S.zauber.map((z) => z.le)); }
  function schrittZauber() {
    const kl = klasse();
    const rest = zauberTopf() - zauberVerbraucht();
    return [
      kl.typischerZauber ? karte("Typischer Zauber (kostenlos)",
        kl.typischerZauber.length > 1 ? h("div", { class: "wahl" }, kl.typischerZauber.map((z) => h("label", {}, h("input", { type: "radio", name: "tz", checked: (S.typischerZauber || kl.typischerZauber[0]) === z, onchange: () => { S.typischerZauber = z; neuZeichnen(); } }), " " + z)))
          : h("strong", {}, kl.typischerZauber[0])) : null,
      S.klasse === "Ma" ? karte("Spezialgebiet des Magiers (S. 37)",
        info("+2 auf EW:Zaubern für Sprüche dieser Gruppe. Später kostet das Lernen dort nur 30 EP je LE (S. 154)."),
        auswahl(S.magierSpezial || "", [["", "– wählen –"]].concat(K.magierSpezialgebiete.map((g) => [g, g])), (v) => (S.magierSpezial = v || null), "Spezialgebiet")) : null,
      karte(null,
        h("div", { class: "topf-kopf" }, h("h3", {}, `Zauber: ${kl.zauberGruppen.join(", ")}`), h("span", { class: "topf-rest" + (rest < 0 ? " ueber" : rest === 0 ? " leer" : "") }, `${rest} von ${zauberTopf()} LE frei`)),
        S.rasse === "Elf" ? info("Mit * markierte Zauber gehören zur Schwarzen Magie; Elfen dürfen sie nicht lernen.") : null,
        (() => {
          let versteckt = 0;
          const gruppen = kl.zauberGruppen.map((g) => {
            const daten = K.startZauber[g];
            const reihen = [1, 2].map((le) => (daten[le] || []).filter((z) => {
              const name = z.replace("*", "");
              const ok = !S.zauber.some((x) => x.name === name) && !(z.endsWith("*") && S.rasse === "Elf") && le <= rest;
              if (!ok) versteckt++;
              return ok;
            }).map((z) => [z, le])).filter((r) => r.length);
            // je Gruppe aufklappbar; ein Tipp auf einen Zauber zeigt Werte und Beschreibung, von dort wird gelernt
            const anzahl = reihen.reduce((n, r) => n + r.length, 0);
            return reihen.length ? h("details", { class: "waffenstufe zaubergruppe", open: kl.zauberGruppen.length <= 2 || S.zauberOffen === g ? true : null,
              ontoggle: (ev) => { if (ev.target.open) S.zauberOffen = g; } },
              h("summary", {}, h("strong", {}, g), h("small", {}, ` ${anzahl} Zauber`)),
              reihen.map((r) => h("div", { class: "optionen" }, r.map(([z, le]) => {
                const name = z.replace("*", ""), zi = zauberInfo(name, g);
                return h("button", { type: "button", class: "option",
                  onclick: () => zauberDetailFenster(name, g, { text: `Lernen (${le} LE)`, aktion: () => { S.zauber.push({ name, gruppe: g, le }); neuZeichnen(); } }) },
                  h("span", {}, z), h("small", {}, `${le} LE` + (zi ? ` · Stufe ${zi.stufe}` : "") + " · Details"));
              })))) : null;
          });
          return [gruppen.some(Boolean) ? gruppen : info(rest > 0 ? "Mit den freien LE ist kein weiterer Zauber lernbar." : "Alle Zauber-LE sind verteilt."),
            ausgeblendet(versteckt, "zu teuer, schon gewählt oder Schwarze Magie")];
        })(),
        S.zauber.length ? h("ul", { class: "gekauft" }, S.zauber.map((z, i) => h("li", {},
          h("span", {}, z.name), h("small", {}, `${z.gruppe} · ${z.le} LE`),
          h("button", { type: "button", class: "entfernen", onclick: () => { S.zauber.splice(i, 1); neuZeichnen(); } }, "entfernen")))) : null),
    ];
  }
  function pruefeZauber() {
    const f = [], rest = zauberTopf() - zauberVerbraucht();
    if (rest < 0) f.push(fehler(`${-rest} Zauber-LE zu viel ausgegeben.`));
    else if (rest > 0) f.push(hinweis(`${rest} Zauber-LE noch nicht verwendet.`));
    if (S.klasse === "Ma" && !S.magierSpezial) f.push(hinweis("Magier: Spezialgebiet noch nicht gewählt."));
    return f;
  }

  // ---------------------------------------------------------------- 10 Spezialisierung, Ausrüstung
  function waffenZuSpez(s) { return s.split("|")[0]; }
  function anforderungErfuellt(anf) {
    if (!anf) return true;
    return anf.split(",").every((t) => {
      const m = t.trim().match(/^(St|Gs|Gw)(\d+)$/);
      return !m || (S.eig[m[1]] || 0) >= +m[2];
    });
  }
  function schrittSpezial() {
    const kl = klasse();
    const teile = [];
    if (istKaempfer()) {
      const anzahl = S.klasse === "Kr" ? 3 : 1;
      const kandidaten = [];
      for (const w of S.waffen) {
        if (K.keineSpezialwaffe.includes(w.name)) continue;
        for (const [name, anf, schaden] of K.waffenListe[w.name] || []) {
          let grund = null;
          if (!anforderungErfuellt(anf)) grund = `${anf} nicht erreicht`;
          if (istKlein() && K.kleineVerboten.waffen.includes(name)) grund = "zu groß";
          kandidaten.push({ id: w.name + "|" + name, name, fert: w.name, anf, schaden, grund });
        }
      }
      teile.push(karte(`Spezialwaffe${anzahl > 1 ? "n (Krieger: 3)" : ""} (S. 37 mit Errata)`,
        info("+2 auf EW:Angriff mit dieser Waffe. Erlaubt sind Angriffswaffen aus gelernten Waffenfertigkeiten außer Ketten-, Stockwaffen, waffenlosem Kampf und Zauberstäben; St und Gs müssen reichen."),
        kandidaten.length ? h("div", { class: "optionen" }, kandidaten.map((k) => {
          const an = S.spezialwaffen.includes(k.id);
          return h("button", { type: "button", class: "option" + (an ? " gewaehlt" : ""), disabled: !an && (!!k.grund || S.spezialwaffen.length >= anzahl),
            onclick: () => { if (an) S.spezialwaffen = S.spezialwaffen.filter((x) => x !== k.id); else S.spezialwaffen.push(k.id); neuZeichnen(); } },
            h("span", {}, k.name), h("small", {}, `${k.fert} · ${k.anf || "keine Mindestwerte"} · ${k.schaden}${k.grund ? " · " + k.grund : ""}`));
        })) : info("Noch keine passende Waffenfertigkeit gelernt."),
        istKlein() ? info(`${S.rasse === "Gnom" ? "Gnome" : "Halblinge"} müssen ${K.kleineVerboten.zweihaendig.join(", ")} zweihändig führen (S. 37/44).`) : null));
    }
    // In Foundry mit Kompendium: Startausrüstung zuteilen und Einkauf mit Startgeld; sonst die Textkarte
    if (typeof opts.laden === "function") {
      teile.push(...einkaufTeile());
      // Spielleitung am PC: Besonderes aus dem Kompendium direkt auf den Bogen ziehen (kostet kein Startgeld)
      if (darfVergeben() && typeof opts.kompendium === "function") teile.push(ausruestungTextKarte(true));
    }
    else teile.push(ausruestungTextKarte());
    return teile;
  }
  // nurKompendium: Karte der Spielleitung neben dem Einkauf (Ziehen aus dem Kompendium, ohne Text und Startgeld)
  function ausruestungTextKarte(nurKompendium = false) {
    const kl = klasse();
    const frei = [];
    frei.push("Kleidung, Rucksack, Decke, Lederbeutel");
    frei.push(`${kl.freiWaffen} Waffe${kl.freiWaffen > 1 ? "n" : ""} nach Wahl (aus gelernten Waffenfertigkeiten, S. 42f), mit Behältnissen; bei Schusswaffen 30 Geschosse und Munitionsbehälter`);
    if (S.klasse === "Kr" || S.klasse === "Or") frei.push("Kettenrüstung");
    if (istZauberer()) frei.push("Zaubermaterial: für jeden gelernten Spruch 1×");
    if (S.klasse === "Ba") frei.push("magisches Instrument");
    const werkzeug = { "Erste Hilfe": "Salben, Heilkräuter, Verbände", "Fälschen": "Hilfsmittel und Werkzeuge zum Fälschen", Gaukeln: "Bälle, Reifen und Keulen zum Jonglieren",
      "Glücksspiel": "geladene Würfel oder gezinkte Karten", Musizieren: "ein Instrument nach Wahl", "Schlösser öffnen": "ein Satz Dietriche und Nachschlüssel" };
    for (const f of alleFertigkeiten()) if (werkzeug[f.name]) frei.push(`${f.name}: ${werkzeug[f.name]}`);
    // In Foundry: Ausrüstungskompendium öffnen; die Karte nimmt Gegenstände, Waffen und Rüstungen per Ziehen an
    const kompendium = typeof opts.kompendium === "function";
    const vorhanden = typeof opts.gegenstaende === "function" ? opts.gegenstaende() : [];
    const ausruestungKarte = karte(nurKompendium ? "Aus dem Kompendium (Spielleitung)" : "Ausrüstung (S. 46)",
      nurKompendium ? null : h("ul", {}, [...new Set(frei)].map((x) => h("li", {}, x))),
      nurKompendium ? null : info("Dazu 80 GS Startgeld für weitere Einkäufe (Preislisten S. 197ff)."),
      kompendium ? h("div", { class: "knopfreihe" },
        h("button", { type: "button", class: "kompendium-knopf", onclick: () => opts.kompendium("gegenstaende") }, "Kompendium: Ausrüstung"),
        h("button", { type: "button", onclick: () => opts.kompendium("waffen") }, "Kompendium: Waffen"),
        h("button", { type: "button", onclick: () => opts.kompendium("ruestungen") }, "Kompendium: Rüstungen")) : null,
      kompendium ? info("Einträge aus dem Kompendium auf diesen Kasten ziehen; sie kommen direkt auf den Bogen. Gegenstände, die schon da sind, erhöhen die Anzahl.") : null,
      vorhanden.length ? h("div", { class: "auf-dem-bogen" }, h("strong", {}, "Schon auf dem Bogen: "), vorhanden.join(", ")) : null,
      nurKompendium ? null : feld("Gewählte Waffen und weitere Einkäufe (für den Bogen)", h("textarea", { rows: 5, oninput: (ev) => { S.ausruestung = ev.target.value; speichern(); } }, S.ausruestung)));
    if (kompendium) {
      ausruestungKarte.classList.add("cmt-ablage");
      ausruestungKarte.addEventListener("dragover", (ev) => { ev.preventDefault(); ausruestungKarte.classList.add("cmt-ablage-aktiv"); });
      ausruestungKarte.addEventListener("dragleave", (ev) => { if (!ausruestungKarte.contains(ev.relatedTarget)) ausruestungKarte.classList.remove("cmt-ablage-aktiv"); });
      ausruestungKarte.addEventListener("drop", () => ausruestungKarte.classList.remove("cmt-ablage-aktiv"));
    }
    return ausruestungKarte;
  }
  // ---------------------------------------------------------------- Startausrüstung und Einkauf (Kodex S. 46)
  // Ablauf: erst die freien Waffen wählen (aus gelernten Waffenfertigkeiten), dann gibt es Rüstung und
  // Grundausstattung dazu, dann Einkauf mit dem Startgeld aus dem Kompendium (opts.laden). Solange der
  // Einkauf offen ist, gleicht Foundry die Gegenstände ab; „Einkauf abschließen“ bucht das Restgold ins
  // Konto, danach gehören die Gegenstände dem Bogen und das Werkzeug fasst sie nicht mehr an.
  const STARTGELD = 80;
  // nur während der Erschaffung: Charaktere mit Buchungen im Protokoll (Lernen, Gold, EP) sind darüber hinaus,
  // sonst bekämen bestehende Charaktere nachträglich Startgeld
  const einkaufLaeuft = () => typeof opts.laden === "function" && !!klasse() && !S.spiel.startgeldGebucht && !(S.spiel.protokoll || []).length;
  // Kategorien des Ladens: keine Tiere, Transportmittel und Lebensmittel (Vorgabe der Spielleitung)
  const LADEN_KATEGORIEN = ["Waffen", "Rüstungen", "Ausrüstung", "Kleidung", "Waffenzubehör", "Rüstungszubehör", "Zaubermittel"];
  // Auswahl im Zustand (S.einkauf); ob das Startgeld gebucht ist, steht im Spielstand (S.spiel.startgeldGebucht),
  // damit „Rückgängig“ im Protokoll den Abschluss samt Gold zurücknimmt
  function einkauf() {
    const e = S.einkauf || (S.einkauf = {});
    if (!Array.isArray(e.freiWaffen)) e.freiWaffen = [];
    if (!Array.isArray(e.kauf)) e.kauf = [];
    return e;
  }
  function freieWaffenKandidaten() {
    const liste = [];
    const gelernt = S.waffen.map((w) => w.name).concat(S.spiel.neu.filter((n) => n.waffe).map((n) => n.name));
    for (const fert of [...new Set(gelernt)]) {
      const waffen = (K.waffenListe[fert] || []).concat(K.weitereWaffen.filter((x) => x[0] === fert).map((x) => x.slice(1)));
      for (const [name, anf, schaden, preis] of waffen) {
        let grund = null;
        if (!anforderungErfuellt(anf)) grund = `${anf} nicht erreicht`;
        if (istKlein() && K.kleineVerboten.waffen.includes(name)) grund = "zu groß";
        liste.push({ fert, name, anf, schaden, preis, grund });
      }
    }
    return liste;
  }
  function grundausstattung() {
    const kl = klasse(), teile = [];
    const g = (name, such, kat = "gegenstaende") => teile.push({ name, such: such || [name], kat });
    g("Kleidung");
    g("Lederrucksack für 25 kg");
    g("warme Decke");
    g("Lederbeutel für 20 Münzen");
    if (S.klasse === "Kr" || S.klasse === "Or") teile.push({ name: "Kettenrüstung", such: ["Kettenrüstung"], kat: "ruestungen", getragen: true });
    if (istZauberer()) g("Zaubermaterial (je gelerntem Spruch 1×)");
    if (S.klasse === "Ba") g("magisches Instrument");
    const werkzeug = { "Erste Hilfe": "Salben, Heilkräuter, Verbände", "Fälschen": "Werkzeug zum Fälschen", Gaukeln: "Jonglierbälle, Reifen und Keulen",
      "Glücksspiel": "geladene Würfel oder gezinkte Karten", Musizieren: "Musikinstrument nach Wahl", "Schlösser öffnen": "Dietriche und Nachschlüssel" };
    for (const f of alleFertigkeiten()) if (werkzeug[f.name]) g(werkzeug[f.name]);
    return { teile, kl };
  }
  const einkaufSumme = () => summe(einkauf().kauf.map((k) => k.preis * k.anzahl));
  const einkaufRest = () => Math.round((STARTGELD - einkaufSumme()) * 100) / 100;
  const geld = (gs) => { const ks = Math.round(gs * 100); const g = fl(ks / 100), ss = fl((ks % 100) / 10), k = ks % 10; return [g ? `${fmt(g)} GS` : null, ss ? `${ss} SS` : null, k ? `${k} KS` : null].filter(Boolean).join(" ") || "0 GS"; };
  function einkaufAbschliessen() {
    if (S.spiel.startgeldGebucht) return;
    const rest = einkaufRest();
    buchen(`Startausrüstung abgeschlossen: ${geld(STARTGELD - rest)} ausgegeben, ${geld(rest)} Startgeld übrig`, (sp) => {
      sp.gold = Math.round((sp.gold + rest) * 100) / 100; sp.startgeldGebucht = true;
    });
  }
  /** Für Foundry: Gegenstände der Startausrüstung (freie Waffen, Grundausstattung, Einkäufe). */
  function ausstattungListe() {
    if (!klasse()) return [];
    const e = einkauf(), liste = [];
    const zaehl = new Map();
    const dazu = (eintrag) => {
      const k = `${eintrag.kat}:${eintrag.name}`;
      if (zaehl.has(k)) { zaehl.get(k).anzahl += eintrag.anzahl || 1; return; }
      const x = Object.assign({ anzahl: 1 }, eintrag, { schluessel: "A:" + k });
      zaehl.set(k, x); liste.push(x);
    };
    for (const w of e.freiWaffen) dazu({ kat: "waffen", name: w.name, such: [`${w.name} (${w.fert})`, w.name], anzahl: w.anzahl || 1 });
    if (summe(e.freiWaffen.map((w) => w.anzahl || 1)) >= freieWaffenZiel()) for (const t of grundausstattung().teile) dazu(t);
    for (const k of e.kauf) dazu({ kat: k.kat, name: k.name, such: [k.name], anzahl: k.anzahl });
    return liste;
  }
  function freieWaffenZiel() {
    const kl = klasse();
    const moeglich = freieWaffenKandidaten().filter((k) => !k.grund).length;
    return Math.min(kl ? kl.freiWaffen : 0, moeglich ? kl.freiWaffen : 0);
  }
  function einkaufTeile() {
    const e = einkauf(), kl = klasse();
    if (!einkaufLaeuft() && !S.spiel.startgeldGebucht) return [karte("Startausrüstung", info("Dieser Charakter ist schon im Spiel (Buchungen im Protokoll). Startausrüstung und Startgeld gibt es nur bei der Erschaffung; Ausrüstung kommt jetzt über das Kompendium auf den Bogen."))];
    const fertig = !einkaufLaeuft();
    const ziel = freieWaffenZiel();
    const gewaehlt = summe(e.freiWaffen.map((w) => w.anzahl || 1));
    const teile = [];
    // 1. freie Waffen
    const kandidaten = freieWaffenKandidaten();
    teile.push(karte(`1. Freie Waffen (${gewaehlt} von ${kl.freiWaffen})`,
      info(`${kl.name}: ${kl.freiWaffen} Waffe${kl.freiWaffen > 1 ? "n" : ""} nach Wahl aus den gelernten Waffenfertigkeiten (Kodex S. 46), mit Scheide oder Köcher; bei Schusswaffen 30 Geschosse.${ziel ? "" : " Mit den gelernten Waffenfertigkeiten ist keine Waffe wählbar."}`),
      kandidaten.length ? h("div", { class: "optionen einkauf-waffen" }, kandidaten.map((k) => {
        const eintrag = e.freiWaffen.find((w) => w.name === k.name && w.fert === k.fert);
        const n = eintrag ? eintrag.anzahl || 1 : 0;
        return h("div", { class: "einkauf-zeile" + (n ? " gewaehlt" : "") },
          h("span", { class: "einkauf-name" }, h("strong", {}, k.name), h("small", {}, `${k.fert} · ${k.schaden}${k.anf ? " · " + k.anf : ""}${k.grund ? " · " + k.grund : ""}`)),
          h("span", { class: "einkauf-menge" },
            h("button", { type: "button", class: "mini", disabled: fertig || !n, "aria-label": `${k.name} weniger`, onclick: () => { if (eintrag.anzahl > 1) eintrag.anzahl--; else e.freiWaffen.splice(e.freiWaffen.indexOf(eintrag), 1); neuZeichnen(); } }, "−"),
            h("span", { class: "einkauf-zahl" }, n),
            h("button", { type: "button", class: "mini", disabled: fertig || !!k.grund || gewaehlt >= kl.freiWaffen, "aria-label": `${k.name} wählen`, onclick: () => { if (eintrag) eintrag.anzahl = (eintrag.anzahl || 1) + 1; else e.freiWaffen.push({ fert: k.fert, name: k.name, anzahl: 1 }); neuZeichnen(); } }, "+")));
      })) : info("Noch keine Waffenfertigkeit gelernt (Schritt Waffenfertigkeiten).")));
    if (gewaehlt < ziel) {
      teile.push(karte("2. Ausrüstung", info(`Erst ${ziel - gewaehlt} weitere freie Waffe${ziel - gewaehlt > 1 ? "n" : ""} wählen, dann gibt es Rüstung, Grundausstattung und den Einkauf.`)));
      return teile;
    }
    // 2. Startausrüstung (automatisch)
    const g = grundausstattung();
    teile.push(karte("2. Startausrüstung (automatisch)",
      h("ul", {}, g.teile.map((t) => h("li", {}, t.name + (t.kat === "ruestungen" ? " (angelegt)" : "")))),
      info("Kommt so auf den Bogen. Werkzeug für Fertigkeiten und Zaubermaterial stehen als einfache Gegenstände da; die Spielleitung kann sie genauer benennen.")));
    // 3. Einkauf
    const rest = einkaufRest();
    const ware = (opts.laden() || []).filter((x) => LADEN_KATEGORIEN.includes(x.kategorie) && x.preis > 0);
    const kats = LADEN_KATEGORIEN.filter((k) => ware.some((x) => x.kategorie === k));
    if (!kats.includes(S.ladenKat)) S.ladenKat = kats[0];
    const such = (S.ladenSuche || "").trim().toLowerCase();
    const angebot = ware.filter((x) => (such ? x.name.toLowerCase().includes(such) : x.kategorie === S.ladenKat)).sort((a, b) => a.name.localeCompare(b.name, "de"));
    const sperrgrund = (x) => {
      if (x.kat === "waffen") {
        if (x.anf && !anforderungErfuellt(x.anf)) return `${x.anf} nicht erreicht`;
        if (istKlein() && x.kleineVerboten) return "zu groß";
      }
      return null;
    };
    // Spieler sehen nur, was ihr Charakter verwenden kann (wie im Kompendium-Browser); die Spielleitung sieht alles, gesperrt
    const sichtbar = darfVergeben() ? angebot : angebot.filter((x) => !sperrgrund(x));
    const kaufen = (x) => {
      const vorh = e.kauf.find((k) => k.kat === x.kat && k.name === x.name);
      if (vorh) vorh.anzahl++; else e.kauf.push({ kat: x.kat, name: x.name, preis: x.preis, anzahl: 1 });
      neuZeichnen();
    };
    teile.push(karte(null,
      h("div", { class: "topf-kopf" }, h("h3", {}, "3. Einkauf mit Startgeld"), h("span", { class: "topf-rest" + (rest < 0 ? " ueber" : rest === 0 ? " leer" : "") }, `${geld(rest)} von ${STARTGELD} GS übrig`)),
      fertig ? info(S.spiel.startgeldGebucht ? "Der Einkauf ist abgeschlossen; das Restgold steht im Konto." : "Dieser Charakter ist schon im Spiel (Buchungen im Protokoll); Startgeld gibt es nicht mehr.") : [
        h("div", { class: "inline filter laden-filter" },
          h("select", { "aria-label": "Kategorie", onchange: (ev) => { S.ladenKat = ev.target.value; S.ladenSuche = ""; neuZeichnen(); } }, kats.map((k) => h("option", { value: k, selected: k === S.ladenKat }, k))),
          h("input", { type: "search", placeholder: "Suchen", value: S.ladenSuche || "", oninput: (ev) => { S.ladenSuche = ev.target.value; const pos = ev.target.selectionStart; neuZeichnen(); const f = wurzel.querySelector(".laden-filter input"); if (f) { f.focus(); f.setSelectionRange(pos, pos); } } })),
        h("div", { class: "laden-liste" }, sichtbar.map((x) => {
          const grund = sperrgrund(x), zuTeuer = x.preis > rest;
          return h("div", { class: "einkauf-zeile" + (grund ? " gesperrt" : "") },
            h("span", { class: "einkauf-name" }, h("strong", {}, x.name), h("small", {}, [x.preisText || geld(x.preis), x.gewicht ? `${String(x.gewicht).replace(".", ",")} kg` : null, x.schaden, x.anf, grund].filter(Boolean).join(" · "))),
            h("button", { type: "button", class: "mini", disabled: !!grund || zuTeuer, title: zuTeuer ? "Startgeld reicht nicht" : null, "aria-label": `${x.name} kaufen`, onclick: () => kaufen(x) }, "+"));
        }), sichtbar.length ? null : info("Nichts gefunden.")),
      ],
      e.kauf.length ? [h("h4", {}, "Gekauft"), h("div", { class: "laden-liste" }, e.kauf.map((k) => h("div", { class: "einkauf-zeile gewaehlt" },
        h("span", { class: "einkauf-name" }, h("strong", {}, k.name), h("small", {}, `${k.anzahl} × ${geld(k.preis)} = ${geld(k.preis * k.anzahl)}`)),
        fertig ? null : h("span", { class: "einkauf-menge" },
          h("button", { type: "button", class: "mini", "aria-label": `${k.name} weniger`, onclick: () => { if (k.anzahl > 1) k.anzahl--; else e.kauf.splice(e.kauf.indexOf(k), 1); neuZeichnen(); } }, "−"),
          h("span", { class: "einkauf-zahl" }, k.anzahl),
          h("button", { type: "button", class: "mini", disabled: k.preis > rest, "aria-label": `${k.name} mehr`, onclick: () => { k.anzahl++; neuZeichnen(); } }, "+")))))] : null,
      fertig ? null : h("div", { class: "knopfreihe" }, h("button", { type: "button", onclick: () => frage("Einkauf abschließen?", `${geld(rest)} Startgeld gehen ins Konto. Danach ändert sich die Startausrüstung nicht mehr über dieses Fenster.`, "Abschließen", einkaufAbschliessen) }, "Einkauf abschließen"))));
    return teile;
  }
  function pruefeSpezial() {
    const m = [];
    if (istKaempfer()) {
      const n = S.klasse === "Kr" ? 3 : 1;
      if (S.spezialwaffen.length < n) m.push(hinweis(`Noch ${n - S.spezialwaffen.length} Spezialwaffe(n) offen.`));
    }
    if (einkaufLaeuft()) {
      const offen = freieWaffenZiel() - summe(einkauf().freiWaffen.map((w) => w.anzahl || 1));
      if (offen > 0) m.push(hinweis(`Noch ${offen} freie Waffe${offen > 1 ? "n" : ""} wählen.`));
      if (einkaufRest() < 0) m.push(fehler("Die Einkäufe kosten mehr als das Startgeld."));
    }
    return m;
  }

  // ---------------------------------------------------------------- 11 Ende: Bogen + Lerntabelle
  function aktuellerWert(schluessel, start) {
    const v = S.spiel.werte[schluessel];
    return v === undefined || v === null ? start : v;
  }
  function schrittEnde() {
    const r = berechne(), kl = klasse();
    if (!kl) return [info("Zuerst einen Abenteurertyp wählen.")];
    const offene = sichtbar().slice(0, -1).flatMap((s) => s.pruefen().filter((x) => x.art === "fehler").map((x) => `${s.titel}: ${x.text}`));
    return [
      offene.length ? h("div", { class: "warnung nicht-drucken" }, h("strong", {}, "Noch offen:"), h("ul", {}, offene.map((t) => h("li", {}, t)))) : null,
      FOUNDRY ? null : sendenKarte(offene),
      sperren().abschliessen && typeof opts.abschliessen === "function" ? karte("Fertig?",
        info("Wenn Fertigkeiten, Waffen, Zauber und Ausrüstung stehen, gibst du die Erschaffung an die Spielleitung zurück. Danach ändert nur noch sie etwas."),
        h("div", { class: "knopfreihe" }, h("button", { type: "button", class: "haupt", onclick: () => frage("Erschaffung abschließen?", (offene.length ? `Noch offen: ${offene.join("; ")}. Trotzdem an die Spielleitung zurückgeben?` : "Die Erschaffung geht an die Spielleitung zurück.") + (einkaufLaeuft() ? ` Der Einkauf wird abgeschlossen, ${geld(einkaufRest())} Startgeld gehen ins Konto.` : ""), "Ja, abschließen", () => { if (einkaufLaeuft()) einkaufAbschliessen(); opts.abschliessen(); }) }, sperren().abschliessen))) : null,
      h("div", { class: "knopfreihe nicht-drucken" },
        h("button", { type: "button", class: TISCH ? null : "haupt", onclick: drucken }, "Drucken / als PDF speichern"),
        FOUNDRY ? null : h("button", { type: "button", onclick: () => exportieren(false) }, "Als Datei speichern"),
        TISCH ? null : h("button", { type: "button", onclick: () => { S.ansicht = "konto"; neuZeichnen(); nachOben(); } }, "Zum Lernen und Steigern")),
      bogen(r, kl),
      TISCH ? h("details", { class: "volle-lerntabelle" }, h("summary", {}, "Lerntabelle (zum Nachschlagen)"), lerntabelle(kl)) : lerntabelle(kl),
    ];
  }
  // ---------------------------------------------------------------- An die Spielleitung schicken
  // Nachricht = lesbare Zusammenfassung (zum Eintragen von Hand) + Charakter-Code (Import in Foundry:
  // Akteure › „Charakter-Code importieren“). Geteilt über das Teilen-Menü des Handys (WhatsApp, Signal,
  // Mail …), als WhatsApp-Link oder über die Zwischenablage.
  function zusammenfassungText() {
    const a = auswertung(), e = a.eigenschaften;
    const zeilen = [];
    const kopf = (t) => zeilen.push("", `*${t}*`);
    zeilen.push(`*${a.name || "Neuer Abenteurer"}*${a.spieler ? ` (${a.spieler})` : ""}`);
    zeilen.push([a.rasse, a.typName, a.spezialisierung ? `Spezialgebiet ${a.spezialisierung}` : null, a.geschlecht === "w" ? "weiblich" : a.geschlecht === "m" ? "männlich" : null].filter(Boolean).join(" · "));
    kopf("Eigenschaften");
    zeilen.push(["St", "Gs", "Gw", "Ko", "In", "Zt"].map((k) => `${k} ${e[k] ?? "–"}`).join(" · "));
    zeilen.push(["pA", "Wk", "Au"].map((k) => `${k} ${e[k] ?? "–"}`).join(" · "));
    zeilen.push(`LP ${a.lp ?? "–"} · AP ${a.ap ?? "–"} · B ${a.b ?? "–"} · SG ${a.sg ?? "–"}`);
    const persoenlich = [a.stand ? `Stand ${a.stand}` : null, a.heimat ? `Heimat ${a.heimat}` : null, a.glaube ? `Glaube ${a.glaube}` : null,
      a.groesse ? `${a.groesse} cm` : null, a.gewicht ? `${a.gewicht} kg` : null, a.gestalt, a.hand].filter(Boolean);
    if (persoenlich.length) zeilen.push(persoenlich.join(" · "));
    if (a.faehigkeiten && a.faehigkeiten.length) zeilen.push("Besonderes: " + a.faehigkeiten.map((f) => `${f.name} ${vz(f.wert)}`).join(", "));
    kopf("Fertigkeiten");
    for (const f of a.fertigkeiten) zeilen.push(`${f.name}${f.spez ? ` (${f.spez})` : ""} ${vz(f.wert)}${f.le ? ` (${f.le})` : ""}`);
    if (a.waffen.length) { kopf("Waffenfertigkeiten"); for (const w of a.waffen) zeilen.push(`${w.name} ${vz(w.wert)}`); }
    if (a.spezialwaffen.length) zeilen.push("Spezialwaffe: " + a.spezialwaffen.map((x) => `${x.name} (${x.fertigkeit})`).join(", "));
    if (a.zauber.length) { kopf("Zauber"); for (const z of a.zauber) zeilen.push(`${z.name}${z.gruppe ? ` (${z.gruppe}${z.stufe ? `, Stufe ${z.stufe}` : ""})` : ""}`); }
    if (a.ausruestung) { kopf("Ausrüstung"); zeilen.push(a.ausruestung); }
    const wuerfe = S.wurfProtokoll || [];
    zeilen.push("", wuerfe.length ? `Digital gewürfelt: ${wuerfe.length}× (Liste im Code)` : "Gewürfelt am Tisch (Ergebnisse eingetragen)");
    if (S.neuanfaenge) zeilen.push(`Neuanfänge beim Würfeln: ${S.neuanfaenge}`);
    return zeilen.join("\n");
  }
  async function nachrichtErzeugen() {
    const zustand = JSON.parse(JSON.stringify(S));
    delete zustand.ansicht; delete zustand.besucht;
    const code = await codeErzeugen(zustand);
    return `${zusammenfassungText()}\n\n_Import in Foundry: Akteure › „Charakter-Code importieren“, ganze Nachricht einfügen._\n\`\`\`${code}\`\`\``;
  }
  function sendenKarte(offene) {
    const status = h("p", { class: "senden-status", "aria-live": "polite" });
    const melde = (t) => { status.textContent = t; };
    const kopieren = async (text) => {
      try { await navigator.clipboard.writeText(text); return true; } catch (e) {
        const ta = h("textarea", { class: "versteckt" }, text); document.body.append(ta); ta.select();
        let ok = false; try { ok = document.execCommand("copy"); } catch (e2) { ok = false; } ta.remove(); return ok;
      }
    };
    const teilen = async () => {
      const text = await nachrichtErzeugen();
      if (navigator.share) {
        try { await navigator.share({ title: `Midgard: ${S.name || "Charakter"}`, text }); melde("Geteilt. Die Spielleitung fügt die ganze Nachricht in Foundry ein."); return; }
        catch (e) { if (e && e.name === "AbortError") return; }
      }
      melde((await kopieren(text)) ? "Teilen geht hier nicht: Nachricht in die Zwischenablage kopiert, jetzt in WhatsApp einfügen." : "Teilen und Kopieren gehen hier nicht. Bitte „Nachricht anzeigen“ nutzen.");
    };
    const whatsapp = async () => {
      const text = await nachrichtErzeugen();
      window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank");
    };
    const anzeigen = async () => {
      const text = await nachrichtErzeugen();
      fenster("Nachricht an die Spielleitung", (zu) => [
        h("p", {}, "Alles markieren, kopieren und per WhatsApp schicken. Der Teil zwischen ``` ist der Charakter-Code."),
        h("textarea", { rows: 10, readonly: true, class: "senden-text" }, text),
        h("div", { class: "knopfreihe" },
          h("button", { type: "button", class: "haupt", onclick: async (ev) => { ev.target.textContent = (await kopieren(text)) ? "Kopiert" : "Bitte von Hand markieren"; } }, "Kopieren"),
          h("button", { type: "button", onclick: zu }, "Schließen"))], { breit: true });
    };
    return karte("An die Spielleitung schicken",
      info("Schickt die Werte als Nachricht, zum Beispiel per WhatsApp. Oben steht alles lesbar zum Eintragen von Hand, unten der Charakter-Code: In Foundry unter Akteure › „Charakter-Code importieren“ die ganze Nachricht einfügen, dann steht der Charakter fertig da."),
      offene.length ? h("p", { class: "fehlt" }, "Es ist noch nicht alles ausgefüllt (siehe oben). Schicken geht trotzdem, die Spielleitung kann den Rest in Foundry ergänzen.") : null,
      h("div", { class: "knopfreihe senden-knoepfe" },
        h("button", { type: "button", class: "haupt", onclick: teilen }, "Teilen …"),
        h("button", { type: "button", onclick: whatsapp }, "WhatsApp"),
        h("button", { type: "button", onclick: anzeigen }, "Nachricht anzeigen")),
      status);
  }

  function bogen(r, kl) {
    const st = stand();
    const zeile = (a, b) => h("tr", {}, h("th", {}, a), h("td", {}, b ?? "–"));
    const eigTab = h("table", { class: "werte" },
      h("thead", {}, h("tr", {}, h("th", {}, "Eigenschaft"), h("th", {}, "Wert"), h("th", {}, "Bonus"))),
      h("tbody", {}, ["St", "Gs", "Gw", "Ko", "In", "Zt", "pA", "Wk", "Au"].map((e) =>
        h("tr", {}, h("th", {}, `${K.eigenschaftNamen[e]} (${e})`), h("td", {}, wert(e) ?? "–"), h("td", {}, e === "Au" ? "" : vz(bonus(wert(e))))))));
    const grad = aktGrad();
    const abw = abTabelle(K.abwehrResistenz, grad), zau = abTabelle(K.zaubernGrad, grad);
    const zaubernWert = kannZaubern() ? `+${zau}` : "+(3) ungelernt";
    const ap = r.AP === null ? null : r.AP + S.spiel.apPlus;
    const sg = r.SG + fl(grad / 2);
    const kampf = h("table", { class: "werte" }, h("tbody", {},
      zeile("Lebenspunkte (LP)", r.LP), zeile("Ausdauerpunkte (AP)", ap), zeile("Bewegungsweite (B)", r.B),
      zeile("Grad / Erfahrungsschatz", `${grad} / ${fmt(S.spiel.es)} ES`), zeile("Schicksalsgunst (SG)", sg + (S.rasse === "Gnom" ? " (Gnome: +1 GP je Sitzung)" : "")),
      zeile("Ausdauerbonus (AusB)", vz(r.AusB)), zeile("Schadensbonus (SchB)", vz(r.SchB)),
      zeile("Angriffsbonus (AnB)", vz(r.AnB)), zeile("Abwehrbonus (AbB)", vz(r.AbB)), zeile("Zauberbonus (ZauB)", vz(r.ZauB)),
      zeile("Resistenzbonus Geist / Körper", `${vz(r.ResG)} / ${vz(r.ResK)}`),
      zeile("Abwehr", `+${abw} (mit AbB: ${vz(abw + (r.AbB || 0))})`),
      zeile("Resistenz Geist / Körper", `+${abw} / +${abw} (mit ResB: ${vz(abw + (r.ResG || 0))} / ${vz(abw + (r.ResK || 0))})`),
      zeile("Zaubern", kannZaubern() ? `+${zau} (mit ZauB: ${vz(zau + (r.ZauB || 0))})` : zaubernWert),
      zeile("Raufen", vz(r.Raufen)), zeile("Trinken", vz(r.Trinken)), zeile("Wahrnehmung", vz(r.Wahrnehmung)),
      r.faehigkeiten.length ? zeile("Besondere Fähigkeiten", r.faehigkeiten.map((f) => f.name + vz(f.wert)).join(", ")) : null));
    const fert = alleFertigkeiten().map((f) => ({ ...f, schluessel: "F:" + f.name + "|" + (f.spez || "") }))
      .concat(S.spiel.neu.filter((n) => !n.waffe && !n.zauber).map((n) => ({ ...n, schluessel: "F:" + n.name + "|" + (n.spez || ""), quelle: "später gelernt" })));
    const ppKeys = new Set(gelernteListe().map((g) => g.key));   // PP nur für Fertigkeiten mit Lerndaten
    const fertTab = h("table", { class: "werte fert-tab" },
      h("thead", {}, h("tr", {}, h("th", {}, "Fertigkeit"), h("th", { class: "z" }, "Wert"), h("th", { class: "z" }, "Bonus"), h("th", { class: "z" }, "PP"), h("th", { class: "nicht-drucken" }, "Herkunft"))),
      h("tbody", {}, fert.map((f) => {
        const b = bonus(wert(f.le));
        return h("tr", {},
          h("th", {}, f.name + (f.spez ? ` (${f.spez})` : "")),
          h("td", { class: "z" }, wertEingabe(f.schluessel, f.wert)),
          h("td", { class: "z" }, `${vz(b)} ${f.le}`),
          h("td", { class: "z" }, ppKeys.has(f.schluessel) ? ppEingabe(f.schluessel, f.name + (f.spez ? ` (${f.spez})` : "")) : "–"),
          h("td", { class: "nicht-drucken klein herkunft" }, f.quelle === "alle" ? "alle Abenteurer" : f.quelle === "typisch" ? "typisch" : f.quelle));
      })));
    const waffen = S.waffen.map((w) => ({ ...w, schluessel: "W:" + w.name })).concat(S.spiel.neu.filter((n) => n.waffe).map((n) => ({ ...n, schluessel: "W:" + n.name })));
    const waffTab = h("table", { class: "werte fert-tab" },
      h("thead", {}, h("tr", {}, h("th", {}, "Waffenfertigkeit"), h("th", { class: "z" }, "Wert"), h("th", { class: "z" }, "mit AnB"), h("th", { class: "z" }, "PP"))),
      h("tbody", {}, waffen.map((w) => {
        const vert = K.verteidigungsWaffen.includes(w.name);
        const akt = aktuellerWert(w.schluessel, w.wert);
        return h("tr", {}, h("th", {}, w.name), h("td", { class: "z" }, wertEingabe(w.schluessel, w.wert)), h("td", { class: "z" }, vert ? "Abwehr" : vz(akt + (r.AnB || 0))),
          h("td", { class: "z" }, ppKeys.has(w.schluessel) ? ppEingabe(w.schluessel, w.name) : "–"));
      })));
    const spezTab = S.spezialwaffen.length ? h("p", {}, h("strong", {}, "Spezialwaffe(n): "), S.spezialwaffen.map((s) => {
      const [fertName, name] = s.split("|");
      const daten = (K.waffenListe[fertName] || []).find((x) => x[0] === name);
      return `${name} (${fertName}, Schaden ${daten ? daten[2] : "?"}, +2 auf EW:Angriff)`;
    }).join("; ")) : null;
    const zauberListe = kannZaubern() ? h("div", {},
      h("h3", {}, "Zauber"),
      h("ul", { class: "spalten" }, bekannteZauber().map((z) => h("li", {}, z.name + (z.gruppe ? ` (${z.gruppe}${z.stufe ? ", Stufe " + z.stufe : ""})` : z.quelle === "typisch" ? " (typisch)" : "")))),
      S.magierSpezial ? h("p", {}, `Spezialgebiet: ${S.magierSpezial} (+2 auf EW:Zaubern)`) : null) : null;
    const ungelernt = K.ungelernt.map(([n, w]) => [n, (K.ungelerntRasse[S.rasse] || {})[n] ?? w])
      .filter(([n]) => !fert.some((f) => f.name === n));
    return h("section", { class: "bogen" },
      h("h2", {}, "Charakterbogen"),
      h("div", { class: "kopfdaten" },
        [["Name", S.name], ["Spieler/in", S.spieler], ["Typ", kl.name], ["Rasse", S.rasse], ["Grad", String(grad)],
          ["Stand", st ? st.name : ""], ["Heimat", S.heimat], ["Glaube", S.glaube], ["Alter", S.alter],
          ["Gestalt", `${["Gnom", "Halbling", "Zwerg"].includes(S.rasse) ? "klein" : S.gestaltGroesse}, ${S.gestaltFigur}`],
          ["Größe / Gewicht", S.groesse ? `${S.groesse} cm / ${S.gewicht ?? "?"} kg` : ""], ["Händigkeit", haendigkeit() || ""],
          ["Erfahrungsschatz (ES)", darfVergeben() ? kontoEingabe("es", "ES") : fmt(S.spiel.es)],
          ["EP verfügbar", darfVergeben() ? kontoEingabe("ep", "EP") : fmt(S.spiel.ep)], ["Gold", fmt(S.spiel.gold) + " GS"]]
          .map(([a, b]) => h("div", {}, h("small", {}, a), b instanceof Node ? b : h("strong", {}, b || "–")))),
      h("div", { class: "bogen-raster" },
        h("div", {}, h("h3", {}, "Eigenschaften"), eigTab, h("h3", {}, "Kampf- und Grundwerte"), kampf),
        h("div", {}, h("h3", {}, "Fertigkeiten"), fertTab, h("h3", {}, "Waffenfertigkeiten"), waffTab, spezTab, zauberListe)),
      h("h3", {}, "Ungelernte Fertigkeiten (Kodex S. 44, ohne Leiteigenschaftsbonus)"),
      h("p", { class: "klein" }, ungelernt.map(([n, w]) => `${n}+(${w})`).join(", ") + ". Alle anderen Fertigkeiten ungelernt +(0); Musizieren, Schreiben, Sprache und Lesen von Zauberschrift gar nicht."),
      S.ausruestung ? h("div", {}, h("h3", {}, "Ausrüstung"), h("p", { class: "vorformatiert" }, S.ausruestung)) : null,
      h("div", { class: "nicht-drucken spaeter" },
        info(darfVergeben() ? "Steigern und Lernen mit EP, Praxispunkten und Gold läuft über den Bereich „Lernen“ in der Seitenleiste und wird dort protokolliert. Die Wertfelder oben sind nur für Korrekturen der Spielleitung gedacht."
          : "Werte steigen nur durch Lernen mit EP, Praxispunkten und Gold über den Bereich „Lernen“ in der Seitenleiste.")));
  }
  // Korrekturen der Spielleitung: als Buchung mit Rückgängig, damit sie im Protokoll nachvollziehbar sind
  function kontoEingabe(art, name) {
    const alt = S.spiel[art] || 0;
    return h("span", { class: "wert-eingabe" }, h("span", { class: "nur-drucken" }, fmt(alt)),
      h("input", { type: "number", class: "zahl breit nicht-drucken", value: alt, "aria-label": name, title: "Spielleitung: Wert direkt setzen", onchange: (ev) => {
        const v = zahl(ev.target.value);
        if (v === null || v === alt || !darfVergeben()) return neuZeichnen();
        // mehr EP = erhaltene EP: Erfahrungsschatz steigt mit (Kodex S. 165); weniger EP ist eine Korrektur
        const esMit = art === "ep" && v > alt ? v - alt : 0;
        buchen(`Spielleitung: ${name} ${fmt(alt)} → ${fmt(v)}${esMit ? `, ES +${fmt(esMit)}` : ""}`, (sp) => { sp[art] = v; if (esMit) sp.es = (sp.es || 0) + esMit; });
      } }));
  }
  function ppEingabe(schluessel, titel) {
    const alt = S.spiel.pp[schluessel] || 0;
    if (!darfVergeben()) return h("span", {}, alt ? String(alt) : "–");
    return h("span", { class: "wert-eingabe" }, h("span", { class: "nur-drucken" }, alt || "–"),
      h("input", { type: "number", class: "zahl klein nicht-drucken pp-eingabe", min: 0, value: alt, "aria-label": `PP ${titel}`, title: "Spielleitung: Praxispunkte setzen", onchange: (ev) => {
        const v = Math.max(0, zahl(ev.target.value) || 0);
        if (v === alt) return;
        buchen(`Spielleitung: PP für ${titel} ${alt} → ${v}`, (sp) => { if (v) sp.pp[schluessel] = v; else delete sp.pp[schluessel]; });
      } }));
  }
  function wertEingabe(schluessel, start) {
    // Werte steigen nur über bezahltes Lernen; auch die Spielleitung setzt sie nicht frei. Korrekturen nach
    // unten (mit Erstattung) gehen über den Lernbaum, Werte der Erschaffung über deren Schritte.
    return h("span", { class: "wert-fest", title: darfVergeben() ? "Steigern über „Lernen“; Korrektur mit Erstattung im Lernbaum" : "Steigern über „Lernen“ in der Seitenleiste" }, vz(aktuellerWert(schluessel, start)));
  }
  function lerntabelle(kl) {
    const r = [];
    const elf = S.rasse === "Elf";
    r.push(h("h2", { class: "seitenumbruch" }, `Lerntabelle: ${kl.name}${elf ? " (Elf)" : ""}`));
    r.push(h("p", { class: "klein" },
      "Steigern kostet TE: EP = TE × EP je TE, dazu 20 GS je TE. Bis zur Hälfte der EP darf durch Gold ersetzt werden (10 GS = 1 EP). 1 Praxispunkt (PP) ersetzt 1 TE der Fertigkeit, für die er vergeben wurde. ",
      "Neu lernen kostet LE: 1 LE = 3 TE an EP, dazu 200 GS je LE; hier kein Ersatz durch Gold (Kodex S. 153-154). ",
      elf ? "Elfen zahlen je LE 6 EP mehr, für TE nichts (Kodex S. 167). " : "",
      "Grundlage: Lernlisten von Mogadil (material/lernen), nachgerechnet."));
    // gelernte Fertigkeiten
    const gelernt = [];
    for (const f of alleFertigkeiten().concat(S.spiel.neu.filter((n) => !n.waffe))) {
      const fd = fertigkeitDaten(f.name);
      if (!fd) continue;
      gelernt.push({ titel: f.name + (f.spez ? ` (${f.spez})` : ""), lname: fd.name, gruppe: fd.gruppe, le: fd.le, ep: fd.kosten[S.klasse], wert: aktuellerWert("F:" + f.name + "|" + (f.spez || ""), f.wert) });
    }
    for (const w of S.waffen.concat(S.spiel.neu.filter((n) => n.waffe))) {
      const wd = waffenDaten(w.name);
      gelernt.push({ titel: w.name, lname: w.name, gruppe: wd.gruppe, le: "Gs", ep: L.waffenKosten[S.klasse], wert: aktuellerWert("W:" + w.name, w.wert), waffe: true });
    }
    r.push(h("h3", {}, "Gelernte Fertigkeiten: Kosten der nächsten Stufen"));
    r.push(h("p", { class: "klein" }, "Je Zelle: der Zielwert, die TE für genau diese Stufe und die EP dafür. Gold: 20 GS je TE."));
    const maxSpalten = 6;
    r.push(h("div", { class: "tabelle-scroll" }, h("table", { class: "lern" },
      h("thead", {}, h("tr", {}, h("th", {}, "Fertigkeit"), h("th", {}, "Gr."), h("th", {}, "EP/TE"), h("th", {}, "jetzt"),
        Array.from({ length: maxSpalten }, (_, i) => h("th", {}, `${i + 1}. Stufe`)))),
      h("tbody", {}, gelernt.map((g) => {
        const zellen = [];
        for (let i = 1; i <= maxSpalten; i++) {
          const ziel = g.wert + i;
          const te = teFuer(g.gruppe, ziel);
          zellen.push(te === null ? h("td", { class: "leer" }, i === 1 ? "Maximum" : "") :
            h("td", {}, h("strong", {}, `+${ziel}`), h("br"), `${te} TE`, h("br"), h("small", {}, `${fmt(te * g.ep)} EP`)));
        }
        return h("tr", {}, h("th", {}, g.titel), h("td", {}, g.gruppe), h("td", {}, g.ep), h("td", {}, vz(g.wert)), zellen);
      })))));
    // nicht gelernte Fertigkeiten
    const hat = new Set(gelernt.filter((g) => !g.waffe).map((g) => g.lname));
    const offen = L.fertigkeiten.filter((f) => !hat.has(f.name) || ["Sprechen:Sprache", "Schreiben:Sprache", "Landeskunde", "Überleben"].includes(f.name));
    r.push(h("h3", {}, "Neue Fertigkeiten lernen"));
    r.push(h("div", { class: "tabelle-scroll" }, h("table", { class: "lern kompakt" },
      h("thead", {}, h("tr", {}, ["Fertigkeit", "Leiteig.", "Gr.", "Startwert", "LE", "EP", "GS", "dann je Stufe (TE)"].map((t) => h("th", {}, t)))),
      h("tbody", {}, offen.map((f) => {
        const t = L.te[f.gruppe];
        const le = t.lernTE / 3;
        const ep = t.lernTE * f.kosten[S.klasse] + (elf ? 6 * le : 0);
        const nie = elf && K.elfenNie.includes(f.name);
        return h("tr", { class: nie ? "gesperrt" : "" }, h("th", {}, f.name + (nie ? " (Elfen nie)" : "")), h("td", {}, f.le), h("td", {}, f.gruppe), h("td", {}, "+" + t.start),
          h("td", {}, le), h("td", {}, fmt(ep)), h("td", {}, fmt(le * 200)), h("td", { class: "klein" }, t.stufen.map((x, i) => `+${t.start + i + 1}: ${x}`).join(" · ")));
      })))));
    // Waffen
    const hatW = new Set(gelernt.filter((g) => g.waffe).map((g) => g.lname));
    const ep = L.waffenKosten[S.klasse];
    r.push(h("h3", {}, `Neue Waffenfertigkeiten lernen (${ep} EP je TE)`));
    r.push(h("div", { class: "tabelle-scroll" }, h("table", { class: "lern kompakt" },
      h("thead", {}, h("tr", {}, ["Waffenfertigkeit", "Gr.", "Startwert", "LE", "EP", "GS", "dann je Stufe (TE)"].map((t) => h("th", {}, t)))),
      h("tbody", {}, L.waffen.filter((w) => !hatW.has(w.name)).map((w) => {
        const t = L.te[w.gruppe];
        const le = t.lernTE / 3;
        const grund = waffenErlaubt(w.name);
        return h("tr", { class: grund && grund.includes("nicht nutzbar") ? "gesperrt" : "" }, h("th", {}, w.name + (grund ? ` (${grund})` : "")), h("td", {}, w.gruppe), h("td", {}, "+" + t.start), h("td", {}, le),
          h("td", {}, fmt(t.lernTE * ep + (elf ? 6 * le : 0))), h("td", {}, fmt(le * 200)), h("td", { class: "klein" }, t.stufen.map((x, i) => `+${t.start + i + 1}: ${x}`).join(" · ")));
      })))));
    // Zauber
    const zk = L.zauberKosten[S.klasse];
    if (zk && Object.keys(zk).length) {
      const stufenLE = [1, 1, 2, 3, 5, 10, 15, 20, 30, 40, 60, 90];
      r.push(h("h3", {}, "Zauber lernen: EP je Spruchstufe"));
      r.push(h("p", { class: "klein" }, `Dazu 100 GS je LE. Bis zur Hälfte der EP darf durch Gold ersetzt werden (10 GS = 1 EP); 1 PP für Zaubern = 1 LE in derselben Gruppe. Von Spruchrollen: ein Drittel der EP, pauschal 20 GS${elf ? ", Elfen +2 EP je LE" : ""}.` + (S.klasse === "Ma" && S.magierSpezial ? ` Spezialgebiet ${S.magierSpezial}: 30 EP je LE.` : "")));
      r.push(h("div", { class: "tabelle-scroll" }, h("table", { class: "lern kompakt" },
        h("thead", {}, h("tr", {}, h("th", {}, "Gruppe"), h("th", {}, "EP/LE"), stufenLE.map((le, i) => h("th", {}, `Stufe ${i + 1}`, h("br"), h("small", {}, `${le} LE`))))),
        h("tbody", {}, Object.entries(zk).map(([g, epLE]) => {
          let e = S.klasse === "Ma" && S.magierSpezial === g ? 30 : epLE;
          e += elf ? 6 : 0;
          return h("tr", {}, h("th", {}, g), h("td", {}, e), stufenLE.map((le) => h("td", {}, fmt(le * e))));
        })))));
    }
    // Grad
    r.push(h("h3", {}, "Grad und automatische Steigerungen (Kodex S. 165-167)"));
    const ab = (tab, g) => { let w = null; for (const [gr, v] of tab) if (g >= gr) w = v; return w; };
    const apText = (g) => g <= 5 ? (["Bb", "Kr", "Wa"].includes(S.klasse) ? "1W3+3" : kl.ap ? "1W3+2" : "1W3+1") : "1W3";
    r.push(h("div", { class: "tabelle-scroll" }, h("table", { class: "lern kompakt grad" },
      h("thead", {}, h("tr", {}, ["Grad", "ab ES", "Abwehr/Resistenz", "Zaubern", "AP-Zuwachs", "SG"].map((t) => h("th", {}, t)))),
      h("tbody", {}, K.gradES.map((es, i) => {
        const g = i + 1;
        return h("tr", {}, h("td", {}, g), h("td", {}, fmt(es) + (S.rasse === "Zwerg" && g > 1 ? ` (Hort ${fmt(es / 2)} GS)` : "")), h("td", {}, "+" + ab(K.abwehrResistenz, g)),
          h("td", {}, kannZaubern() ? "+" + ab(K.zaubernGrad, g) : "–"), h("td", {}, g === 1 ? "–" : apText(g)), h("td", {}, g % 2 === 0 ? "+1" : ""));
      })))));
    r.push(h("p", { class: "klein" }, "Bei jedem neuen Grad: W% auf Eigenschaftssteigerung um 1W3+1 (51-55 Wk, 56-60 pA, 61-65 Au, 66-70 St, 71-75 Gs, 76-80 Gw, 81-85 Ko, 86-90 In, 91-95 Zt, 96-100 frei)."));
    return h("section", { class: "lerntabelle" }, r);
  }

  // ================================================================ Fenster (statt confirm/prompt)
  // Browser-Dialoge werden in eingebetteten Vorschauen oft unterdrückt, daher eigene Fenster.
  function fenster(titel, baue, opt = {}) {
    const hg = h("div", { class: "dialog-hintergrund" });
    const box = h("div", { class: "dialog" + (opt.breit ? " breit" : ""), role: "dialog", "aria-modal": "true" });
    hg.append(box);
    const esc = (ev) => { if (ev.key === "Escape") schliessen(); };
    let entfernen = () => {};
    const schliessen = () => { entfernen(); document.removeEventListener("keydown", esc); };
    const zeichne = () => box.replaceChildren(...[h("h3", {}, titel), baue(schliessen, zeichne)].flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
    zeichne();
    entfernen = ueberlagern(hg);
    document.addEventListener("keydown", esc);
    hg.addEventListener("click", (ev) => { if (ev.target === hg) schliessen(); });
    const erstes = box.querySelector("input, textarea, select, button.haupt");
    if (erstes) erstes.focus();
  }
  // Fenster liegen außerhalb der Wurzel (über allem); die Hülle trägt die Stilklasse.
  function ueberlagern(el) {
    const huelle = h("div", { class: "midgard-cmt cmt-overlay" }, el);
    document.body.append(huelle);
    return () => huelle.remove();
  }
  function nachOben() {
    if (FOUNDRY) { const c = wurzel.closest(".ma-scroll, .window-content"); if (c) c.scrollTop = 0; } // .ma-scroll: Handy-Ansicht des Bogens
    else window.scrollTo(0, 0);
  }
  function drucken() {
    if (!FOUNDRY) { window.print(); return; }
    const teile = [...wurzel.querySelectorAll(".bogen, .lerntabelle")].map((e) => e.outerHTML).join("");
    const w = window.open("", "_blank");
    if (!w) { meldung("Drucken nicht möglich", "Der Browser hat das Druckfenster blockiert. Bitte Pop-ups für Foundry erlauben."); return; }
    w.document.write(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${(S.name || "Charakter").replace(/</g, "")}</title>` +
      `<link rel="stylesheet" href="${opts.cssUrl || ""}"></head><body class="midgard-cmt drucken">${teile}</body></html>`);
    w.document.close();
    w.addEventListener("load", () => w.print());
  }
  function frage(titel, text, jaText, aktion, neinText = "Abbrechen", extra = null) {
    fenster(titel, (zu) => [h("p", {}, text), extra, h("div", { class: "knopfreihe" },
      h("button", { type: "button", class: "haupt", onclick: () => { zu(); aktion(); } }, jaText),
      h("button", { type: "button", onclick: zu }, neinText))]);
  }
  function eingabe(titel, text, platzhalter, aktion) {
    fenster(titel, (zu) => {
      const inp = h("input", { type: "text", placeholder: platzhalter || "", onkeydown: (ev) => { if (ev.key === "Enter") { zu(); aktion(inp.value.trim()); } } });
      return [h("p", {}, text), inp, h("div", { class: "knopfreihe" },
        h("button", { type: "button", class: "haupt", onclick: () => { zu(); aktion(inp.value.trim()); } }, "Übernehmen"),
        h("button", { type: "button", onclick: zu }, "Abbrechen"))];
    });
  }
  // Bestätigung vor dem Lernen: „Willst du wirklich … lernen?“ (Nein schließt nur das Fenster)
  // extra: zusätzlicher Inhalt im Fenster (z. B. die Waffen einer Waffenfertigkeit mit Schaden)
  // fert: { lname, waffe } zeigt über der Frage, was die Fertigkeit beinhaltet (Beschreibung aus dem Kodex)
  function lernenBestaetigen(was, stufe, kosten, aktion, extra = null, fert = null) {
    if (korb) { aktion(); return; } // Vormerken: ohne Rückfrage, im Korb wieder zu entfernen
    const beschr = fert ? fertigkeitBeschreibung(fert.lname, fert.waffe) : null;
    fenster("Lernen bestätigen", (zu) => [beschr,
      h("p", {}, `Willst du wirklich ${was}${stufe ? ` auf Stufe ${stufe}` : ""} für ${kosten} lernen?`), extra,
      h("div", { class: "knopfreihe" },
        h("button", { type: "button", class: "haupt", onclick: () => { zu(); aktion(); } }, "Ja, lernen"),
        h("button", { type: "button", onclick: zu }, "Nein"))], beschr ? { breit: true } : {});
  }
  // Beschreibung einer Fertigkeit oder Waffenfertigkeit im Wortlaut des Kodex. In Foundry liefert
  // opts.fertigkeitDetails den Text aus dem Kompendium (nach dem Kodex-Import aus der eigenen PDF);
  // die Browser-Fassung hat keine Texte und zeigt nichts. Das Element bleibt bei neuem Zeichnen
  // des Fensters dasselbe, der Text wird also nur einmal geladen.
  function fertigkeitBeschreibung(lname, waffe) {
    if (typeof opts.fertigkeitDetails !== "function" || !lname) return null;
    const box = h("div", { class: "fert-beschreibung" }, h("small", { class: "ausgeblendet" }, "Beschreibung wird geladen …"));
    Promise.resolve(opts.fertigkeitDetails(lname, !!waffe)).then((x) => x?.beschreibung || null, () => null).then((html) => {
      if (html) box.innerHTML = html;
      else box.replaceChildren(info(`Die Beschreibung von ${lernAnzeige(lname)} steht nach dem Import des Kodex (Regelwerk-PDF) im Kompendium.`));
    });
    return box;
  }
  // nur wählbare Optionen zeigen; der Rest wird gezählt und als Hinweis genannt
  function ausgeblendet(n, grund) { return n ? h("small", { class: "ausgeblendet" }, `${n} ${n === 1 ? "Option" : "Optionen"} ausgeblendet (${grund}).`) : null; }
  function meldung(titel, text) {
    fenster(titel, (zu) => [h("p", {}, text), h("div", { class: "knopfreihe" }, h("button", { type: "button", class: "haupt", onclick: zu }, "OK"))]);
  }

  // ================================================================ Charakterverwaltung, Import/Export
  function charakterTitel(c) {
    const kl = c.klasse ? K.klassen[c.klasse].name : "ohne Typ";
    return `${c.name || "Neuer Abenteurer"} · ${kl}${c.rasse !== "Mensch" ? " · " + c.rasse : ""}`;
  }
  function wechseln(id) { S = vorgabenAnwenden(BIBL.charaktere[id]); neuZeichnen(); nachOben(); }
  function neuerCharakter() { S = vorgabenAnwenden(leererZustand()); BIBL.charaktere[S.id] = S; neuZeichnen(); nachOben(); }
  function charakterLoeschen() {
    frage("Charakter löschen?", `„${charakterTitel(S)}“ wird aus diesem Browser gelöscht. Exportiere ihn vorher, wenn du ihn behalten willst.`, "Löschen", () => {
      delete BIBL.charaktere[S.id];
      const rest = Object.values(BIBL.charaktere);
      if (rest.length) S = rest[0]; else { S = leererZustand(); BIBL.charaktere[S.id] = S; }
      neuZeichnen();
    });
  }
  function exportDaten(liste) {
    return { format: "midgard5-charaktergenerator", version: 1, exportiert: new Date().toISOString(), charaktere: liste };
  }
  function dateiName(liste) {
    const datum = new Date().toISOString().slice(0, 10);
    const basis = liste.length === 1 ? [liste[0].name || "charakter", liste[0].klasse ? K.klassen[liste[0].klasse].name : ""].filter(Boolean).join("_") : "midgard-gruppe";
    return basis.replace(/[^\wäöüÄÖÜß-]+/g, "_") + "_" + datum + ".json";
  }
  function exportieren(alle) {
    const liste = alle ? Object.values(BIBL.charaktere) : [S];
    try {
      const blob = new Blob([JSON.stringify(exportDaten(liste), null, 1)], { type: "application/json" });
      const a = h("a", { href: URL.createObjectURL(blob), download: dateiName(liste) });
      document.body.append(a); a.click(); a.remove();
    } catch (e) { textExport(alle); }
  }
  function textExport(alle) {
    const text = JSON.stringify(exportDaten(alle ? Object.values(BIBL.charaktere) : [S]));
    fenster(alle ? "Alle Charaktere als Text" : "Charakter als Text", (zu) => {
      const ta = h("textarea", { rows: 8, readonly: true }, text);
      return [h("p", {}, "Diesen Text kopieren und z. B. in einer Notiz oder Mail aufbewahren. Mit „Text importieren“ lässt er sich wieder einlesen."), ta,
        h("div", { class: "knopfreihe" },
          h("button", { type: "button", class: "haupt", onclick: (ev) => {
            ta.select();
            const fertig = () => { ev.target.textContent = "Kopiert"; };
            if (navigator.clipboard) navigator.clipboard.writeText(text).then(fertig, () => { document.execCommand("copy"); fertig(); });
            else { document.execCommand("copy"); fertig(); }
          } }, "Kopieren"),
          h("button", { type: "button", onclick: zu }, "Schließen"))];
    }, { breit: true });
  }
  function textImport() {
    fenster("Text importieren", (zu) => {
      const ta = h("textarea", { rows: 8, placeholder: "Exportierten Text oder Nachricht mit Charakter-Code hier einfügen" });
      return [ta, h("div", { class: "knopfreihe" },
        h("button", { type: "button", class: "haupt", onclick: () => { zu(); importText(ta.value); } }, "Importieren"),
        h("button", { type: "button", onclick: zu }, "Abbrechen"))];
    }, { breit: true });
  }
  function dateiImport(ev) {
    const datei = ev.target.files[0];
    ev.target.value = "";
    if (datei) datei.text().then(importText, () => meldung("Import fehlgeschlagen", "Die Datei konnte nicht gelesen werden."));
  }
  function importText(text) {
    // Charakter-Code aus einer Nachricht (Handy-Fassung)
    if (/M5CMT[01]:/.test(text || "")) {
      codeLesen(text).then((z) => importText(JSON.stringify(z)), (e) => meldung("Import fehlgeschlagen", `Der Charakter-Code ist unvollständig oder beschädigt (${e.message}).`));
      return;
    }
    let daten;
    try { daten = JSON.parse(text); } catch (e) { meldung("Import fehlgeschlagen", "Das ist keine gültige Charakterdatei (kein lesbares JSON)."); return; }
    const liste = Array.isArray(daten) ? daten : daten && Array.isArray(daten.charaktere) ? daten.charaktere : [daten];
    const gueltige = liste.filter((c) => c && typeof c === "object" && c.eig && typeof c.eig === "object" && c.rasse);
    if (!gueltige.length) { meldung("Import fehlgeschlagen", "In der Datei steht kein Charakter dieses Generators."); return; }
    const neue = gueltige.map(normalisieren);
    const doppelt = neue.filter((c) => BIBL.charaktere[c.id]);
    const uebernehmen = (ueberschreiben) => {
      for (const c of neue) {
        if (BIBL.charaktere[c.id] && !ueberschreiben) c.id = neueId();
        BIBL.charaktere[c.id] = c;
      }
      S = neue[0];
      neuZeichnen();
      meldung("Import abgeschlossen", neue.length === 1 ? `„${charakterTitel(neue[0])}“ wurde geladen.` : `${neue.length} Charaktere wurden geladen.`);
    };
    if (doppelt.length) {
      fenster("Charakter schon vorhanden", (zu) => [
        h("p", {}, `${doppelt.map(charakterTitel).join(", ")} ${doppelt.length === 1 ? "ist" : "sind"} in diesem Browser schon gespeichert.`),
        h("div", { class: "knopfreihe" },
          h("button", { type: "button", class: "haupt", onclick: () => { zu(); uebernehmen(true); } }, "Überschreiben"),
          h("button", { type: "button", onclick: () => { zu(); uebernehmen(false); } }, "Als Kopie anlegen"),
          h("button", { type: "button", onclick: zu }, "Abbrechen"))]);
    } else uebernehmen(false);
  }
  function charakterBereich() {
    const liste = Object.values(BIBL.charaktere);
    // Handy-Fassung: eine Zeile, Export und Import stecken unter „Daten“
    if (TISCH) return h("div", { class: "charwahl kompakt" },
      h("select", { "aria-label": "Charakter", onchange: (ev) => { if (ev.target.value === "__neu") neuerCharakter(); else wechseln(ev.target.value); } },
        liste.map((c) => h("option", { value: c.id, selected: c.id === S.id }, charakterTitel(c))),
        h("option", { value: "__neu" }, "+ Neuer Charakter")),
      h("button", { type: "button", onclick: datenFenster, title: "Sichern, laden, löschen" }, "Daten"));
    return h("div", { class: "charwahl" },
      h("label", { class: "feld" }, h("span", { class: "feld-label" }, "Charakter"),
        h("select", { onchange: (ev) => { if (ev.target.value === "__neu") neuerCharakter(); else wechseln(ev.target.value); } },
          liste.map((c) => h("option", { value: c.id, selected: c.id === S.id }, charakterTitel(c))),
          h("option", { value: "__neu" }, "+ Neuer Charakter"))),
      h("div", { class: "charwahl-knoepfe" },
        h("button", { type: "button", onclick: () => exportieren(false), title: "Diesen Charakter als Datei speichern" }, "Export"),
        h("label", { class: "knopf", title: "Charakterdatei laden" }, "Import", h("input", { type: "file", accept: ".json,application/json", class: "versteckt", onchange: dateiImport })),
        h("button", { type: "button", onclick: datenFenster, title: "Weitere Möglichkeiten" }, "Mehr …")));
  }
  function datenFenster() {
    const anzahl = Object.keys(BIBL.charaktere).length;
    fenster("Daten", (zu) => [
      h("p", { class: "info" }, "Charaktere liegen nur in diesem Browser. Ein Export ist die Sicherung, z. B. vor dem Löschen der Browserdaten oder für ein anderes Gerät."),
      h("div", { class: "daten-knoepfe" },
        TISCH ? h("button", { type: "button", onclick: () => { zu(); exportieren(false); } }, "Diesen Charakter als Datei") : null,
        TISCH ? h("label", { class: "knopf" }, "Datei laden", h("input", { type: "file", accept: ".json,application/json", class: "versteckt", onchange: (ev) => { zu(); dateiImport(ev); } })) : null,
        h("button", { type: "button", onclick: () => { zu(); exportieren(true); } }, `Alle ${anzahl} Charaktere exportieren (Datei)`),
        h("button", { type: "button", onclick: () => { zu(); textExport(false); } }, "Diesen Charakter als Text"),
        h("button", { type: "button", onclick: () => { zu(); textExport(true); } }, "Alle Charaktere als Text"),
        h("button", { type: "button", onclick: () => { zu(); textImport(); } }, "Text importieren"),
        h("button", { type: "button", class: "gefahr", onclick: () => { zu(); charakterLoeschen(); } }, "Diesen Charakter löschen")),
      h("div", { class: "knopfreihe" }, h("button", { type: "button", onclick: zu }, "Schließen"))]);
  }

  // ================================================================ Spielverlauf: Konto, Lernen, Grad
  const STUFEN_LE = [1, 1, 2, 3, 5, 10, 15, 20, 30, 40, 60, 90];
  const MEHRFACH = ["Sprechen:Sprache", "Schreiben:Sprache", "Landeskunde", "Überleben"];
  const lernAnsichten = [
    { id: "konto", titel: "Konto und Grad" },
    // einziger Lernweg ist der Lernstern; in Foundry steht er im Reiter „Entwicklung“ des Bogens
    { id: "stern", titel: "Lernstern", nur: () => !FOUNDRY },
    { id: "protokoll", titel: "Protokoll" },
  ];
  function gradAus(es) {
    if (es >= 40000) return 30 + fl((es - 40000) / 5000);
    let g = 1;
    K.gradES.forEach((x, i) => { if (es >= x) g = i + 1; });
    return g;
  }
  function esFuerGrad(g) { return g <= 30 ? K.gradES[g - 1] : 40000 + (g - 30) * 5000; }
  function abTabelle(tab, g) { let w = null; for (const [gr, v] of tab) if (g >= gr) w = v; return w; }
  function aktGrad() { return Math.min(gradAus(S.spiel.es), S.spiel.gradBestaetigt); }
  function apZuwachsBonus(g) { return g > 5 ? 0 : ["Bb", "Kr", "Wa"].includes(S.klasse) ? 3 : klasse() && klasse().ap ? 2 : 1; }

  // alle gelernten Fertigkeiten und Waffen mit Lerndaten
  function gelernteListe() {
    const liste = [];
    const imSpiel = new Set(S.spiel.neu);
    for (const f of alleFertigkeiten().concat(S.spiel.neu.filter((n) => !n.waffe && !n.zauber))) {
      const fd = fertigkeitDaten(f.name);
      if (!fd) continue;
      const key = "F:" + f.name + "|" + (f.spez || "");
      liste.push({ key, titel: f.name + (f.spez ? ` (${f.spez})` : ""), lname: fd.name, gruppe: fd.gruppe, le: f.le || fd.le, ep: fd.kosten[S.klasse], wert: aktuellerWert(key, f.wert), basis: f.wert, imSpiel: imSpiel.has(f), eintrag: f });
    }
    for (const w of S.waffen.concat(S.spiel.neu.filter((n) => n.waffe))) {
      const wd = waffenDaten(w.name);
      const key = "W:" + w.name;
      liste.push({ key, titel: w.name, lname: w.name, gruppe: wd.gruppe, le: "Gs", ep: L.waffenKosten[S.klasse], wert: aktuellerWert(key, w.wert), waffe: true, basis: w.wert, imSpiel: imSpiel.has(w), eintrag: w });
    }
    return liste;
  }
  function zauberInfo(name, gruppe) {
    return ZAUBER.find((z) => z.name === name && (!gruppe || z.gruppe === gruppe)) || null;
  }
  function bekannteZauber() {
    const kl = klasse();
    const out = [];
    if (kl && kl.typischerZauber) {
      const n = S.typischerZauber || kl.typischerZauber[0], zi = zauberInfo(n);
      out.push({ name: n, gruppe: zi ? zi.gruppe : "", stufe: zi ? zi.stufe : null, quelle: "typisch" });
    }
    for (const z of S.zauber) { const zi = zauberInfo(z.name, z.gruppe); out.push({ name: z.name, gruppe: z.gruppe, stufe: zi ? zi.stufe : null, quelle: "Spielbeginn" }); }
    for (const z of S.spiel.neu.filter((n) => n.zauber)) out.push({ name: z.name, gruppe: z.gruppe, stufe: z.stufe, quelle: "gelernt" });
    return out;
  }
  function kenntZauber(name, gruppe) { return bekannteZauber().some((z) => z.name === name && (!z.gruppe || !gruppe || z.gruppe === gruppe)); }
  function zauberEP(gruppe) {
    const basis = S.klasse === "Ma" && S.magierSpezial === gruppe ? 30 : (L.zauberKosten[S.klasse] || {})[gruppe];
    return basis === undefined ? null : basis;
  }

  function zahlungMerken(s, key, ziel, z) { ((s.zahlungen = s.zahlungen || {})[key] = s.zahlungen[key] || {})[ziel] = z; }
  const lernSchluessel = (e, spez) => (e.waffe ? "W:" + e.lname : "F:" + e.lname + "|" + (spez || ""));
  // Buchung mit Rückgängig: vorher wird der Spielstand (ohne Protokoll) gesichert.
  // lernen: Lernbuchung (Steigern, neu lernen, Zauber); bei offenem Korb wird sie nur vorgemerkt.
  // lernen.schluessel: Fertigkeit bzw. Waffe, von der spätere Vormerkungen derselben Fertigkeit abhängen.
  function buchen(text, aenderung, lernen = null) {
    if (korb && lernen) { korbAufnehmen(text, aenderung, lernen.schluessel || null); return; }
    aufBasis(() => {
      protokollieren(text, aenderung);
      neuZeichnen();
    });
  }
  function protokollieren(text, aenderung) {
    const vorher = JSON.parse(JSON.stringify({ spiel: Object.assign({}, S.spiel, { protokoll: undefined }), eig: S.eig, pAwurf: S.pAwurf, Wkwurf: S.Wkwurf, Au: S.Au, festPA: S.festPA ?? null, festWk: S.festWk ?? null }));
    aenderung(S.spiel);
    S.spiel.protokoll.unshift({ zeit: new Date().toISOString(), text, vorher });
  }
  function rueckgaengig() {
    const e = (korb ? korb.basis : S.spiel).protokoll[0];
    if (!e) return;
    frage("Letzte Buchung rückgängig machen?", e.text, "Rückgängig", () => aufBasis(() => {
      const oben = S.spiel.protokoll[0];
      if (!oben || oben.zeit !== e.zeit || oben.text !== e.text) return;
      const prot = S.spiel.protokoll.slice(1);
      S.spiel = Object.assign(leeresSpiel(), klon(oben.vorher.spiel), { protokoll: prot });
      S.eig = oben.vorher.eig; S.pAwurf = oben.vorher.pAwurf; S.Wkwurf = oben.vorher.Wkwurf; S.Au = oben.vorher.Au;
      S.festPA = oben.vorher.festPA ?? null; S.festWk = oben.vorher.festWk ?? null;
      neuZeichnen();
    }));
  }

  // ---------------------------------------------------------------- Lernkorb (Lern-Wizard)
  // Im Wizard wird erst vorgemerkt und am Ende gemeinsam gebucht. Vorgemerktes ist sofort vom Konto
  // abgezogen: S.spiel ist der Stand mit Korb, darum rechnen Auswahl, Kosten und Lernfenster gegen das,
  // was übrig bleibt. korb.basis ist der Stand ohne Korb; nur er wird gespeichert und an den Bogen
  // gegeben. Jede Vormerkung behält ihre Änderung (dieselbe wie beim Buchen) und lässt sich auf einer
  // neuen Basis wiederholen: beim Entfernen einer Vormerkung, bei Buchungen außerhalb des Korbs und wenn
  // die Spielleitung den Charakter von außen ändert. Wird eine Stufe entfernt, fallen spätere
  // Vormerkungen derselben Fertigkeit mit weg (ihre Kosten setzen die frühere Stufe voraus).
  let korb = null; // { basis, eintraege: [{ text, aenderung, schluessel, ep, gold, pp }] }
  let zuletztGespeichert = null;
  const klon = (x) => JSON.parse(JSON.stringify(x));
  const ppSummeVon = (sp) => summe(Object.values(sp.pp || {}).filter((n) => n > 0));
  function korbOeffnen() { if (!korb) { korb = { basis: klon(S.spiel), eintraege: [] }; zuletztGespeichert = JSON.stringify(S); } }
  function korbAufnehmen(text, aenderung, schluessel) {
    const vor = { ep: S.spiel.ep, gold: S.spiel.gold, pp: ppSummeVon(S.spiel) };
    aenderung(S.spiel);
    korb.eintraege.push({ text, aenderung, schluessel, ep: vor.ep - S.spiel.ep, gold: vor.gold - S.spiel.gold, pp: vor.pp - ppSummeVon(S.spiel) });
    neuZeichnen();
  }
  // Vormerkungen auf einer Basis wiederholen; was dort nicht mehr bezahlbar ist, fällt samt Abhängigen weg
  function korbWiederholen(basis, eintraege) {
    S.spiel = klon(basis);
    korb = { basis: klon(basis), eintraege: [] };
    const weg = [], gesperrt = new Set();
    for (const e of eintraege) {
      if (e.schluessel && gesperrt.has(e.schluessel)) { weg.push(e); continue; }
      const sicher = klon(S.spiel);
      const vor = { ep: S.spiel.ep, gold: S.spiel.gold, pp: ppSummeVon(S.spiel) };
      e.aenderung(S.spiel);
      if (S.spiel.ep < 0 || S.spiel.gold < 0 || Object.values(S.spiel.pp).some((n) => n < 0)) {
        S.spiel = sicher; weg.push(e);
        if (e.schluessel) gesperrt.add(e.schluessel);
        continue;
      }
      korb.eintraege.push(Object.assign(e, { ep: vor.ep - S.spiel.ep, gold: vor.gold - S.spiel.gold, pp: vor.pp - ppSummeVon(S.spiel) }));
    }
    return weg;
  }
  // Etwas auf dem Stand ohne Korb ausführen (Buchung, Rückgängig), danach die Vormerkungen wiederholen
  function aufBasis(fn) {
    if (!korb) return fn();
    const eintraege = korb.eintraege;
    S.spiel = klon(korb.basis);
    korb = null;
    try { fn(); } finally {
      const weg = korbWiederholen(S.spiel, eintraege);
      neuZeichnen();
      if (weg.length) meldung("Vormerkungen entfernt", `Nicht mehr bezahlbar: ${weg.map((e) => e.text).join("; ")}.`);
    }
  }
  // Abhängige: spätere Vormerkungen derselben Fertigkeit
  function korbAbhaengige(i) {
    const e = korb?.eintraege[i];
    return e?.schluessel ? korb.eintraege.filter((x, j) => j > i && x.schluessel === e.schluessel) : [];
  }
  function korbEntfernen(i) {
    if (!korb || !korb.eintraege[i]) return;
    const raus = new Set([korb.eintraege[i], ...korbAbhaengige(i)]);
    korbWiederholen(korb.basis, korb.eintraege.filter((e) => !raus.has(e)));
    neuZeichnen();
  }
  function korbVerwerfen() {
    if (!korb) return;
    S.spiel = klon(korb.basis);
    korb = null;
    neuZeichnen();
  }
  // Abschluss: jede Vormerkung wird eine eigene Buchung im Protokoll (einzeln rückgängig zu machen)
  function korbAbschliessen() {
    if (!korb) return 0;
    const eintraege = korb.eintraege;
    S.spiel = klon(korb.basis);
    korb = null;
    for (const e of eintraege) protokollieren(e.text, e.aenderung);
    neuZeichnen();
    return eintraege.length;
  }
  // Stand ohne Korb, für Speichern, Bogen und Auswertung
  function mitBasis(fn) {
    if (!korb) return fn();
    const mit = S.spiel;
    S.spiel = korb.basis;
    try { return fn(); } finally { S.spiel = mit; }
  }
  const zustandOhneKorb = () => (korb ? Object.assign({}, S, { spiel: korb.basis }) : S);
  // Von außen geänderter Charakter (z. B. EP von der Spielleitung) bei offenem Korb: neue Basis, Korb wiederholen
  function korbNeueBasis(zustand) {
    const eintraege = korb ? korb.eintraege : [];
    const neu = normalisieren(zustand || {});
    for (const k of Object.keys(S)) if (k !== "spiel") delete S[k];
    Object.assign(S, neu);
    zuletztGespeichert = JSON.stringify(S);
    korb = null;
    const weg = eintraege.length ? korbWiederholen(S.spiel, eintraege) : [];
    neuZeichnen();
    return weg.map((e) => e.text);
  }

  function kontoKacheln() {
    const sp = S.spiel, g = aktGrad();
    const naechster = esFuerGrad(g + 1);
    const ppSumme = summe(Object.values(sp.pp));
    return h("div", { class: "konto" },
      h("div", { class: "konto-kachel" }, h("small", {}, "EP verfügbar"), h("strong", {}, fmt(sp.ep))),
      h("div", { class: "konto-kachel" }, h("small", {}, "Gold"), h("strong", {}, fmt(sp.gold) + " GS")),
      h("div", { class: "konto-kachel" }, h("small", {}, "Praxispunkte"), h("strong", {}, fmt(ppSumme))),
      h("div", { class: "konto-kachel" }, h("small", {}, "Grad · Erfahrungs\u00ADschatz"), h("strong", {}, `${g} · ${fmt(sp.es)} ES`),
        gradAus(sp.es) > g ? h("small", { class: "offen-hinweis" }, `Grad ${gradAus(sp.es)} erreicht`)
          : h("small", {}, `Grad ${g + 1} ab ${fmt(naechster)} ES`)));
  }
  function ansichtKonto() {
    const sp = S.spiel;
    const teile = [kontoKacheln()];
    // Gradaufstieg
    if (gradAus(sp.es) > sp.gradBestaetigt) teile.push(gradAufstieg(sp.gradBestaetigt + 1));
    const sl = darfVergeben();
    if (FOUNDRY) teile.push(info("Gelernt wird im Lernstern im Reiter „Entwicklung“ des Bogens."));
    // Sitzung nachtragen (Spielleitung): EP, Gold und die Praxispunkte vom Papier in einer Buchung
    if (sl) teile.push(sitzungNachtragen());
    else {
      let gold = null, grund = "";
      teile.push(karte("Erhalten und ausgeben",
        info("Gold kann positiv (Belohnung) oder negativ (Einkauf) gebucht werden. EP und Praxispunkte trägt die Spielleitung nach."),
        h("div", { class: "raster3" },
          feld("Gold (GS, minus = ausgeben)", h("input", { type: "number", class: "zahl breit", oninput: (ev) => (gold = zahl(ev.target.value)) })),
          feld("Anlass", h("input", { type: "text", placeholder: "z. B. Einkauf in Thame", oninput: (ev) => (grund = ev.target.value) }))),
        h("div", { class: "knopfreihe" }, h("button", { type: "button", class: "haupt", onclick: () => {
          if (!gold) return;
          buchen(`${gold > 0 ? "+" : ""}${fmt(gold)} GS${grund ? " – " + grund : ""}`, (s) => { s.gold += gold; });
        } }, "Buchen"))));
      teile.push(karte("Praxispunkte", info("Praxispunkte schreibt die Spielleitung gut (Kodex S. 152). Im Lernstern werden sie beim Steigern zuerst verrechnet (grüner Belag auf der Kette)."), ppListe() || info("Noch keine Praxispunkte.")));
    }
    if (sl) teile.push(karte("Konto korrigieren (Spielleitung)",
      info("Setzt die Werte direkt, etwa zum Berichtigen. Jede Änderung steht im Protokoll und lässt sich rückgängig machen."),
      h("div", { class: "raster3" }, feld("Erfahrungsschatz (ES)", kontoEingabe("es", "ES")), feld("EP verfügbar", kontoEingabe("ep", "EP")), feld("Gold (GS)", kontoEingabe("gold", "Gold")))));
    teile.push(karte("Letzte Buchungen", protokollListe(3),
      sp.protokoll.length > 3 ? h("button", { type: "button", onclick: () => { S.ansicht = "protokoll"; neuZeichnen(); } }, "Ganzes Protokoll") : null));
    return teile;
  }
  // Entwurf der Nachtragung: gehört zur Sitzung und übersteht das Neuzeichnen, bis gebucht wird
  const nachtrag = { ep: null, gold: null, anlass: "", pp: {} };
  function sitzungNachtragen() {
    const box = h("section", { class: "karte sitzung-nachtragen" });
    const ziele = gelernteListe().map((g) => [g.key, lernAnzeige(g.titel), g.waffe ? "Waffen" : "Fertigkeiten"]);
    for (const gruppe of Object.keys(L.zauberKosten[S.klasse] || {})) if (zauberEP(gruppe) !== null) ziele.push(["Z:" + gruppe, "Zaubern: " + gruppe, "Zaubergruppen"]);
    const zeichne = () => {
      const pp = nachtrag.pp, summePP = summe(Object.values(pp));
      const zeile = ([key, titel]) => {
        const n = pp[key] || 0;
        const setze = (wert) => { if (wert > 0) pp[key] = wert; else delete pp[key]; zeichne(); };
        return h("div", { class: "nachtrag-zeile" + (n ? " an" : ""), "data-ziel": key },
          h("span", { class: "nachtrag-name" }, titel), h("small", {}, `${S.spiel.pp[key] || 0} PP`),
          h("span", { class: "nachtrag-zaehler" },
            h("button", { type: "button", class: "mini", "aria-label": `${titel}: ein PP weniger`, disabled: !n, onclick: () => setze(n - 1) }, "−"),
            h("b", {}, n ? `+${n}` : "0"),
            h("button", { type: "button", class: "mini", "aria-label": `${titel}: ein PP mehr`, onclick: () => setze(n + 1) }, "+")));
      };
      box.replaceChildren(...[h("h3", {}, "Sitzung nachtragen"),
        info("Nach dem Spielabend: EP, Gold und die Praxispunkte von der Strichliste in einer Buchung. 1 PP gibt es, wenn ein Erfolgswurf gelingt und der Würfel 16-20 zeigt (Waffen, Abwehr, Zaubern: 20); er ersetzt beim Steigern 1 TE derselben Fertigkeit, bei Zaubern 1 LE derselben Gruppe (Kodex S. 152-154)."),
        h("div", { class: "raster3" },
          feld("Erfahrungspunkte", h("input", { type: "number", class: "zahl breit", min: 0, value: nachtrag.ep ?? "", oninput: (ev) => (nachtrag.ep = zahl(ev.target.value)) })),
          feld("Gold (GS, minus = ausgeben)", h("input", { type: "number", class: "zahl breit", value: nachtrag.gold ?? "", oninput: (ev) => (nachtrag.gold = zahl(ev.target.value)) })),
          feld("Anlass", h("input", { type: "text", placeholder: "z. B. Sitzung 12", value: nachtrag.anlass, oninput: (ev) => (nachtrag.anlass = ev.target.value) }))),
        ["Fertigkeiten", "Waffen", "Zaubergruppen"].map((art) => {
          const liste = ziele.filter((z) => z[2] === art).sort((a, b) => a[1].localeCompare(b[1], "de"));
          return liste.length ? h("div", { class: "nachtrag-gruppe" }, h("h4", {}, `Praxispunkte: ${art}`), h("div", { class: "nachtrag-liste" }, liste.map(zeile))) : null;
        }),
        h("div", { class: "knopfreihe" },
          h("span", { class: "nachtrag-summe" }, summePP ? `${summePP} PP auf ${Object.keys(pp).length} vorgemerkt` : "Keine PP vorgemerkt"),
          h("button", { type: "button", class: "haupt", onclick: () => {
            const ep = Math.max(0, nachtrag.ep || 0), gold = nachtrag.gold || 0, eintraege = Object.entries(pp);
            if (!ep && !gold && !eintraege.length) return;
            const namen = Object.fromEntries(ziele.map(([k, t]) => [k, t]));
            const text = [ep ? `${fmt(ep)} EP` : null, gold ? `${gold > 0 ? "+" : ""}${fmt(gold)} GS` : null,
              eintraege.length ? "PP: " + eintraege.map(([k, n]) => `${namen[k] || k} ${n}`).join(", ") : null].filter(Boolean).join("; ");
            const anlass = nachtrag.anlass.trim();
            Object.assign(nachtrag, { ep: null, gold: null, anlass: "", pp: {} });
            buchen(`${anlass || "Sitzung"}: ${text}`, (s) => {
              s.ep += ep; s.es += ep; s.gold += gold;
              for (const [k, n] of eintraege) s.pp[k] = (s.pp[k] || 0) + n;
            });
          } }, "Sitzung buchen")),
        ppListe()].flat().filter(Boolean));
    };
    zeichne();
    return box;
  }
  function ppListe() {
    const eintraege = Object.entries(S.spiel.pp).filter(([, n]) => n > 0);
    if (!eintraege.length) return null;
    const namen = Object.fromEntries(gelernteListe().map((g) => [g.key, g.titel]));
    return h("ul", { class: "gekauft" }, eintraege.map(([k, n]) => h("li", {}, h("span", {}, k.startsWith("Z:") ? "Zaubern: " + k.slice(2) : namen[k] || k), h("small", {}, `${n} PP`))));
  }
  function gradAufstieg(g) {
    const sp = S.spiel;
    let apWurf = null, eigWurf = null, eigFrei = "", steigWurf = null;
    const ziel = (w) => w === null ? null : w <= 50 ? null : w <= 55 ? "Wk" : w <= 60 ? "pA" : w <= 65 ? "Au" : w <= 70 ? "St" : w <= 75 ? "Gs" : w <= 80 ? "Gw" : w <= 85 ? "Ko" : w <= 90 ? "In" : w <= 95 ? "Zt" : "frei";
    const box = h("section", { class: "karte grad-karte" });
    const zeichne = () => {
      const z = ziel(eigWurf);
      const eig = z === "frei" ? eigFrei : z;
      const bonusAP = apZuwachsBonus(g);
      box.replaceChildren(
        h("h3", {}, `Grad ${g} erreicht`),
        h("ul", {},
          h("li", {}, `Abwehr und Resistenz: +${abTabelle(K.abwehrResistenz, g)}` + (kannZaubern() ? `, Zaubern: +${abTabelle(K.zaubernGrad, g)}` : "") + " (wird automatisch übernommen)"),
          g % 2 === 0 ? h("li", {}, "+1 Schicksalsgunst (SG)") : null,
          S.rasse === "Zwerg" ? h("li", {}, `Zwerge brauchen zusätzlich einen Hort im Wert von ${fmt(esFuerGrad(g) / 2)} GS (Kodex S. 167).`) : null),
        h("div", { class: "raster3" },
          feld(`AP-Zuwachs: 1W3${bonusAP ? " + " + bonusAP : ""}`, h("div", { class: "inline" },
            h("input", { type: "number", class: "zahl", min: 1, max: 3, placeholder: "1W3", "aria-label": "AP-Wurf 1W3", value: apWurf ?? "", onchange: (ev) => { apWurf = zahl(ev.target.value); zeichne(); } }),
            apWurf ? h("strong", {}, `+${apWurf + bonusAP} AP`) : null)),
          feld("Eigenschaft steigern? W%", h("div", { class: "inline" },
            h("input", { type: "number", class: "zahl", min: 1, max: 100, placeholder: "W%", "aria-label": "Eigenschaftswurf W%", value: eigWurf ?? "", onchange: (ev) => { eigWurf = zahl(ev.target.value); zeichne(); } }),
            eigWurf ? h("strong", {}, z === null ? "keine Steigerung" : z === "frei" ? "freie Wahl" : K.eigenschaftNamen[z]) : null),
            "1-50 keine, 51-55 Wk, 56-60 pA, 61-65 Au, 66-70 St, 71-75 Gs, 76-80 Gw, 81-85 Ko, 86-90 In, 91-95 Zt, 96-100 frei"),
          z ? feld("Steigerung: 1W3 + 1", h("div", { class: "inline" },
            z === "frei" ? h("select", { "aria-label": "Eigenschaft steigern", onchange: (ev) => { eigFrei = ev.target.value; zeichne(); } }, h("option", { value: "" }, "Eigenschaft …"),
              ["St", "Gs", "Gw", "Ko", "In", "Zt", "pA", "Wk", "Au"].map((e) => h("option", { value: e, selected: eigFrei === e }, K.eigenschaftNamen[e]))) : null,
            h("input", { type: "number", class: "zahl", min: 1, max: 3, placeholder: "1W3", "aria-label": "Steigerung 1W3", value: steigWurf ?? "", onchange: (ev) => { steigWurf = zahl(ev.target.value); zeichne(); } }),
            steigWurf && eig ? h("strong", {}, `${eig} +${steigWurf + 1}`) : null)) : null),
        info("Persönliche Ausstrahlung und Willenskraft ändern sich nicht mit, wenn In oder Ko steigen (Kodex S. 166). Nichtmenschen erreichen höchstens die Grenzwerte ihrer Rasse."),
        h("div", { class: "knopfreihe" }, h("button", { type: "button", class: "haupt", disabled: !apWurf || (z && (!eig || !steigWurf)), onclick: () => {
          const plusAP = apWurf + bonusAP;
          const plusEig = z && eig ? steigWurf + 1 : 0;
          buchen(`Grad ${g}: +${plusAP} AP` + (plusEig ? `, ${eig} +${plusEig}` : ""), (s) => {
            festschreiben();
            s.gradBestaetigt = g; s.apPlus += plusAP;
            if (plusEig) eigenschaftErhoehen(eig, plusEig);
          });
        } }, `Grad ${g} übernehmen`)));
    };
    zeichne();
    return box;
  }
  function eigenschaftErhoehen(e, n) {
    if (K.eigenschaften.includes(e)) {
      const max = (K.rassen[S.rasse].max || {})[e] || 100;
      S.eig[e] = Math.min(max, S.eig[e] + n);
    } else if (e === "pA") S.festPA = Math.min(100, S.festPA + n);
    else if (e === "Wk") S.festWk = Math.min(100, S.festWk + n);
    else if (e === "Au") S.Au = Math.min(100, S.Au + n);
  }

  // ---------------------------------------------------------------- Steigern und Lernen
  function kostenZeile(label, wert, klasse_) { return h("tr", { class: klasse_ || "" }, h("th", {}, label), h("td", {}, wert)); }
  // Kosten einer Steigerung von g.wert bis ziel, je Stufe: Praxispunkte decken zuerst die unteren Stufen;
  // durch Gold ersetzte EP (höchstens die Hälfte, 10 GS je EP) werden von oben nach unten verteilt, damit
  // eine Korrektur auf eine Zwischenstufe die zuletzt bezahlten Stufen samt ihrem Gold erstattet.
  function steigerKosten(g, ziel, pp, goldEP, belohnung) {
    const stufen = [];
    let ppRest = pp, te = 0;
    for (let z = g.wert + 1; z <= ziel; z++) {
      const t = teFuer(g.gruppe, z);
      if (t === null) break;
      const p = Math.min(ppRest, t), rest = t - p;
      ppRest -= p; te += t;
      stufen.push({ z, te: t, pp: p, ep: belohnung ? Math.ceil(rest * g.ep / 2) : rest * g.ep, gold: belohnung ? 0 : rest * 20 });
    }
    const epVoll = stufen.reduce((n, x) => n + x.ep, 0);
    const maxGold = belohnung ? 0 : fl(epVoll / 2);
    let g10 = Math.min(goldEP, maxGold);
    const ersetzt = g10;
    for (let i = stufen.length - 1; i >= 0 && g10 > 0; i--) {
      const r = Math.min(g10, stufen[i].ep);
      stufen[i].ep -= r; stufen[i].gold += r * 10; g10 -= r;
    }
    return { stufen, te, goldEP: ersetzt, maxGold, ep: stufen.reduce((n, x) => n + x.ep, 0), gold: stufen.reduce((n, x) => n + x.gold, 0) };
  }
  function steigernDialog(g, vorgabe = {}) {
    const sp = S.spiel;
    if (teFuer(g.gruppe, g.wert + 1) === null) return;
    const ziele = [];
    for (let z = g.wert + 1; teFuer(g.gruppe, z) !== null; z++) ziele.push(z);
    const ppVerf = sp.pp[g.key] || 0;
    let ziel = ziele.includes(vorgabe.ziel) ? vorgabe.ziel : ziele[0];
    const teBis = (z) => steigerKosten(g, z, 0, 0, false).te;
    let pp = Math.min(ppVerf, teBis(ziel)), goldEP = vorgabe.goldEP || 0, belohnung = false;
    // beim Wechsel des Ziels: so viel Gold statt EP eintragen, wie mindestens nötig ist
    const goldNoetig = () => { const k = steigerKosten(g, ziel, pp, 0, belohnung); return Math.min(k.maxGold, Math.max(0, k.ep - sp.ep)); };
    const beschr = fertigkeitBeschreibung(g.lname, g.waffe);
    fenster(`${g.titel}: von +${g.wert} steigern`, (zu, neu) => {
      const k = steigerKosten(g, ziel, pp, goldEP, belohnung);
      goldEP = k.goldEP;
      const { ep, gold, te } = k;
      const fehlt = [ep > sp.ep ? `${fmt(ep - sp.ep)} EP` : null, gold > sp.gold ? `${fmt(gold - sp.gold)} GS` : null].filter(Boolean);
      return [beschr,
        h("div", { class: "raster2" },
          feld("Steigern auf", h("select", { "aria-label": "Zielstufe", onchange: (ev) => { ziel = +ev.target.value; pp = Math.min(ppVerf, teBis(ziel)); goldEP = goldNoetig(); neu(); } },
            ziele.map((z) => h("option", { value: z, selected: z === ziel }, `+${z} (${teBis(z)} TE)`))))),
        h("table", { class: "kosten" }, h("tbody", {},
          kostenZeile("Trainingseinheiten", `${te} TE (${g.ep} EP je TE, 20 GS je TE)`),
          pp ? kostenZeile("davon mit Praxispunkten", `${pp} TE`) : null,
          goldEP ? kostenZeile("durch Gold ersetzt", `${fmt(goldEP)} EP (${fmt(goldEP * 10)} GS)`) : null,
          kostenZeile("Kosten", h("strong", {}, `${fmt(ep)} EP, ${fmt(gold)} GS`)),
          kostenZeile("Konto danach", `${fmt(sp.ep - ep)} EP, ${fmt(sp.gold - gold)} GS`, fehlt.length ? "fehlt" : ""))),
        h("div", { class: "raster2" },
          feld(`Praxispunkte einsetzen (vorhanden: ${ppVerf})`, h("input", { type: "number", class: "zahl", min: 0, max: Math.min(ppVerf, te), value: pp, disabled: !ppVerf,
            onchange: (ev) => { pp = Math.max(0, Math.min(ppVerf, te, zahl(ev.target.value) || 0)); neu(); } })),
          feld(`EP durch Gold ersetzen (höchstens ${fmt(k.maxGold)} EP, 10 GS je EP)`, h("input", { type: "number", class: "zahl breit", min: 0, max: k.maxGold, value: goldEP, disabled: !k.maxGold,
            onchange: (ev) => { goldEP = Math.max(0, Math.min(k.maxGold, zahl(ev.target.value) || 0)); neu(); } }))),
        h("label", { class: "schalter" }, h("input", { type: "checkbox", checked: belohnung, onchange: (ev) => { belohnung = ev.target.checked; if (belohnung) goldEP = 0; neu(); } }),
          " Kostenlose Ausbildung als Belohnung: halbe EP, kein Gold (Kodex S. 154)"),
        fehlt.length ? h("p", { class: "fehlt" }, `Es fehlen ${fehlt.join(" und ")}.`) : null,
        h("div", { class: "knopfreihe" },
          h("button", { type: "button", class: "haupt", disabled: fehlt.length > 0, onclick: () => {
            zu();
            buchen(`${g.titel} auf +${ziel}: ${te} TE` + (pp ? ` (${pp} PP)` : "") + ` – ${fmt(ep)} EP, ${fmt(gold)} GS` + (goldEP ? ` (${fmt(goldEP)} EP durch Gold)` : "") + (belohnung ? " (Belohnung)" : ""), (s) => {
              s.werte[g.key] = ziel; if (pp) s.pp[g.key] = (s.pp[g.key] || 0) - pp; s.ep -= ep; s.gold -= gold;
              for (const x of k.stufen) zahlungMerken(s, g.key, x.z, { ep: x.ep, gold: x.gold, pp: x.pp });
            }, { schluessel: g.key });
          } }, korb ? "Vormerken" : "Steigern"),
          h("button", { type: "button", onclick: zu }, "Abbrechen"))];
    }, beschr ? { breit: true } : {});
  }
  function lernDialog(e) {
    // e: { lname, gruppe, le (Leiteigenschaft), ep (EP je TE), waffe }
    const sp = S.spiel, t = L.te[e.gruppe], le = t.lernTE / 3;
    let spez = "", belohnung = false;
    const beschr = fertigkeitBeschreibung(e.lname, e.waffe);
    fenster(`${e.lname} neu lernen`, (zu, neu) => {
      const ep = t.lernTE * e.ep + elfZuschlag() * le;
      const gold = belohnung ? 0 : le * 200;
      const fehlt = [ep > sp.ep ? `${fmt(ep - sp.ep)} EP` : null, gold > sp.gold ? `${fmt(gold - sp.gold)} GS` : null].filter(Boolean);
      const mehrfach = MEHRFACH.includes(e.lname);
      const schonDa = gelernteListe().some((g) => g.lname === e.lname && (!mehrfach || g.titel.toLowerCase().includes(`(${spez.trim().toLowerCase()})`)));
      return [beschr,
        h("table", { class: "kosten" }, h("tbody", {},
          kostenZeile("Startwert", `+${t.start}` + (e.waffe ? "" : ` (${e.le})`)),
          kostenZeile("Lerneinheiten", `${le} LE (= ${t.lernTE} TE an EP${elfZuschlag() ? ", Elf +6 EP je LE" : ""}, 200 GS je LE)`),
          kostenZeile("Kosten", h("strong", {}, `${fmt(ep)} EP, ${fmt(gold)} GS`)),
          kostenZeile("Konto danach", `${fmt(sp.ep - ep)} EP, ${fmt(sp.gold - gold)} GS`, fehlt.length ? "fehlt" : ""))),
        e.waffe ? waffenTabelle(e.lname) : null,
        mehrfach ? feld(e.lname === "Landeskunde" ? "Land" : e.lname === "Überleben" ? "Gelände" : "Sprache bzw. Schrift",
          h("input", { type: "text", value: spez, onchange: (ev) => { spez = ev.target.value; neu(); } })) : null,
        info("Beim Lernen neuer Fertigkeiten kann kein Gold EP ersetzen, und Praxispunkte zählen nicht (Kodex S. 154)."),
        h("label", { class: "schalter" }, h("input", { type: "checkbox", checked: belohnung, onchange: (ev) => { belohnung = ev.target.checked; neu(); } }),
          " Kostenlose Ausbildung als Belohnung: kein Gold (Kodex S. 154)"),
        fehlt.length ? h("p", { class: "fehlt" }, `Es fehlen ${fehlt.join(" und ")}.`) : null,
        schonDa ? h("p", { class: "fehlt" }, mehrfach ? "Diese Angabe ist schon gelernt." : "Schon gelernt.") : null,
        h("div", { class: "knopfreihe" },
          h("button", { type: "button", class: "haupt", disabled: fehlt.length > 0 || schonDa || (mehrfach && !spez.trim()), onclick: () => {
            zu();
            buchen(`${e.lname}${spez ? " (" + spez.trim() + ")" : ""} gelernt (+${t.start}): ${le} LE – ${fmt(ep)} EP, ${fmt(gold)} GS` + (belohnung ? " (Belohnung)" : ""), (s) => {
              s.neu.push(e.waffe ? { name: e.lname, waffe: true, wert: t.start } : { name: e.lname, spez: spez.trim(), le: e.le, wert: t.start });
              zahlungMerken(s, lernSchluessel(e, spez.trim()), t.start, { ep, gold, pp: 0 });
              s.ep -= ep; s.gold -= gold;
            }, { schluessel: lernSchluessel(e, spez.trim()) });
          } }, korb ? "Vormerken" : "Lernen"),
          h("button", { type: "button", onclick: zu }, "Abbrechen"))];
    }, beschr ? { breit: true } : {});
  }
  // Werte und Beschreibung eines Zaubers. In Foundry liefert opts.zauberDetails die Daten aus dem Zauber-
  // Kompendium (nach dem Arkanum-Import mit Beschreibung); sonst bleibt es bei Stufe, Art und Ursprung.
  // lernen: { text, aktion } für den Knopf unten, null ohne Lernen.
  function zauberDetailFenster(name, gruppe, lernen) {
    const zi = zauberInfo(name, gruppe) || {};
    let d = { stufe: zi.stufe, art: zi.art, ursprung: zi.urspr }, laedt = typeof opts.zauberDetails === "function";
    const WERTE = [["stufe", "Stufe"], ["art", "Art"], ["ursprung", "Ursprung"], ["ap", "AP"], ["zauberdauer", "Zauberdauer"], ["reichweite", "Reichweite"],
      ["wirkungsziel", "Wirkungsziel"], ["wirkungsbereich", "Wirkungsbereich"], ["wirkungsdauer", "Wirkungsdauer"], ["agens", "Agens"], ["reagens", "Reagens"], ["material", "Material"]];
    fenster(`${name}${gruppe ? ` (${gruppe})` : ""}`, (zu, neu) => {
      if (laedt) {
        laedt = false;
        Promise.resolve(opts.zauberDetails(name, gruppe)).then((x) => { if (x) { d = Object.assign({}, d, x); neu(); } }, () => {});
      }
      const zeilen = WERTE.filter(([k]) => d[k] !== undefined && d[k] !== null && d[k] !== "" && d[k] !== "-").map(([k, t]) => kostenZeile(t, String(d[k])));
      return [
        zeilen.length ? h("table", { class: "kosten zauberwerte" }, h("tbody", {}, zeilen)) : null,
        d.beschreibung ? h("div", { class: "zauber-beschreibung", html: d.beschreibung })
          : info(FOUNDRY ? "Die Beschreibung steht nach dem Import des Arkanums (Regelwerk-PDF) im Kompendium." : "Beschreibung: siehe Arkanum."),
        h("div", { class: "knopfreihe" },
          lernen ? h("button", { type: "button", class: "haupt", onclick: () => { zu(); lernen.aktion(); } }, lernen.text) : null,
          h("button", { type: "button", onclick: zu }, "Schließen"))];
    }, { breit: true });
  }
  function zauberDialog(startGruppe, startName, vorgabe = {}) {
    const sp = S.spiel, gruppen = Object.keys(L.zauberKosten[S.klasse] || {});
    let name = startName || "", gruppe = startGruppe || gruppen[0], stufe = 1, art = "lehrer", pp = 0, goldEP = vorgabe.goldEP || 0, gescheitert = false, belohnung = false;
    let frei = false; // Zauber, der nicht in der Arkanum-Liste steht
    fenster("Zauber lernen", (zu, neu) => {
      const liste = ZAUBER.filter((z) => z.gruppe === gruppe).sort((a, b) => a.stufe - b.stufe || a.name.localeCompare(b.name, "de"));
      const ohneListe = !liste.length;
      const ausListe = !frei && !ohneListe;
      const zi = ausListe ? liste.find((z) => z.name === name) : null;
      if (ausListe && !zi) name = "";
      if (zi) stufe = zi.stufe;
      const schwarz = zi && zi.urspr === "schwarzmagisch";
      const sperre = zi && schwarz && S.rasse === "Elf" ? "Schwarze Magie: Elfen dürfen diesen Zauber nicht lernen." : zi && kenntZauber(zi.name, gruppe) ? "Diesen Zauber kennt der Charakter schon." : null;
      const le = STUFEN_LE[stufe - 1];
      const basis = zauberEP(gruppe);
      const ppVerf = sp.pp["Z:" + gruppe] || 0;
      const rolleMoeglich = !["Wundertaten", "Chaoswunder", "Zauberlieder"].includes(gruppe);
      if (!rolleMoeglich && art === "rolle") art = "lehrer";
      let ep, gold, maxGold = 0;
      if (art === "rolle") {
        ep = gescheitert ? 0 : Math.ceil(le * basis / 3) + (S.rasse === "Elf" ? 2 * le : 0);
        gold = 20; pp = 0; goldEP = 0;
      } else {
        pp = Math.min(pp, ppVerf, le);
        const rest = le - pp;
        const epVoll = rest * (basis + elfZuschlag());
        ep = belohnung ? Math.ceil(epVoll / 2) : epVoll;
        maxGold = belohnung ? 0 : fl(ep / 2);
        goldEP = Math.min(goldEP, maxGold);
        ep -= goldEP;
        gold = belohnung ? 0 : rest * 100 + goldEP * 10;
      }
      const fehlt = [ep > sp.ep ? `${fmt(ep - sp.ep)} EP` : null, gold > sp.gold ? `${fmt(gold - sp.gold)} GS` : null].filter(Boolean);
      return [
        h("div", { class: "raster2" },
          feld("Gruppe", h("select", { onchange: (ev) => { gruppe = ev.target.value; name = ""; pp = 0; neu(); } }, gruppen.map((g) => h("option", { value: g, selected: g === gruppe }, `${g} (${zauberEP(g) + elfZuschlag()} EP je LE)`)))),
          ausListe ? feld("Zauber (Arkanum)", h("select", { onchange: (ev) => { if (ev.target.value === "__frei") { frei = true; name = ""; } else name = ev.target.value; neu(); } },
            h("option", { value: "" }, "– Zauber wählen –"),
            liste.map((z) => h("option", { value: z.name, selected: z.name === name, disabled: kenntZauber(z.name, gruppe) || (z.urspr === "schwarzmagisch" && S.rasse === "Elf") },
              `${z.name} (Stufe ${z.stufe}${z.urspr === "schwarzmagisch" ? ", schwarzmagisch" : ""}${kenntZauber(z.name, gruppe) ? ", bekannt" : ""})`)),
            h("option", { value: "__frei" }, "Anderer Zauber (nicht in der Liste) …")))
            : feld("Name des Zaubers", h("div", { class: "inline" }, h("input", { type: "text", value: name, onchange: (ev) => { name = ev.target.value; neu(); } }),
              !ohneListe ? h("button", { type: "button", class: "mini", onclick: () => { frei = false; name = ""; neu(); } }, "aus Liste") : null),
              ohneListe ? `Für ${gruppe} enthält das Arkanum keine Zauber; Name und Stufe aus der Quelle eintragen.` : null),
          zi ? feld("Spruchstufe", h("strong", {}, `Stufe ${zi.stufe} (${le} LE)`), `${zi.art || ""}${zi.art ? "zauber, " : ""}Ursprung ${zi.urspr || "?"}`)
            : feld("Spruchstufe", h("select", { onchange: (ev) => { stufe = +ev.target.value; neu(); } }, STUFEN_LE.map((x, i) => h("option", { value: i + 1, selected: stufe === i + 1 }, `Stufe ${i + 1} (${x} LE)`)))),
          feld("Lernweg", h("select", { onchange: (ev) => { art = ev.target.value; neu(); } },
            h("option", { value: "lehrer", selected: art === "lehrer" }, "Lehrmeister / Selbststudium"),
            rolleMoeglich ? h("option", { value: "rolle", selected: art === "rolle" }, gruppe === "Dweomer" ? "Ogamstab" : "Spruchrolle") : null))),
        art === "lehrer" ? h("div", { class: "raster2" },
          feld(`Praxispunkte ${gruppe} (vorhanden: ${ppVerf}, 1 PP = 1 LE)`, h("input", { type: "number", class: "zahl", min: 0, max: Math.min(ppVerf, le), value: pp, disabled: !ppVerf,
            onchange: (ev) => { pp = Math.max(0, zahl(ev.target.value) || 0); neu(); } })),
          feld(`EP durch Gold ersetzen (höchstens ${fmt(maxGold)} EP, 10 GS je EP)`, h("input", { type: "number", class: "zahl breit", min: 0, max: maxGold, value: goldEP, disabled: !maxGold,
            onchange: (ev) => { goldEP = Math.max(0, zahl(ev.target.value) || 0); neu(); } }))) :
          h("label", { class: "schalter" }, h("input", { type: "checkbox", checked: gescheitert, onchange: (ev) => { gescheitert = ev.target.checked; neu(); } }),
            " Lernversuch gescheitert: keine EP, nur die 20 GS (Kodex S. 156)"),
        art === "lehrer" ? h("label", { class: "schalter" }, h("input", { type: "checkbox", checked: belohnung, onchange: (ev) => { belohnung = ev.target.checked; neu(); } }),
          " Kostenlose Ausbildung als Belohnung: halbe EP, kein Gold (Kodex S. 154)") : null,
        h("table", { class: "kosten" }, h("tbody", {},
          kostenZeile("Lerneinheiten", art === "rolle" ? `${le} LE, ein Drittel der EP, pauschal 20 GS` : `${le} LE${pp ? `, davon ${pp} mit PP` : ""}, 100 GS je LE`),
          kostenZeile("Kosten", h("strong", {}, `${fmt(ep)} EP, ${fmt(gold)} GS`)),
          kostenZeile("Konto danach", `${fmt(sp.ep - ep)} EP, ${fmt(sp.gold - gold)} GS`, fehlt.length ? "fehlt" : ""))),
        fehlt.length ? h("p", { class: "fehlt" }, `Es fehlen ${fehlt.join(" und ")}.`) : null,
        sperre ? h("p", { class: "fehlt" }, sperre) : null,
        h("div", { class: "knopfreihe" },
          h("button", { type: "button", class: "haupt", disabled: fehlt.length > 0 || !!sperre || (!name.trim() && !gescheitert), onclick: () => {
            zu();
            const wie = art === "rolle" ? (gruppe === "Dweomer" ? " vom Ogamstab" : " von Spruchrolle") : "";
            buchen(`${gescheitert ? "Lernversuch gescheitert: " : "Zauber gelernt: "}${name.trim() || "unbenannt"} (${gruppe}, Stufe ${stufe})${wie}` + (pp ? ` (${pp} PP)` : "") + ` – ${fmt(ep)} EP, ${fmt(gold)} GS`, (s) => {
              if (!gescheitert) s.neu.push({ name: name.trim(), zauber: true, gruppe, stufe });
              if (pp) s.pp["Z:" + gruppe] = (s.pp["Z:" + gruppe] || 0) - pp;
              s.ep -= ep; s.gold -= gold;
            }, { schluessel: null });
          } }, korb ? "Vormerken" : gescheitert ? "Versuch buchen" : "Lernen"),
          h("button", { type: "button", onclick: zu }, "Abbrechen"))];
    }, { breit: true });
  }

  function protokollListe(max) {
    const eintraege = S.spiel.protokoll.slice(0, max || Infinity);
    if (!eintraege.length) return info("Noch keine Buchungen.");
    return h("ol", { class: "protokoll-liste" }, eintraege.map((e, i) => h("li", {},
      h("span", {}, e.text),
      h("small", {}, new Date(e.zeit).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })),
      i === 0 ? h("button", { type: "button", class: "mini", onclick: rueckgaengig }, "Rückgängig") : null)));
  }
  function ansichtProtokoll() {
    return [kontoKacheln(), karte("Alle Buchungen", info("Die jeweils letzte Buchung lässt sich rückgängig machen, auch mehrmals hintereinander."), protokollListe())];
  }
  const lernAnzeige = (n) => String(n).replace(/:Sprache$/, " (Sprache)");
  // Gold statt EP (Kodex S. 154): beim Steigern und bei Zaubern bis zur Hälfte der EP, je EP 10 GS; nicht beim
  // Lernen neuer Fertigkeiten. Liefert die nötigen Gold-EP (0 = ohne Gold bezahlbar) oder null (auch so nicht).
  function goldStattEP(k) {
    const sp = S.spiel;
    if (k.ep <= sp.ep && k.gold <= sp.gold) return 0;
    const g = Math.max(0, k.ep - sp.ep);
    return g <= fl(k.ep / 2) && k.gold + g * 10 <= sp.gold ? g : null;
  }
  const mitGoldText = (k, g) => `${fmt(k.ep - g)} EP, ${fmt(k.gold + g * 10)} GS (${fmt(g)} EP durch Gold ersetzt)`;
  const kostenText = (k) => [k.le ? `${k.le} LE` : null, k.te ? `${k.te} TE` : null, `${fmt(k.ep)} EP`, `${fmt(k.gold)} GS`].filter(Boolean).join(", ");
  function lernlisteSteigern(g, k) {
    const ppText = k.pp ? ` (davon ${k.pp} TE mit Praxispunkten)` : "";
    lernenBestaetigen(g.titel, `+${k.ziel}`, kostenText(k) + ppText, () => {
      buchen(`${g.titel} auf +${k.ziel}: ${k.te} TE` + (k.pp ? ` (${k.pp} PP)` : "") + ` – ${fmt(k.ep)} EP, ${fmt(k.gold)} GS`, (s) => {
        s.werte[g.key] = k.ziel; if (k.pp) s.pp[g.key] = (s.pp[g.key] || 0) - k.pp; s.ep -= k.ep; s.gold -= k.gold;
        // je Stufe merken; Praxispunkte decken zuerst die unteren Stufen (wie bei der Berechnung)
        let ppRest = k.pp || 0;
        for (let z = g.wert + 1; z <= k.ziel; z++) {
          const te = teFuer(g.gruppe, z), pp = Math.min(ppRest, te), rest = te - pp;
          ppRest -= pp;
          zahlungMerken(s, g.key, z, { ep: rest * g.ep, gold: rest * 20, pp });
        }
      }, { schluessel: g.key });
    }, null, g);
  }
  function lernlisteNeu(x) {
    const { e } = x;
    const buche = (spez) => buchen(`${e.lname}${spez ? " (" + spez + ")" : ""} gelernt (+${x.start}): ${x.le} LE – ${fmt(x.ep)} EP, ${fmt(x.gold)} GS`, (s) => {
      s.neu.push(e.waffe ? { name: e.lname, waffe: true, wert: x.start } : { name: e.lname, spez, le: e.le, wert: x.start });
      s.ep -= x.ep; s.gold -= x.gold;
      zahlungMerken(s, lernSchluessel(e, spez), x.start, { ep: x.ep, gold: x.gold, pp: 0 });
    }, { schluessel: lernSchluessel(e, spez) });
    if (!MEHRFACH.includes(e.lname)) return lernenBestaetigen(lernAnzeige(e.lname), `+${x.start}`, kostenText(x), () => buche(""), e.waffe ? waffenTabelle(e.lname) : null, e);
    // Sprachen, Landeskunde, Überleben: Angabe im selben Fenster
    let spez = "";
    const art = e.lname === "Landeskunde" ? "Land" : e.lname === "Überleben" ? "Gelände" : "Sprache bzw. Schrift";
    const beschr = fertigkeitBeschreibung(e.lname, e.waffe);
    fenster("Lernen bestätigen", (zu, neuZ) => {
      const schonDa = spez.trim() && gelernteListe().some((g) => g.lname === e.lname && g.titel.toLowerCase().includes(`(${spez.trim().toLowerCase()})`));
      return [beschr, h("p", {}, `Willst du wirklich ${lernAnzeige(e.lname)} auf Stufe +${x.start} für ${kostenText(x)} lernen?`),
        feld(art, h("input", { type: "text", value: spez, oninput: (ev) => { spez = ev.target.value; }, onchange: () => neuZ() })),
        schonDa ? h("p", { class: "fehlt" }, "Diese Angabe ist schon gelernt.") : null,
        h("div", { class: "knopfreihe" },
          h("button", { type: "button", class: "haupt", onclick: () => { if (!spez.trim() || schonDa) return neuZ(); zu(); buche(spez.trim()); } }, korb ? "Vormerken" : "Ja, lernen"),
          h("button", { type: "button", onclick: zu }, "Nein"))];
    }, beschr ? { breit: true } : {});
  }
  // ---------------------------------------------------------------- Lernstern
  // Die Lerntabelle des Abenteurertyps als Stern: je Fertigkeit, Waffe und Zaubergruppe eine Perlenkette
  // vom Startwert bis zum Höchstwert, nach Bereichen in farbige Tortenstücke geordnet. Der Abstand zur
  // Mitte zeigt die Lernkosten (EP je TE), zwischen den Perlen steht, was die nächste Stufe kostet.
  // Midgard kennt keine Voraussetzungsketten zwischen Fertigkeiten; jeder kann alles lernen, nur zu
  // verschiedenen Preisen. Drei Zoomstufen: Bereiche, Fertigkeiten, Lernkosten. Gelernt wird über das
  // Lernfenster im Stern, das dieselben Rückfragen und Fenster wie früher die Lernlisten öffnet.
  // Sprachen, Landeskunde und Überleben: je gelernter Angabe eine eigene Kette, dazu eine für eine neue Angabe.
  // Bereiche nach den Fertigkeitslisten der Erschaffung (Kodex); wo eine Fertigkeit dort fehlt oder in
  // mehreren Listen steht, ist sie dem naheliegendsten Bereich zugeordnet (nur Anzeige, keine Regel).
  const BAUM_BEREICHE = {
    Alltag: ["Abrichten", "Bootfahren", "Erste Hilfe", "Glücksspiel", "Musizieren", "Seilkunst", "Wagenlenken", "Sprechen:Sprache", "Schreiben:Sprache"],
    Freiland: ["Naturkunde", "Pflanzenkunde", "Tierkunde", "Spurensuche", "Überleben"],
    Halbwelt: ["Akrobatik", "Balancieren", "Fälschen", "Gaukeln"],
    Kampf: ["Anführen", "Beidhändiger Kampf", "Betäuben", "Fechten", "Kampf in Vollrüstung", "Reiten", "Reiterkampf", "Scharfschießen"],
    "Körper": ["Athletik", "Geländelauf", "Klettern", "Laufen", "Meditieren", "Schwimmen", "Tauchen"],
    Sozial: ["Beredsamkeit", "Etikette", "Geschäftssinn", "Menschenkenntnis", "Verführen", "Verhören", "Verstellen"],
    Unterwelt: ["Fallen entdecken", "Fallenmechanik", "Gassenwissen", "Meucheln", "Schleichen", "Schlösser öffnen", "Stehlen", "Tarnen"],
    Wissen: ["Alchemie", "Astrologie", "Gerätekunde", "Heilkunde", "Landeskunde", "Lesen von Ogamstäben", "Lesen von Zauberschrift", "Orakelkunst", "Thaumagraphie", "Thaumalogie", "Wahrsagen", "Zauberkunde"],
  };
  // Reihenfolge im Uhrzeigersinn ab oben; die Farben (CSS-Klassen lsf-0 …) kommen aus dem Farbschema
  const STERN_BEREICHE = ["Kampf", "Waffen", "Körper", "Freiland", "Alltag", "Wissen", "Zauber", "Sozial", "Halbwelt", "Unterwelt", "Weitere"];
  // Ansicht des Sterns: gehört zur Sitzung, nicht zum Charakter. Ausschnitt als Anteil der Sterngröße,
  // damit er auch dann passt, wenn eine neue Kette (weitere Sprache) den Stern wachsen lässt.
  const sternAnsicht = { fx: 0, fy: 0, fw: 1, wahl: null, nav: null };
  // Lernsterne außerhalb der Wurzel (Reiter im Foundry-Bogen) zeichnen sich nach jeder Buchung sofort mit neu
  const baumBeobachter = new Set();
  function baumBereich(lname) {
    for (const [b, liste] of Object.entries(BAUM_BEREICHE)) if (liste.includes(lname)) return b;
    return "Weitere";
  }
  // Kosten einer einzelnen Stufe für das Lernfenster und die Beschriftung zwischen den Perlen
  const stufenKosten = (einheit, menge, pp, epJe, goldJe) => {
    const rest = menge - pp;
    return { aufwand: pp ? (rest ? `${pp} PP + ${rest} ${einheit}` : `${pp} PP`) : `${fmt(menge)} ${einheit}`,
      kurz: pp ? (rest ? `${fmt(rest)} ${einheit}` : `${pp} PP`) : `${fmt(menge)} ${einheit}`, ep: rest * epJe, gold: rest * goldJe, pp, menge };
  };
  // Ketten aller Fertigkeiten und Waffen: gelernte mit ihren Steigerungen, offene mit dem Lernknoten
  function baumZweige() {
    const sp = S.spiel, elf = S.rasse === "Elf";
    const leistbar = (k) => k.ep <= sp.ep && k.gold <= sp.gold;
    const kosten = (k) => kostenText(k) + (k.pp ? ` (davon ${k.pp} ${k.le ? "LE" : "TE"} mit Praxispunkten)` : "");
    const zweige = [];
    const gelernt = gelernteListe();
    for (const g of gelernt) {
      const t = L.te[g.gruppe], max = t.start + t.stufen.length, lernLE = t.lernTE / 3;
      const knoten = [];
      // Korrektur: auf eine niedrigere, im Spiel bezahlte Stufe zurücksetzen (nicht unter den Wert aus der Erschaffung)
      const zurueck = (w) => (w < g.wert && w >= g.basis ? { aktion: () => baumZuruecknehmen(g, w), titel: `Spielleitung: auf ${vz(w)} zurücksetzen, ${erstattungText(erstattung(g, w))} zurück` } : null);
      for (let w = Math.min(t.start, g.wert); w <= g.wert; w++) {
        const teW = teFuer(g.gruppe, w);
        knoten.push(Object.assign({ wert: w, art: "gelernt", titel: `${vz(w)} gelernt`, zusatz: "", korrektur: zurueck(w) },
          teW === null ? Object.assign(stufenKosten("LE", lernLE, 0, 3 * g.ep, 200), { ep: t.lernTE * g.ep }) : stufenKosten("TE", teW, 0, g.ep, 20)));
      }
      const ppVerf = sp.pp[g.key] || 0;
      let te = 0, erreichbar = true, erreichbarAnzahl = 0, goldKette = true, ppVorher = 0;
      for (let ziel = g.wert + 1; ziel <= max; ziel++) {
        const tStufe = teFuer(g.gruppe, ziel);
        if (tStufe === null) break;
        te += tStufe;
        const pp = Math.min(ppVerf, te), rest = te - pp;
        const stufe = stufenKosten("TE", tStufe, pp - ppVorher, g.ep, 20);
        ppVorher = pp;
        const k = { ziel, te, pp, ep: rest * g.ep, gold: rest * 20 };
        erreichbar = erreichbar && leistbar(k);
        const erste = ziel === g.wert + 1;
        // nur mit Gold statt EP bezahlbar (auch mehrere Stufen zusammen): eigener Knoten, öffnet das Fenster
        // mit dieser Zielstufe und dem nötigen Gold
        const gEP = !erreichbar && goldKette ? goldStattEP(k) : null;
        if (gEP) {
          erreichbarAnzahl++;
          knoten.push(Object.assign({ wert: ziel, art: "gold", titel: `${vz(ziel)}: ${tStufe} TE für diese Stufe; ${erste ? "" : "bis hierhin zusammen "}mit Gold statt EP ${mitGoldText(k, gEP)}`,
            zusatz: `${erste ? "Nur" : "Bis hierhin zusammen nur"} mit Gold statt EP bezahlbar: ${mitGoldText(k, gEP)}.`, aktion: () => steigernDialog(g, { ziel, goldEP: gEP }) }, stufe));
          continue;
        }
        if (!erreichbar) goldKette = false;
        const titel = `${vz(ziel)}: ${tStufe} TE für diese Stufe; ${erste ? "" : "bis hierhin zusammen "}${kosten(k)}`
          + (erreichbar ? "" : erste ? " (auch mit Gold statt EP nicht bezahlbar)" : " (noch nicht bezahlbar)");
        if (erreichbar) erreichbarAnzahl++;
        // Text im Lernfenster: ohne die Kosten dieser Stufe, die stehen dort schon in den Kacheln
        const zusatz = erste ? (erreichbar ? "" : "Auch mit Gold statt EP nicht bezahlbar.")
          : `Bis hierhin zusammen ${kosten(k)}${erreichbar ? "." : "; noch nicht bezahlbar."}`;
        knoten.push(Object.assign({ wert: ziel, art: erreichbar ? "lernbar" : "teuer", titel, zusatz, frei: erreichbar && !rest,
          aktion: erreichbar ? () => lernlisteSteigern(g, k) : erste ? () => steigernDialog(g) : null }, stufe));
      }
      zweige.push({ id: g.key, titel: lernAnzeige(g.titel), lname: g.lname, waffe: !!g.waffe, le: g.waffe ? null : g.le, gruppe: g.gruppe, ep: g.ep,
        wert: g.wert, gelernt: true, erreichbar: erreichbarAnzahl, knoten, ppV: ppVerf, ppTot: ppVerf - ppVorher, vergessen: g.imSpiel ? () => baumVergessen(g) : null,
        dialog: teFuer(g.gruppe, g.wert + 1) === null ? null : () => steigernDialog(g) });
    }
    const hat = new Set(gelernt.map((g) => (g.waffe ? "W:" : "F:") + g.lname));
    const offen = L.fertigkeiten.map((f) => ({ lname: f.name, gruppe: f.gruppe, le: f.le, ep: f.kosten[S.klasse] }))
      .concat(L.waffen.map((w) => ({ lname: w.name, gruppe: w.gruppe, le: "Gs", ep: L.waffenKosten[S.klasse], waffe: true })));
    for (const e of offen) {
      const mehrfach = MEHRFACH.includes(e.lname);
      if (hat.has((e.waffe ? "W:" : "F:") + e.lname) && !mehrfach) continue;
      const t = L.te[e.gruppe], le = t.lernTE / 3;
      const x = { e, start: t.start, le, ep: t.lernTE * e.ep + elfZuschlag() * le, gold: le * 200 };
      const grund = e.waffe ? waffenErlaubt(e.lname) : elf && K.elfenNie.includes(e.lname) ? "für Elfen nie lernbar" : null;
      const gesperrt = !!grund && (!e.waffe || /nicht nutzbar|nur für Zauberer/.test(grund));
      const ok = !gesperrt && leistbar(x);
      const knoten = [Object.assign({ wert: t.start, art: gesperrt ? "gesperrt" : ok ? "lernbar" : "teuer", neu: true,
        titel: gesperrt ? grund : `Neu lernen auf ${vz(t.start)}: ${kosten(x)}` + (ok ? "" : " (EP oder Gold reichen nicht)") + (grund && !gesperrt ? ` (${grund})` : ""),
        zusatz: gesperrt ? grund : [ok ? "" : "EP oder Gold reichen nicht.", grund ? `Hinweis: ${grund}.` : ""].filter(Boolean).join(" "),
        aktion: gesperrt ? null : ok ? () => lernlisteNeu(x) : () => lernDialog(e),
        // Spielleitung darf über Sperren hinweg lernen lassen, aber nur bezahlt (ausführliches Fenster mit Kosten)
        korrektur: gesperrt ? { aktion: () => lernDialog(e), titel: `Spielleitung: trotz Sperre lernen (${grund}); kostet ${kostenText(x)}` } : null },
      stufenKosten("LE", le, 0, 0, 200), { ep: x.ep })];
      t.stufen.forEach((te, i) => knoten.push(Object.assign({ wert: t.start + i + 1, art: gesperrt ? "gesperrt" : "spaeter",
        titel: `${vz(t.start + i + 1)}: ${te} TE (${fmt(te * e.ep)} EP, ${fmt(te * 20)} GS), erst nach dem Lernen`, zusatz: "Erst steigerbar, wenn die Fertigkeit gelernt ist." }, stufenKosten("TE", te, 0, e.ep, 20))));
      zweige.push({ id: (e.waffe ? "W:" : "F:") + e.lname + (mehrfach ? "|neu" : ""), titel: lernAnzeige(e.lname) + (mehrfach && hat.has("F:" + e.lname) ? " (weitere Angabe)" : ""),
        lname: e.lname, waffe: !!e.waffe, le: e.waffe ? null : e.le, gruppe: e.gruppe, ep: e.ep, wert: null, gelernt: false,
        erreichbar: ok ? 1 : 0, gesperrt, grund, knoten, ppV: 0, ppTot: 0, dialog: gesperrt ? null : () => lernDialog(e) });
    }
    return zweige;
  }
  // Zauber: je Zaubergruppe eine Kette, je Spruchstufe eine Perle (bekannt, lernbar, zu teuer)
  function baumZauber() {
    const sp = S.spiel, elf = S.rasse === "Elf";
    const zweige = [];
    for (const gruppe of Object.keys(L.zauberKosten[S.klasse] || {})) {
      const basis = zauberEP(gruppe);
      const liste = ZAUBER.filter((z) => z.gruppe === gruppe);
      if (basis === null || !liste.length) continue;
      const ppVerf = sp.pp["Z:" + gruppe] || 0;
      const stufen = [...new Set(liste.map((z) => z.stufe))].sort((a, b) => a - b);
      let bekanntGesamt = 0, erreichbar = 0;
      const knoten = stufen.map((st) => {
        const hier = liste.filter((z) => z.stufe === st);
        const bekannt = hier.filter((z) => kenntZauber(z.name, gruppe)).length;
        const frei = hier.filter((z) => !kenntZauber(z.name, gruppe) && !(elf && z.urspr === "schwarzmagisch")).length;
        const le = STUFEN_LE[st - 1], pp = Math.min(ppVerf, le), rest = le - pp;
        const k = { le, pp, ep: rest * (basis + elfZuschlag()), gold: rest * 100 };
        const ok = frei > 0 && k.ep <= sp.ep && k.gold <= sp.gold;
        const gEP = frei > 0 && !ok ? goldStattEP(k) : null;
        bekanntGesamt += bekannt;
        if (ok || gEP) erreichbar += frei;
        const art = ok ? "lernbar" : gEP ? "gold" : !frei ? (bekannt ? "gelernt" : "gesperrt") : bekannt ? "teilweise" : "teuer";
        return Object.assign({ wert: st, art, zahl: `${bekannt}/${hier.length}`, frei: ok && !rest,
          titel: `Spruchstufe ${st}: ${bekannt} von ${hier.length} bekannt; je Zauber ${gEP ? `mit Gold statt EP ${mitGoldText(k, gEP)}` : kostenText(k)}${pp ? ` (davon ${pp} LE mit Praxispunkten)` : ""}` + (frei && !ok && !gEP ? " (EP oder Gold reichen nicht)" : ""),
          aktion: frei ? () => zauberDialog(gruppe, hier.find((z) => !kenntZauber(z.name, gruppe))?.name, { goldEP: gEP || 0 }) : null },
        stufenKosten("LE", le, pp, basis + elfZuschlag(), 100));
      });
      zweige.push({ id: "Z:" + gruppe, titel: gruppe, zauber: true, ep: basis + elfZuschlag(), gelernt: bekanntGesamt > 0, erreichbar, knoten, ppV: ppVerf, ppTot: 0,
        dialog: () => zauberDialog(gruppe) });
    }
    return zweige;
  }
  // Alle Ketten des Sterns mit Bereich und Ring (Abstand zur Mitte nach den Kosten je TE bzw. LE).
  // Gesperrte Fertigkeiten sieht nur die Spielleitung (sie darf bezahlt trotzdem lernen lassen).
  function sternKetten() {
    const sl = darfVergeben();
    return baumZweige().concat(baumZauber()).filter((z) => !z.gesperrt || sl).map((z) => Object.assign(z, {
      bereich: z.zauber ? "Zauber" : z.waffe ? "Waffen" : baumBereich(z.lname),
      ring: Math.min(4, Math.max(1, Math.round(z.ep / (z.zauber ? 30 : 10)))),
    }));
  }
  // Korrektur durch die Spielleitung: nur Zurücknehmen, und zwar mit Erstattung. Werte steigen ausschließlich
  // über bezahltes Lernen. Erstattet wird, was laut Zahlungsbuch bezahlt wurde (EP, Gold, Praxispunkte);
  // für Stufen ohne Eintrag (vor dem Zahlungsbuch gelernt) gilt der Listenpreis. Werte aus der Erschaffung
  // (mit LE bezahlt) lassen sich hier nicht zurücknehmen, das geht in den Schritten der Erschaffung.
  function erstattung(g, bis) {
    const buch = S.spiel.zahlungen[g.key] || {};
    const e = { ep: 0, gold: 0, pp: 0, geschaetzt: 0 };
    for (let z = bis + 1; z <= g.wert; z++) {
      const b = buch[z];
      if (b) { e.ep += b.ep; e.gold += b.gold; e.pp += b.pp || 0; continue; }
      const te = teFuer(g.gruppe, z) || 0;
      e.ep += te * g.ep; e.gold += te * 20; e.geschaetzt++;
    }
    return e;
  }
  function erstattungText(e) {
    return [`${fmt(e.ep)} EP`, `${fmt(e.gold)} GS`, e.pp ? `${e.pp} PP` : null].filter(Boolean).join(", ");
  }
  const geschaetztText = (n) => (n ? ` Für ${n} ${n === 1 ? "Stufe" : "Stufen"} ist keine Zahlung erfasst (vor Version 0.9.10 gebucht), dafür gilt der Listenpreis.` : "");
  function baumZuruecknehmen(g, w) {
    if (!darfVergeben() || w >= g.wert || w < g.basis) return;
    const e = erstattung(g, w);
    frage("Korrektur (Spielleitung)", `${g.titel} von ${vz(g.wert)} auf ${vz(w)} zurücksetzen? Erstattet werden ${erstattungText(e)}.${geschaetztText(e.geschaetzt)} Die Korrektur steht im Protokoll und lässt sich rückgängig machen.`, "Zurücksetzen", () =>
      buchen(`Spielleitung: ${g.titel} von ${vz(g.wert)} auf ${vz(w)} zurückgesetzt, erstattet ${erstattungText(e)}`, (s) => {
        if (w === g.basis) delete s.werte[g.key]; else s.werte[g.key] = w;
        s.ep += e.ep; s.gold += e.gold;
        if (e.pp) s.pp[g.key] = (s.pp[g.key] || 0) + e.pp;
        const buch = s.zahlungen[g.key] || {};
        for (let z = w + 1; z <= g.wert; z++) delete buch[z];
      }));
  }
  // Im Spiel gelernte Fertigkeit ganz zurücknehmen: Lernkosten und alle Steigerungen werden erstattet
  function baumVergessen(g) {
    if (!darfVergeben() || !g.imSpiel) return;
    const e = erstattung(g, g.basis);
    const lern = (S.spiel.zahlungen[g.key] || {})[g.basis];
    if (lern) { e.ep += lern.ep; e.gold += lern.gold; }
    else {
      const t = L.te[g.gruppe], le = t.lernTE / 3;
      e.ep += t.lernTE * g.ep + elfZuschlag() * le; e.gold += le * 200; e.geschaetzt++;
    }
    const ppRest = S.spiel.pp[g.key] || 0;
    frage("Korrektur (Spielleitung)", `${g.titel} ganz zurücknehmen (${vz(g.wert)})? Erstattet werden ${fmt(e.ep)} EP und ${fmt(e.gold)} GS.${geschaetztText(e.geschaetzt)}${ppRest + e.pp ? ` Die ${ppRest + e.pp} Praxispunkte dieser Fertigkeit verfallen.` : ""} Die Korrektur steht im Protokoll und lässt sich rückgängig machen.`, "Zurücknehmen", () =>
      buchen(`Spielleitung: ${g.titel} zurückgenommen, erstattet ${fmt(e.ep)} EP, ${fmt(e.gold)} GS`, (s) => {
        const i = s.neu.indexOf(g.eintrag);
        if (i >= 0) s.neu.splice(i, 1);
        delete s.werte[g.key]; delete s.pp[g.key]; delete s.zahlungen[g.key];
        s.ep += e.ep; s.gold += e.gold;
      }));
  }
  const STERN_STATUS = { gelernt: "Gelernt", lernbar: "Jetzt lernbar", gold: "Mit Gold statt EP lernbar", teuer: "EP oder Gold reichen noch nicht",
    spaeter: "Erst nach dem Lernen", gesperrt: "Nicht lernbar", teilweise: "Teilweise bekannt" };
  /**
   * Lernstern als eigenständiges Element (für die Lernansicht hier und, mit extern, den Reiter
   * „Entwicklung“ im Foundry-Bogen). Zoom und gewählte Kette gehören zur Sitzung und überstehen das
   * Neuzeichnen. Buchungen laufen über buchen() und damit über das übliche Neuzeichnen und Speichern,
   * das externe Sterne mitnimmt.
   */
  function lernstern(extern = false) {
    const box = h("div", { class: "lernstern" });
    if (!klasse()) { box.append(info("Zuerst in der Erschaffung einen Abenteurertyp wählen.")); return box; }
    const A = sternAnsicht;
    const SLOT = 31, STEP = 66, BR = 12, LERN = 84, LUECKE = 1.6;
    const NS = "http://www.w3.org/2000/svg";
    const sv = (t, a = {}, ...kinder) => {
      const e = document.createElementNS(NS, t);
      for (const [k, v] of Object.entries(a)) if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v);
      for (const x of kinder.flat()) if (x !== null && x !== undefined && x !== false) e.append(x);
      return e;
    };
    const tx = (s, a) => { const e = sv("text", a); e.textContent = s; return e; };
    const farbe = (b) => `lsf-${Math.max(0, STERN_BEREICHE.indexOf(b))}`;
    const svg = sv("svg", { role: "img", "aria-label": "Lernstern: Fertigkeiten, Waffen und Zauber als Perlenketten" });
    const gGrund = sv("g"), gKetten = sv("g", { class: "ls-ketten" }), gText = sv("g");
    svg.append(gGrund, gKetten, gText);
    const kompass = h("div", { class: "ls-kompass", hidden: true });
    const fenster = h("section", { class: "ls-fenster", hidden: true, role: "dialog" });
    const knopf = (text, label, onclick) => h("button", { type: "button", "aria-label": label, title: label, onclick }, text);
    const buehne = h("div", { class: "ls-stern stufe-1" }, kompass, svg,
      h("div", { class: "ls-zoom" }, knopf("+", "Vergrößern", () => zoomUm(1 / 1.6)), knopf("−", "Verkleinern", () => zoomUm(1.6)), knopf("⌂", "Ganzen Stern zeigen", () => { A.nav = null; ganz(); })),
      fenster);
    const stufenKnoepfe = [[1, "I", "Bereiche"], [2, "II", "Fertigkeiten"], [3, "III", "Lernkosten"]].map(([n, z, t]) =>
      h("button", { type: "button", "data-stufe": n, onclick: () => stufeWaehlen(n) }, h("strong", {}, z), t));
    const pfadStufe = h("span"), pfadOrt = h("strong");
    const vollKnopf = h("button", { type: "button", class: "klein-knopf ls-vollbild-knopf", "aria-pressed": "false", onclick: () => vollbild(!vollHuelle) }, "Vollbild");
    const hinweise = h("div", { class: "ls-hinweise" });
    box.append(hinweise,
      h("div", { class: "ls-steuerung" }, h("div", { class: "ls-stufen", role: "group", "aria-label": "Zoomstufen" }, stufenKnoepfe),
        h("div", { class: "ls-pfad", "aria-live": "polite" }, pfadStufe, h("span", { "aria-hidden": "true" }, "›"), pfadOrt), vollKnopf),
      buehne,
      h("ul", { class: "ls-legende", "aria-label": "Legende" }, [["gelernt", "Gelernt"], ["lernbar", "Jetzt lernbar"], ["frei", "Mit Praxispunkten"], ["gold", "Mit Gold statt EP"], ["tot", "PP verfallen"], ["offen", "Später oder zu teuer"]]
        .map(([k, t]) => h("li", {}, h("i", { class: `ls-muster ${k}`, "aria-hidden": "true" }), t))));

    let ketten = [], sek = [], RS = 0, G = 1, M = 0, stufe = 1;
    const breite = () => svg.clientWidth || 0;
    const ansicht = () => ({ x: A.fx * G, y: A.fy * G, w: A.fw * G });
    const kette = (id) => ketten.find((k) => k.id === id);
    function setView() {
      const v = ansicht();
      svg.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${v.w}`);
      const px = breite() / v.w;
      stufe = px >= 0.75 ? 3 : px >= 0.39 ? 2 : 1;
      buehne.classList.remove("stufe-1", "stufe-2", "stufe-3");
      buehne.classList.add(`stufe-${stufe}`);
      if (stufe !== 3) schliesseFenster();
      kopf();
      lesbarkeit();
    }
    function zoomAuf(cx, cy, w) {
      if (!breite()) return;
      w = Math.min(G, Math.max(Math.min(G / 9, breite() / 2.4), w));
      if (w >= G) Object.assign(A, { fx: 0, fy: 0, fw: 1 });
      else Object.assign(A, { fw: w / G, fx: (cx - w / 2) / G, fy: (cy - w / 2) / G });
      setView();
    }
    const ganz = () => zoomAuf(M, M, G);
    const zoomUm = (f) => { const v = ansicht(); zoomAuf(v.x + v.w / 2, v.y + v.w / 2, v.w * f); };

    // Ketten im Uhrzeigersinn, je Bereich nach Preis und Name, Lücke zwischen den Bereichen; Kampf oben
    function anordnen() {
      const aktiv = STERN_BEREICHE.filter((b) => ketten.some((k) => k.bereich === b));
      const schritt = (Math.PI * 2) / (ketten.length + aktiv.length * LUECKE);
      let a = -Math.PI / 2;
      const liste = [];
      for (const b of aktiv) {
        const ks = ketten.filter((k) => k.bereich === b).sort((x, y) => x.ring - y.ring || x.titel.localeCompare(y.titel, "de"));
        const a0 = a; a += schritt * LUECKE / 2;
        for (const k of ks) { k.winkel = a + schritt / 2; a += schritt; }
        a += schritt * LUECKE / 2;
        liste.push({ b, a0, a1: a, ks });
      }
      const dreh = liste.length ? -(liste[0].a0 + liste[0].a1) / 2 - Math.PI / 2 : 0;
      for (const k of ketten) k.winkel += dreh;
      for (const s of liste) { s.a0 += dreh; s.a1 += dreh; }
      return liste;
    }
    const pt = (r, a) => [M + r * Math.cos(a), M + r * Math.sin(a)];
    const bogen = (ri, ro, a0, a1) => {
      const gross = a1 - a0 > Math.PI ? 1 : 0;
      const [ix0, iy0] = pt(ri, a0), [ox0, oy0] = pt(ro, a0), [ox1, oy1] = pt(ro, a1), [ix1, iy1] = pt(ri, a1);
      return `M${ix0} ${iy0} L${ox0} ${oy0} A${ro} ${ro} 0 ${gross} 1 ${ox1} ${oy1} L${ix1} ${iy1} A${ri} ${ri} 0 ${gross} 0 ${ix0} ${iy0} Z`;
    };
    function grund(RMAX) {
      const sp = S.spiel, kl = klasse();
      gGrund.replaceChildren(); gText.replaceChildren();
      for (let r = 1; r <= 4; r++) gGrund.append(sv("circle", { class: "ls-ring", cx: M, cy: M, r: RS + (r - 1) * STEP }));
      for (const s of sek) {
        const zone = sv("path", { class: `ls-zone ${farbe(s.b)}`, d: bogen(RS - 115, RMAX - 100, s.a0 + 0.008, s.a1 - 0.008), role: "button", tabindex: "-1", "aria-label": `Bereich ${s.b} öffnen`, "data-bereich": s.b });
        zone.addEventListener("click", () => wechselBereich(s.b));
        zone.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); wechselBereich(s.b); } });
        gGrund.append(zone);
        const r = RS - 30, [x0, y0] = pt(r, s.a0 + 0.012), [x1, y1] = pt(r, s.a1 - 0.012);
        gGrund.append(sv("path", { class: `ls-saum ${farbe(s.b)}`, d: `M${x0} ${y0} A${r} ${r} 0 ${s.a1 - s.a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1}` }));
        const [lx, ly] = pt(RS + 650, (s.a0 + s.a1) / 2);
        const t = tx(s.b, { x: lx, y: ly, class: `ls-bereichsname ${farbe(s.b)}` });
        t.addEventListener("click", () => wechselBereich(s.b));
        gText.append(t);
      }
      gGrund.append(sv("circle", { class: "ls-mitte", cx: M, cy: M, r: RS - 60 }), sv("circle", { class: "ls-mitte-innen", cx: M, cy: M, r: RS - 76 }));
      const ppSumme = summe(Object.values(sp.pp));
      gText.append(tx(kl.name, { x: M, y: M - 70, class: "ls-mitte-titel" }),
        tx(`${S.rasse !== "Mensch" ? S.rasse + " · " : ""}Grad ${aktGrad()}`, { x: M, y: M - 8, class: "ls-mitte-text ls-d0" }),
        tx(`${fmt(sp.ep)} EP · ${fmt(sp.gold)} GS${ppSumme ? ` · ${ppSumme} PP` : ""}`, { x: M, y: M + 48, class: "ls-mitte-text" }),
        tx("Erstlernen: LE, 200 GS je LE", { x: M, y: M + 110, class: "ls-mitte-klein" }),
        tx("Steigern: TE, 20 GS je TE", { x: M, y: M + 150, class: "ls-mitte-klein" }));
    }
    function zeichneKette(k) {
      const deg = (k.winkel * 180) / Math.PI;
      const gegen = `rotate(${-deg})`;
      const g = sv("g", { class: `ls-kette ${farbe(k.bereich)}${k.gesperrt ? " gesperrt" : ""}${k.gelernt ? " gelernt" : ""}`, "data-zweig": k.id, "data-bereich": k.bereich,
        transform: `translate(${M} ${M}) rotate(${deg})` });
      const v = sv("g", { transform: `translate(${RS + (k.ring - 1) * STEP} 0)` });
      g.append(v);
      g.addEventListener("click", (e) => { e.stopPropagation(); waehle(k.id); if (stufe === 2) fokusKette(k.id); });
      const xs = k.knoten.map((_, j) => LERN + j * STEP), ende = xs[xs.length - 1];
      const letzteG = k.knoten.reduce((n, p, j) => (p.art === "gelernt" || (k.zauber && p.art === "teilweise") ? j : n), -1);
      v.append(sv("line", { class: "ls-faden", x1: 0, y1: 0, x2: ende, y2: 0 }));
      if (letzteG >= 0) v.append(sv("line", { class: "ls-faden-gelernt", x1: 0, y1: 0, x2: xs[letzteG], y2: 0 }));
      // Praxispunkte als grüner Belag auf dem Faden, so weit sie Stufen bezahlen
      if (!k.zauber) k.knoten.forEach((p, j) => {
        if (!p.pp || !j) return;
        const x0 = xs[j - 1] + BR, x1 = xs[j - 1] + (xs[j] - xs[j - 1]) * (p.pp / p.menge);
        v.append(sv("line", { class: "ls-pp-belag", x1: x0, y1: 0, x2: Math.max(x0 + 2, Math.min(x1, xs[j] - BR)), y2: 0 }));
      });
      v.append(sv("path", { class: "ls-raute", d: "M-9 0 L0 -9 L9 0 L0 9 Z" }));
      if (k.ppV) v.append(sv("g", { class: "ls-pp-scheibe", transform: "translate(-30 0)" }, sv("circle", { r: 15 }), sv("g", { transform: gegen }, tx(k.ppV, {}))));
      k.knoten.forEach((p, j) => {
        const mx = j === 0 ? LERN / 2 + 4 : xs[j] - STEP / 2;
        const zustand = p.pp ? "pp" : p.art === "lernbar" || p.art === "gold" ? "lernbar" : p.art === "gelernt" ? "gelernt" : "offen";
        v.append(sv("g", { class: `ls-kosten ls-d2 ${zustand}`, transform: `translate(${mx} 0) ${gegen}`, "data-mx": mx, "data-deg": deg },
          tx(p.kurz, { y: -3 }), tx(`${fmt(p.gold)} GS`, { y: 11, class: "ls-gold" })));
        const art = p.frei ? "frei" : p.art;
        const pg = sv("g", { class: "ls-perle", transform: `translate(${xs[j]} 0)`, "data-art": art, "data-wert": p.wert, role: "button", tabindex: "-1",
          "aria-label": `${k.titel} ${k.zauber ? "Spruchstufe " + p.wert : vz(p.wert)}: ${STERN_STATUS[p.art] || ""}` });
        const los = (e) => { e.stopPropagation(); perleWaehlen(k.id, p.wert, true); };
        pg.addEventListener("click", los);
        pg.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); los(e); } });
        if (art === "lernbar" || art === "gold" || art === "frei") pg.append(sv("circle", { class: "ls-glanz", r: BR + 6 }));
        pg.append(sv("circle", { class: "k", r: BR }), sv("circle", { class: "ls-treffer", r: 25 }),
          sv("g", { class: "ls-wert ls-d2", transform: gegen }, tx(k.zauber ? p.zahl : vz(p.wert), {})));
        const titel = sv("title"); titel.textContent = `${k.titel} · ${p.titel}`; pg.append(titel);
        v.append(pg);
      });
      if (k.ppTot) v.append(sv("circle", { class: "ls-pp-tot", cx: ende, cy: 0, r: BR + 5 }));
      v.append(sv("g", { class: "ls-namengruppe", transform: `translate(${ende + BR + 30} 0) ${gegen}` },
        tx(k.titel, { class: "ls-name ls-d1" }),
        tx(k.gesperrt ? k.grund || "gesperrt" : `${k.ep} EP/${k.zauber ? "LE" : "TE"}`, { y: 20, class: "ls-name-extra ls-d2" }),
        k.ppTot ? tx(`${k.ppTot} PP verfallen`, { y: 38, class: "ls-pp-tot-text ls-d2" }) : null));
      return g;
    }
    function kompassBauen() {
      const r = 55, innen = 18, c = 60;
      const p = (rad, a) => [c + rad * Math.cos(a), c + rad * Math.sin(a)];
      const rad = sv("svg", { viewBox: "0 0 120 120", role: "group", "aria-label": "Bereiche des Lernsterns" });
      for (const s of sek) {
        const a = s.a0 + 0.009, b = s.a1 - 0.009, gross = b - a > Math.PI ? 1 : 0;
        const [x0, y0] = p(innen, a), [x1, y1] = p(r, a), [x2, y2] = p(r, b), [x3, y3] = p(innen, b);
        const pfad = sv("path", { class: `ls-kompass-stueck ${farbe(s.b)}`, d: `M${x0} ${y0} L${x1} ${y1} A${r} ${r} 0 ${gross} 1 ${x2} ${y2} L${x3} ${y3} A${innen} ${innen} 0 ${gross} 0 ${x0} ${y0} Z`,
          role: "button", tabindex: "0", "aria-label": `Bereich ${s.b} anzeigen`, "data-bereich": s.b });
        const t = sv("title"); t.textContent = s.b; pfad.append(t);
        pfad.addEventListener("click", (e) => { e.stopPropagation(); wechselBereich(s.b); });
        pfad.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); wechselBereich(s.b); } });
        rad.append(pfad);
      }
      rad.append(sv("circle", { class: "ls-kompass-kern", cx: c, cy: c, r: innen - 1 }), tx("", { x: c, y: c, class: "ls-kompass-text" }));
      kompass.replaceChildren(rad);
    }
    function bereichPunkt(name) {
      const s = sek.find((x) => x.b === name);
      if (!s) return null;
      const a = (s.a0 + s.a1) / 2;
      const enden = s.ks.map((k) => RS + (k.ring - 1) * STEP + LERN + (k.knoten.length - 1) * STEP + BR + 14);
      const r = Math.max(RS + 320, enden.reduce((n, x) => n + x, 0) / Math.max(1, enden.length) - 90);
      return pt(r, a);
    }
    function fokusBereich(name) {
      const p = bereichPunkt(name);
      if (!p) return;
      A.nav = name;
      zoomAuf(p[0], p[1], breite() / 0.57);
    }
    function fokusKette(id) {
      const k = kette(id);
      if (!k) return;
      waehle(id); A.nav = k.bereich;
      // so nah, dass Kosten lesbar sind; auf schmalen Bildschirmen nur knapp über der Schwelle zu Stufe III
      const w = breite() / Math.max(0.8, Math.min(1.95, breite() / 520));
      // Mitte: die nächste offene Perle, auf breiten Bildschirmen weiter außen, damit die ganze Kette passt
      const offen = Math.max(0, k.knoten.findIndex((p) => p.art !== "gelernt"));
      const mitte = Math.min(k.knoten.length - 1, Math.max(offen, Math.min(5, Math.floor(w / 2 / STEP) - 1)));
      const [x, y] = pt(RS + (k.ring - 1) * STEP + LERN + mitte * STEP, k.winkel);
      zoomAuf(x, y, w);
    }
    function wechselBereich(name) {
      if (!sek.some((s) => s.b === name)) return;
      schliesseFenster();
      if (stufe === 3) {
        const moeglich = ketten.filter((k) => k.bereich === name);
        const k = moeglich.find((x) => x.gelernt && x.erreichbar) || moeglich.find((x) => x.gelernt) || moeglich[0];
        if (k) return fokusKette(k.id);
      }
      fokusBereich(name);
    }
    function stufeWaehlen(n) {
      if (n === 1) { A.nav = null; ganz(); }
      else if (n === 2) fokusBereich(A.nav || kette(A.wahl)?.bereich || sek[0]?.b);
      else fokusKette(A.wahl || ketten[0]?.id);
    }
    function waehle(id) {
      A.wahl = id;
      for (const g of gKetten.children) g.classList.toggle("wahl", g.dataset.zweig === id);
      kopf();
      lesbarkeit();
    }
    // direkt: Klick auf eine sichtbare Perle in Stufe III, dann bleibt der Ausschnitt
    function perleWaehlen(id, wert, direkt = false) {
      waehle(id);
      if (stufe !== 3 || !direkt) fokusKette(id);
      zeigeFenster(id, wert);
    }
    function kopf() {
      for (const b of stufenKnoepfe) { const an = Number(b.dataset.stufe) === stufe; b.classList.toggle("aktiv", an); b.setAttribute("aria-pressed", String(an)); }
      const k = kette(A.wahl), ort = A.nav || k?.bereich || "";
      pfadStufe.textContent = ["Bereiche", "Fertigkeiten", "Lernkosten"][stufe - 1];
      pfadOrt.textContent = stufe === 1 ? "Bereich antippen oder heranzoomen" : stufe === 2 ? ort : `${ort} / ${k?.titel || ""}`;
      kompass.hidden = stufe === 1;
      for (const p of kompass.querySelectorAll(".ls-kompass-stueck")) p.classList.toggle("aktiv", p.dataset.bereich === ort);
      const kern = kompass.querySelector(".ls-kompass-text");
      if (kern) kern.textContent = ort.length > 10 ? ort.slice(0, 9) + "…" : ort;
    }
    // Vollbild: der Stern wandert in eine Hülle über allem (wie die Dialoge, aber darunter, damit
    // Nachfragen beim Lernen sichtbar bleiben); an der alten Stelle bleibt ein Platzhalter.
    let vollHuelle = null, vollPlatz = null, vollBeobachter = null;
    function vollbild(an) {
      if (an === !!vollHuelle) return;
      if (an) {
        vollPlatz = document.createComment("lernstern");
        box.before(vollPlatz);
        vollHuelle = h("div", { class: "midgard-cmt cmt-overlay ls-vollbild", role: "dialog", "aria-modal": "true", "aria-label": "Lernstern im Vollbild" }, box);
        document.body.append(vollHuelle);
        // Neuzeichnen des Bogens erzeugt einen neuen Stern an alter Stelle; dieser hier zeichnet sich selbst nach
        if (!extern) { vollBeobachter = () => (vollHuelle ? zeichne() : null); baumBeobachter.add(vollBeobachter); }
      } else {
        if (vollPlatz?.isConnected) vollPlatz.replaceWith(box); else box.remove();
        vollHuelle.remove();
        vollHuelle = vollPlatz = null;
        if (vollBeobachter) { baumBeobachter.delete(vollBeobachter); vollBeobachter = null; }
      }
      box.classList.toggle("ls-ist-vollbild", an);
      vollKnopf.textContent = an ? "Vollbild schließen" : "Vollbild";
      vollKnopf.setAttribute("aria-pressed", String(an));
      requestAnimationFrame(() => { if (box.isConnected) { setView(); if (an) vollKnopf.focus({ preventScroll: true }); } });
    }
    // kurze Angaben nicht mitten im Wort umbrechen („10 EP je TE“ bleibt zusammen)
    const zusammen = (t) => t.replace(/ /g, "\u00a0");
    let rueckFokus = null;
    function schliesseFenster() {
      if (fenster.hidden) return;
      fenster.hidden = true;
      if (rueckFokus?.isConnected) rueckFokus.focus?.({ preventScroll: true });
    }
    function zeigeFenster(id, wert) {
      const k = kette(id), p = k?.knoten.find((x) => x.wert === wert);
      if (!p) return;
      rueckFokus = document.activeElement;
      const sperre = sperren().lernen, sl = darfVergeben();
      const status = p.frei ? "Mit Praxispunkten lernbar" : STERN_STATUS[p.art] || "";
      const tun = (f) => () => { schliesseFenster(); f(); };
      const haupttext = p.art === "lernbar" ? (k.zauber ? "Zauber auswählen" : p.neu ? "Lernen" : "Steigern")
        : p.art === "gold" ? (k.zauber ? "Zauber auswählen (Gold statt EP)" : "Mit Gold statt EP steigern")
          : k.zauber ? "Zauber auswählen" : "Ausführliches Fenster (Belohnung, Gold)";
      const kann = p.aktion && !sperre;
      const zu = h("button", { type: "button", class: "ls-zu", "aria-label": "Lernfenster schließen", onclick: () => schliesseFenster() }, "×");
      fenster.className = `ls-fenster ${farbe(k.bereich)}`;
      fenster.setAttribute("aria-label", `Lernen: ${k.titel}`);
      fenster.replaceChildren(...[
        h("div", { class: "ls-fenster-kopf" }, h("strong", {}, k.titel), zu),
        h("p", { class: "ls-fenster-unter" }, [k.bereich, k.zauber ? `Spruchstufe ${p.wert}` : vz(p.wert), status].filter(Boolean).join(" · ")),
        h("div", { class: "ls-fenster-kosten" }, [["Aufwand", p.aufwand], ["EP", fmt(p.ep)], ["Gold", `${fmt(p.gold)} GS`]].map(([t, w]) => h("div", {}, h("small", {}, t), h("b", {}, w)))),
        (p.zusatz ?? p.titel) ? h("p", { class: "ls-fenster-text" }, p.zusatz ?? p.titel) : null,
        h("p", { class: "ls-fenster-merkmale" }, [k.le ? `Leiteigenschaft ${k.le}` : null, k.gruppe ? `Steigerungsgruppe ${k.gruppe}` : null, `${k.ep} EP je ${k.zauber ? "LE" : "TE"}`, k.ppV ? `${k.ppV} PP` : null].filter(Boolean).map(zusammen).join(" · ")),
        h("button", { type: "button", class: `ls-lernen${p.frei ? " frei" : ""}`, disabled: !kann, onclick: kann ? tun(p.aktion) : null },
          kann ? haupttext : sperre ? "Lernen ist gesperrt" : p.art === "gelernt" ? "Bereits gelernt" : status),
        sperre ? h("p", { class: "ls-fenster-text warnung" }, sperre) : null,
        sl && p.korrektur ? h("button", { type: "button", class: "ls-korrektur", onclick: tun(p.korrektur.aktion) }, p.korrektur.titel) : null,
        sl && k.vergessen && p.art === "gelernt" ? h("button", { type: "button", class: "ls-vergessen", onclick: tun(k.vergessen) }, "Spielleitung: ganz zurücknehmen, Lernkosten und Steigerungen werden erstattet") : null].filter(Boolean));
      fenster.hidden = false;
      requestAnimationFrame(() => { fenster.scrollIntoView?.({ block: "nearest" }); zu.focus({ preventScroll: true }); });
    }
    // Beschriftung je Zoomstufe ohne Überlappung: was keinen Platz hat, wird ausgeblendet (bleibt über
    // die Perlen und das Lernfenster erreichbar). Schriftgrößen in Bildschirmpixeln, nicht mitskaliert.
    let lesbarFrame = 0;
    function lesbarkeit() {
      cancelAnimationFrame(lesbarFrame);
      lesbarFrame = requestAnimationFrame(() => {
        const wurzelRect = svg.getBoundingClientRect();
        if (!wurzelRect.width || !box.isConnected) return;
        const skala = breite() / ansicht().w;
        const geschuetzt = [buehne.querySelector(".ls-zoom")?.getBoundingClientRect()];
        if (!kompass.hidden) geschuetzt.push(kompass.getBoundingClientRect());
        const schneidet = (a, b, luft = 3) => a && b && a.width > 0 && b.width > 0 && a.left < b.right + luft && a.right > b.left - luft && a.top < b.bottom + luft && a.bottom > b.top - luft;
        const drin = (r, rand = 5) => r.width > 1 && r.height > 1 && r.left >= wurzelRect.left + rand && r.right <= wurzelRect.right - rand && r.top >= wurzelRect.top + rand && r.bottom <= wurzelRect.bottom - rand;
        const verdeckt = (r) => geschuetzt.some((p) => schneidet(r, p, 5));
        const gruppen = [...gKetten.children];
        const gewaehlt = gruppen.find((g) => g.dataset.zweig === A.wahl);
        const namen = [...gText.querySelectorAll(".ls-bereichsname")];
        for (const n of namen) { n.style.display = ""; if (stufe === 1) n.style.fontSize = Math.min(20, Math.max(13, breite() * 0.038)) / skala + "px"; }
        for (const g of gruppen) {
          const gleich = !A.nav || g.dataset.bereich === A.nav;
          g.classList.toggle("wahl", g === gewaehlt);
          g.classList.toggle("anderer-bereich", stufe >= 2 && !gleich);
          g.classList.toggle("nicht-gewaehlt", stufe === 3 && g !== gewaehlt);
          for (const p of g.querySelectorAll(".ls-perle")) p.setAttribute("tabindex", stufe === 3 && g === gewaehlt ? "0" : "-1");
          for (const n of g.querySelectorAll(".ls-name")) { n.style.display = ""; if (stufe >= 2) n.style.fontSize = (stufe === 2 ? 15 : 14) / skala + "px"; }
          for (const e of g.querySelectorAll(".ls-kosten, .ls-wert")) e.style.display = "";
        }
        for (const z of gGrund.querySelectorAll(".ls-zone")) z.setAttribute("tabindex", stufe === 1 ? "0" : "-1");
        if (stufe === 1) {
          const belegt = [];
          for (const n of namen) {
            const r = n.getBoundingClientRect();
            if (!drin(r, 3) || verdeckt(r) || belegt.some((b) => schneidet(r, b, 4))) n.style.display = "none"; else belegt.push(r);
          }
          return;
        }
        if (stufe === 2) {
          const belegt = [];
          const kandidaten = gruppen.filter((g) => !A.nav || g.dataset.bereich === A.nav).sort((a, b) => (a === gewaehlt ? -1 : b === gewaehlt ? 1 : 0));
          for (const g of kandidaten) {
            const n = g.querySelector(".ls-name");
            if (!n) continue;
            const r = n.getBoundingClientRect();
            if (!drin(r, 8) || verdeckt(r) || belegt.some((b) => schneidet(r, b, 6))) n.style.display = "none"; else belegt.push(r);
          }
          return;
        }
        // Stufe III: nur die gewählte Kette beschriften; sie kommt nach oben, damit Nachbarn nichts überdecken
        if (!gewaehlt) return;
        if (gKetten.lastElementChild !== gewaehlt) gKetten.append(gewaehlt);
        const kosten = [...gewaehlt.querySelectorAll(".ls-kosten")];
        const perlen = [...gewaehlt.querySelectorAll(".ls-perle")];
        const perlRects = perlen.map((p) => p.querySelector("circle.k")?.getBoundingClientRect()).filter(Boolean);
        const belegt = [];
        for (const w of gewaehlt.querySelectorAll(".ls-wert text")) w.style.fontSize = 13 / skala + "px";
        for (const lab of kosten) {
          const zeilen = [...lab.querySelectorAll("text")];
          zeilen.forEach((t, i) => { t.style.fontSize = (i === 0 ? 14 : 12) / skala + "px"; t.setAttribute("y", String((i === 0 ? -3 : 13) / skala)); });
          const mx = Number(lab.dataset.mx), deg = Number(lab.dataset.deg);
          let ok = false;
          for (const px of [32, -32, 45, -45, 60, -60]) {
            lab.setAttribute("transform", `translate(${mx} ${px / skala}) rotate(${-deg})`);
            lab.style.display = "";
            const r = lab.getBoundingClientRect();
            if (!drin(r, 6) || verdeckt(r) || belegt.some((b) => schneidet(r, b, 5)) || perlRects.some((b) => schneidet(r, b, 7))) continue;
            belegt.push(r); ok = true; break;
          }
          if (!ok) lab.style.display = "none";
        }
        // Kettenname: hinter der letzten Perle, sonst neben der äußersten sichtbaren Perle
        const name = gewaehlt.querySelector(".ls-name");
        if (name) {
          const ng = name.parentNode, deg = Number(kosten[0]?.dataset.deg || 0);
          name.style.fontSize = 17 / skala + "px"; name.style.display = "";
          const xs = perlen.map((b) => Number((b.getAttribute("transform").match(/translate\(([-\d.]+)/) || [])[1])).filter((x) => !isNaN(x));
          const kandidaten = [[xs[xs.length - 1] + BR + 26 / skala, 0]];
          for (const x of xs.slice().reverse()) for (const dy of [-30, 30, -44, 44]) kandidaten.push([x, dy / skala]);
          let gesetzt = false;
          for (const [x, y] of kandidaten) {
            ng.setAttribute("transform", `translate(${x} ${y}) rotate(${-deg})`);
            const r = name.getBoundingClientRect();
            if (!drin(r, 6) || verdeckt(r) || belegt.some((b) => schneidet(r, b, 4)) || perlRects.some((b) => schneidet(r, b, 4))) continue;
            belegt.push(r); gesetzt = true; break;
          }
          if (!gesetzt) ng.setAttribute("transform", `translate(${kandidaten[0][0]} 0) rotate(${-deg})`);
        }
      });
    }
    // Zoom mit Rad und zwei Fingern, Verschieben mit einem Finger bzw. der Maus
    const punkt = (e) => { const r = svg.getBoundingClientRect(), v = ansicht(); return [v.x + ((e.clientX - r.left) / r.width) * v.w, v.y + ((e.clientY - r.top) / r.height) * v.w]; };
    const setzeAnsicht = (x, y, w) => { if (w >= G) Object.assign(A, { fx: 0, fy: 0, fw: 1 }); else Object.assign(A, { fx: x / G, fy: y / G, fw: w / G }); setView(); };
    svg.addEventListener("wheel", (e) => {
      if (!breite()) return;
      e.preventDefault();
      const v = ansicht(), [px, py] = punkt(e), f = e.deltaY < 0 ? 1 / 1.2 : 1.2;
      const w = Math.min(G, Math.max(Math.min(G / 9, breite() / 2.4), v.w * f)), q = w / v.w;
      setzeAnsicht(px - (px - v.x) * q, py - (py - v.y) * q, w);
    }, { passive: false });
    const zeiger = new Map();
    let zug = null, kneifen = null;
    const kneifStand = () => {
      const a = [...zeiger.values()];
      if (a.length !== 2) return null;
      return { abstand: Math.max(1, Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y)), mx: (a[0].x + a[1].x) / 2, my: (a[0].y + a[1].y) / 2 };
    };
    svg.addEventListener("pointerdown", (e) => {
      zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const v = ansicht();
      if (zeiger.size === 2) {
        const st = kneifStand(), r = svg.getBoundingClientRect();
        kneifen = { ...st, w: v.w, ax: v.x + ((st.mx - r.left) / r.width) * v.w, ay: v.y + ((st.my - r.top) / r.height) * v.w };
        zug = null;
      } else if (zeiger.size === 1 && v.w < G) zug = { id: e.pointerId, x: e.clientX, y: e.clientY, ax: v.x, ay: v.y, bewegt: false };
    });
    svg.addEventListener("pointermove", (e) => {
      if (!zeiger.has(e.pointerId)) return;
      zeiger.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (zeiger.size === 2 && kneifen) {
        const st = kneifStand(), r = svg.getBoundingClientRect();
        const w = Math.min(G, Math.max(Math.min(G / 9, breite() / 1.08), (kneifen.w * kneifen.abstand) / st.abstand));
        setzeAnsicht(kneifen.ax - ((st.mx - r.left) / r.width) * w, kneifen.ay - ((st.my - r.top) / r.height) * w, w);
        return;
      }
      if (!zug || zug.id !== e.pointerId) return;
      const dx = e.clientX - zug.x, dy = e.clientY - zug.y;
      if (!zug.bewegt && Math.hypot(dx, dy) < 6) return;
      if (!zug.bewegt) { zug.bewegt = true; try { svg.setPointerCapture(e.pointerId); } catch (err) { /* nicht überall möglich */ } }
      const f = ansicht().w / svg.getBoundingClientRect().width;
      setzeAnsicht(zug.ax - dx * f, zug.ay - dy * f, ansicht().w);
    });
    const zeigerFertig = (e) => {
      zeiger.delete(e.pointerId);
      if (zug?.id === e.pointerId) zug = null;
      if (zeiger.size < 2) kneifen = null;
      if (zeiger.size === 1) { const [id, p] = [...zeiger.entries()][0], v = ansicht(); zug = { id, x: p.x, y: p.y, ax: v.x, ay: v.y, bewegt: false }; }
    };
    svg.addEventListener("pointerup", zeigerFertig);
    svg.addEventListener("pointercancel", zeigerFertig);
    box.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (!fenster.hidden) { schliesseFenster(); e.preventDefault(); e.stopPropagation(); return; }
        if (vollHuelle) { vollbild(false); e.preventDefault(); e.stopPropagation(); return; }
        if (stufe === 3) { fokusBereich(A.nav || sek[0]?.b); e.preventDefault(); }
        else if (stufe === 2) { A.nav = null; ganz(); e.preventDefault(); }
      }
    });
    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(() => { if (!box.isConnected && ro.angezeigt) { ro.disconnect(); return; } ro.angezeigt = true; setView(); });
      ro.observe(svg);
    }

    function zeichne() {
      const sp = S.spiel;
      fenster.hidden = true;
      ketten = sternKetten();
      const anzahlBereiche = new Set(ketten.map((k) => k.bereich)).size;
      RS = Math.max(300, Math.round(((ketten.length + anzahlBereiche * LUECKE) * SLOT) / (Math.PI * 2)));
      const RMAX = RS + 3 * STEP + LERN + 13 * STEP + 260;
      G = RMAX * 2; M = RMAX;
      sek = anordnen();
      grund(RMAX);
      gKetten.replaceChildren(...ketten.map(zeichneKette));
      if (!kette(A.wahl)) A.wahl = (ketten.find((k) => k.gelernt && k.erreichbar) || ketten.find((k) => k.gelernt) || ketten[0])?.id ?? null;
      kompassBauen();
      const sperre = sperren().lernen;
      hinweise.replaceChildren(
        sperre ? h("div", { class: "sperre-hinweis warnung" }, sperre) : "",
        // Das Startgeld zählt auf dem Bogen schon zum Gold, im Konto steht es aber erst nach dem Einkauf
        einkaufLaeuft() && einkaufRest() > 0 ? h("div", { class: "sperre-hinweis warnung ls-startgeld-hinweis" },
          h("p", {}, `Das Startgeld (${geld(einkaufRest())}) steht noch nicht im Konto, weil der Einkauf der Startausrüstung läuft. Darum rechnet der Stern mit ${fmt(sp.gold)} GS.`),
          h("button", { type: "button", class: "klein-knopf", onclick: () => frage("Einkauf abschließen?", `${geld(einkaufRest())} Startgeld gehen ins Konto; die Startausrüstung lässt sich danach nicht mehr ändern.`, "Ja, abschließen", () => { einkaufAbschliessen(); zeichne(); }) }, "Einkauf jetzt abschließen")) : "");
      setView();
    }
    zeichne();
    // für Tests und Tastatur: Kette in Stufe III zeigen, Perle öffnen
    box.lernstern = { fokusKette, fokusBereich, perleWaehlen, ganz, stufe: () => stufe, vollbild };
    if (extern) { const beobachter = () => (box.isConnected ? zeichne() : baumBeobachter.delete(beobachter)); baumBeobachter.add(beobachter); }
    return box;
  }
  // ---------------------------------------------------------------- Lern-Wizard (Handy)
  // Auf dem Handy ist der Lernstern zu unübersichtlich; dort wird stattdessen in drei Schritten gelernt:
  // Vorbereitung (Konto und Praxispunkte), Auswahl (Liste nach Bereichen mit Suche) und Lernjournal.
  // Gelernt wird über den Lernkorb: Vormerken zieht sofort vom Konto ab, die Auswahl rechnet gegen den
  // Rest; „Lernen abschließen“ bucht alles. Kosten, Sperren und Lernfenster kommen aus dem Stern
  // (sternKetten), der Wizard ist nur eine andere Darstellung.
  // Die Ansicht gehört zur Sitzung und übersteht das Neuzeichnen nach einer Buchung.
  const wizardAnsicht = { schritt: "start", reiter: "steigern", suche: "", bereich: "", bezahlbar: true, kette: null, seit: null, meldung: null, papier: null, papierFehler: null };
  const WIZARD_SCHRITTE = [["start", "Vorbereitung"], ["auswahl", "Auswahl"], ["journal", "Lernjournal"]];
  const wizardBeschreibungen = new Map();   // Kodex-Text je Kette, nur einmal geladen
  // Nächster sinnvoller Lernschritt einer Kette: bei Gelerntem die nächste Stufe, sonst der Lernknoten,
  // bei Zaubern die erste Spruchstufe, in der es noch etwas zu lernen gibt (bezahlbar vor zu teuer)
  function wizardNaechster(z) {
    if (z.zauber) return z.knoten.find((k) => ["lernbar", "gold"].includes(k.art)) || z.knoten.find((k) => k.aktion) || null;
    if (!z.gelernt) return z.knoten[0];
    return z.knoten.find((k) => k.wert > z.wert && ["lernbar", "gold", "teuer"].includes(k.art)) || null;
  }
  const wizardBezahlbar = (k) => !!k && ["lernbar", "gold"].includes(k.art);
  function lernwizard(extern = false, wopt = {}) {
    const A = wizardAnsicht;
    if (A.seit === null) A.seit = new Date().toISOString();
    const box = h("div", { class: "lw" });
    const nachOben = () => { const c = box.closest(".ma-scroll, .ma-inhalt, .window-content"); if (c) c.scrollTop = 0; else box.scrollIntoView?.({ block: "start" }); };
    const gehe = (schritt) => {
      if (A.schritt === "start" && schritt !== "start") { A.papier = null; A.papierFehler = null; } // nicht übernommene Eingaben verwerfen
      A.schritt = schritt; A.kette = null; A.meldung = null; zeichne(); nachOben();
    };
    const zelle = (titel, wert, klein) => h("div", { class: "lw-zelle" }, h("span", {}, titel), h("strong", {}, wert), h("small", {}, klein));
    const ppSumme = () => ppSummeVon(S.spiel);
    const vorgemerkt = () => (korb ? korb.eintraege : []);
    // mit Vorgemerktem: was übrig bleibt, darunter der Stand vorher
    const kontoZeile = () => {
      const b = vorgemerkt().length ? korb.basis : null;
      return h("div", { class: "lw-konto" + (b ? " mit-korb" : "") },
        zelle("Erfahrung", fmt(S.spiel.ep), b ? `von ${fmt(b.ep)} EP` : "EP verfügbar"),
        zelle("Vermögen", fmt(S.spiel.gold), b ? `von ${fmt(b.gold)} GS` : "GS verfügbar"),
        zelle("Praxis", fmt(ppSumme()), b ? `von ${fmt(ppSummeVon(b))} PP` : "PP gesamt"));
    };
    const journalEintraege = () => (korb ? korb.basis : S.spiel).protokoll.filter((e) => e.zeit && e.zeit >= A.seit);
    // Lernfenster aus dem Wizard: was dort gebucht würde, kommt in den Korb
    const imKorb = (aktion) => () => { korbOeffnen(); aktion(); };
    const kopfText = {
      start: ["Schritt 1 · Vorbereitung", "Stand vom Papierbogen", "Übertrage Erfahrungspunkte, Gold und Praxispunkte von deinem Papierbogen."],
      auswahl: ["Schritt 2 · Auswahl", "Was möchtest du lernen?", null],
      journal: ["Schritt 3 · Lernjournal", "Deine Entwicklung", "Vorgemerktes ist schon vom Konto abgezogen und lässt sich wieder entfernen. Gebucht wird es erst mit „Lernen abschließen“."],
    };

    function kopf() {
      const [ober, titel, text] = kopfText[A.schritt];
      const kl = klasse();
      return h("header", { class: "lw-kopf" },
        h("nav", { class: "lw-schritte", "aria-label": "Schritte" }, WIZARD_SCHRITTE.map(([id, t], i) =>
          h("button", { type: "button", class: A.schritt === id ? "aktiv" : null, title: t, "aria-label": `Schritt ${i + 1}: ${t}`, "aria-current": A.schritt === id ? "step" : null, "data-schritt": id, onclick: () => gehe(id) },
            h("b", {}, String(i + 1)), h("span", {}, " " + t)))),
        h("div", { class: "lw-ober" }, ober),
        h("h2", {}, titel),
        h("p", { class: "lw-unter" }, text || [kl ? kl.name : null, S.rasse, `Grad ${aktGrad()}`].filter(Boolean).join(" · ")));
    }

    // Schritt 1: Stand vom Papierbogen übernehmen. Am Tisch führt der Spieler EP, Gold und Praxispunkte auf Papier;
    // er trägt sie hier selbst ein (anders als im Werkzeug, wo das nur die Spielleitung darf). Übernommen wird
    // erst mit „Fertigkeiten ansehen“, als eine Buchung im Protokoll (für die Spielleitung sichtbar, rückgängig zu
    // machen). Angezeigt wird der Stand ohne Vorgemerktes: Der Papierbogen ist ja noch nicht geändert.
    function papierStand() {
      const b = korb ? korb.basis : S.spiel;
      return { ep: b.ep || 0, gold: b.gold || 0, pp: Object.fromEntries(Object.entries(b.pp || {}).filter(([, n]) => n > 0)) };
    }
    function ppZiele() {
      const ziele = mitBasis(gelernteListe).map((g) => ({ key: g.key, titel: lernAnzeige(g.titel) }));
      if (kannZaubern()) for (const gr of Object.keys(L.zauberKosten[S.klasse] || {})) ziele.push({ key: "Z:" + gr, titel: "Zaubern: " + gr });
      return ziele.sort((x, y) => x.titel.localeCompare(y.titel, "de"));
    }
    function papierUebernehmen() {
      const p = A.papier, alt = papierStand();
      if (!p) return true;
      const fehler = [];
      if (!Number.isInteger(p.ep) || p.ep < 0) fehler.push("EP als ganze Zahl ab 0");
      if (!Number.isFinite(p.gold) || p.gold < 0) fehler.push("Gold ab 0");
      if (Object.values(p.pp).some((n) => !Number.isInteger(n) || n < 0)) fehler.push("Praxispunkte als ganze Zahlen ab 0");
      if (fehler.length) { A.papierFehler = `Bitte prüfen: ${fehler.join(", ")}.`; return false; }
      const namen = Object.fromEntries(ppZiele().map((z) => [z.key, z.titel]));
      const teile = [];
      if (p.ep !== alt.ep) teile.push(`EP ${fmt(alt.ep)} → ${fmt(p.ep)}`);
      if (p.gold !== alt.gold) teile.push(`GS ${fmt(alt.gold)} → ${fmt(p.gold)}`);
      for (const k of new Set([...Object.keys(alt.pp), ...Object.keys(p.pp)])) {
        if ((alt.pp[k] || 0) !== (p.pp[k] || 0)) teile.push(`PP ${namen[k] || k} ${alt.pp[k] || 0} → ${p.pp[k] || 0}`);
      }
      A.papier = null; A.papierFehler = null;
      if (!teile.length) return true;
      buchen(`Vom Papierbogen übernommen: ${teile.join(", ")}`, (s) => {
        s.ep = p.ep; s.gold = p.gold;
        for (const k of Object.keys(s.pp)) if (!(k in p.pp)) delete s.pp[k];
        for (const [k, n] of Object.entries(p.pp)) { if (n) s.pp[k] = n; else delete s.pp[k]; }
      });
      return true;
    }
    function start() {
      const kl = klasse();
      const sperre = sperren().lernen;
      if (!A.papier) A.papier = papierStand();
      const p = A.papier;
      const ziele = ppZiele(), namen = Object.fromEntries(ziele.map((z) => [z.key, z.titel]));
      const zahlFeld = (titel, wert, setzen, attrs = {}) => h("label", { class: "lw-feld" }, h("span", {}, titel),
        h("input", Object.assign({ type: "number", inputmode: "numeric", min: 0, value: String(wert), disabled: !!sperre,
          oninput: (ev) => { setzen(ev.target.value === "" ? NaN : Number(ev.target.value)); } }, attrs)));
      const ppEintraege = Object.entries(p.pp).sort((x, y) => (namen[x[0]] || x[0]).localeCompare(namen[y[0]] || y[0], "de"));
      const auswahlPP = h("select", { "aria-label": "Fertigkeit für Praxispunkte", disabled: !!sperre },
        h("option", { value: "" }, "Fertigkeit wählen …"), ziele.filter((z) => !(z.key in p.pp)).map((z) => h("option", { value: z.key }, z.titel)));
      const mengePP = h("input", { type: "number", inputmode: "numeric", min: 1, value: "1", "aria-label": "Praxispunkte", disabled: !!sperre });
      return h("div", { class: "lw-inhalt" },
        h("section", { class: "lw-tafel" },
          h("div", { class: "lw-ober" }, "Dein Charakter"),
          h("div", { class: "lw-held" }, h("strong", {}, S.name || "Unbenannt"), h("small", {}, [kl ? kl.name : null, S.rasse, `Grad ${aktGrad()}`].filter(Boolean).join(" · "))),
          h("div", { class: "lw-felder" },
            zahlFeld("Erfahrungspunkte", p.ep, (v) => { p.ep = v; }, { step: 1, "data-lw-feld": "ep" }),
            zahlFeld("Gold (GS)", p.gold, (v) => { p.gold = v; }, { step: "any", inputmode: "decimal", "data-lw-feld": "gold" }))),
        h("section", { class: "lw-tafel" },
          h("div", { class: "lw-zeilenkopf" }, h("h3", {}, "Praxispunkte"), h("span", { class: "lw-pille" }, `${fmt(summe(Object.values(p.pp).filter((n) => n > 0)))} PP`)),
          ppEintraege.length ? h("ul", { class: "lw-ppliste" }, ppEintraege.map(([k, n]) => h("li", {},
            h("span", {}, namen[k] || k),
            h("input", { type: "number", inputmode: "numeric", min: 0, value: String(n), class: "lw-pp-zahl", "aria-label": `Praxispunkte ${namen[k] || k}`, "data-lw-pp": k, disabled: !!sperre,
              oninput: (ev) => { p.pp[k] = ev.target.value === "" ? NaN : Number(ev.target.value); } }),
            h("button", { type: "button", class: "lw-entfernen", "aria-label": `Praxispunkte ${namen[k] || k} entfernen`, disabled: !!sperre, onclick: () => { delete p.pp[k]; zeichne(); } }, "×"))))
            : h("p", { class: "lw-hinweis" }, "Keine Praxispunkte eingetragen."),
          sperre ? null : h("div", { class: "lw-pp-neu" }, auswahlPP, mengePP,
            h("button", { type: "button", class: "lw-zweit", "data-lw": "pp-dazu", onclick: () => {
              const k = auswahlPP.value, n = Number(mengePP.value);
              if (!k || !Number.isInteger(n) || n < 1) return;
              p.pp[k] = n; zeichne();
            } }, "+ Eintragen")),
          h("p", { class: "lw-hinweis" }, "Praxispunkte gelten nur für ihre Fertigkeit bzw. Zaubergruppe und werden beim Steigern zuerst verrechnet (Kodex S. 152).")),
        A.papierFehler ? h("p", { class: "lw-status fehler", role: "alert" }, A.papierFehler) : null,
        h("p", { class: "lw-hinweis" }, "Mit „Fertigkeiten ansehen“ werden die Werte übernommen und im Protokoll vermerkt; die Spielleitung sieht die Änderung."),
        h("button", { type: "button", class: "lw-cta", "data-lw": "weiter", onclick: () => { if (papierUebernehmen()) gehe("auswahl"); else zeichne(); } }, "Fertigkeiten ansehen →"));
    }

    function auswahl(alle) {
      const hatZauber = alle.some((z) => z.zauber);
      if (A.reiter === "zauber" && !hatZauber) A.reiter = "steigern";
      const imReiter = alle.filter((z) => (A.reiter === "zauber" ? z.zauber : !z.zauber && (A.reiter === "steigern") === z.gelernt));
      const bereiche = STERN_BEREICHE.filter((b) => imReiter.some((z) => z.bereich === b));
      if (A.bereich && !bereiche.includes(A.bereich)) A.bereich = "";
      const liste = h("div", { class: "lw-liste" });
      const zaehler = h("div", { class: "lw-zaehler", role: "status" });
      const fuellen = () => {
        const q = A.suche.trim().toLocaleLowerCase("de");
        const treffer = imReiter
          .filter((z) => !A.bereich || z.bereich === A.bereich)
          .filter((z) => !q || lernAnzeige(z.titel).toLocaleLowerCase("de").includes(q))
          .map((z) => ({ z, k: wizardNaechster(z) }))
          .filter(({ k }) => !A.bezahlbar || wizardBezahlbar(k));
        zaehler.textContent = `${treffer.length} ${treffer.length === 1 ? "Eintrag" : "Einträge"}`;
        if (!treffer.length) {
          liste.replaceChildren(h("div", { class: "lw-leer" }, h("b", {}, "Keine Treffer"),
            A.bezahlbar ? "Mit den verfügbaren EP und GS ist hier gerade nichts lernbar. „Nur bezahlbare“ ausschalten zeigt alles." : "Anderen Bereich wählen oder anders suchen."));
          return;
        }
        liste.replaceChildren(...STERN_BEREICHE.filter((b) => treffer.some((t) => t.z.bereich === b)).flatMap((b) => {
          const hier = treffer.filter((t) => t.z.bereich === b).sort((x, y) => lernAnzeige(x.z.titel).localeCompare(lernAnzeige(y.z.titel), "de"));
          return [h("div", { class: "lw-gruppe" }, h("h3", {}, b), h("span", {}, String(hier.length))), ...hier.map(karteFuer)];
        }));
      };
      const karteFuer = ({ z, k }) => {
        const ok = wizardBezahlbar(k);
        const stufe = z.zauber ? (k ? `Stufe ${k.wert}` : "alle bekannt") : !z.gelernt ? `Neu · ${vz(k.wert)}` : k ? `${vz(z.wert)} → ${vz(k.wert)}` : `${vz(z.wert)} · Höchstwert`;
        const meta = [z.zauber ? `${z.ep} EP je LE` : z.waffe ? "Waffe" : z.le ? `Leiteigenschaft ${z.le}` : null, k ? k.aufwand : null, z.ppV ? `${z.ppV} PP verfügbar` : null].filter(Boolean).join(" · ");
        const tag = !k ? "Nichts mehr zu lernen" : k.art === "gold" ? "Mit Gold statt EP" : ok ? "Jetzt möglich" : k.art === "gesperrt" ? "Nicht lernbar" : "EP oder Gold reichen nicht";
        return h("button", { type: "button", class: "lw-karte" + (ok ? "" : " aus"), "data-kette": z.id, onclick: () => { A.kette = z.id; zeichne(); } },
          h("span", { class: "lw-karte-text" }, h("span", { class: "lw-karte-name" }, lernAnzeige(z.titel)), h("span", { class: "lw-karte-meta" }, meta),
            h("span", { class: "lw-tag" + (ok ? "" : " sperre") }, tag)),
          h("span", { class: "lw-karte-seite" }, h("strong", {}, stufe), k ? h("small", {}, `${fmt(k.ep)} EP · ${fmt(k.gold)} GS`) : null));
      };
      const reiter = [["steigern", "↑ Steigern"], ["neu", "＋ Neu lernen"]].concat(hatZauber ? [["zauber", "✦ Zauber"]] : []);
      fuellen();
      return h("div", { class: "lw-inhalt" },
        kontoZeile(),
        h("div", { class: "lw-reiter", role: "tablist" }, reiter.map(([id, t]) =>
          h("button", { type: "button", role: "tab", class: A.reiter === id ? "aktiv" : null, "aria-selected": String(A.reiter === id), "data-lw-reiter": id, onclick: () => { A.reiter = id; zeichne(); } }, t))),
        h("input", { type: "search", class: "lw-suche", placeholder: "Suchen …", "aria-label": "Suchen", value: A.suche, oninput: (ev) => { A.suche = ev.target.value; fuellen(); } }),
        h("div", { class: "lw-filter" },
          h("select", { "aria-label": "Bereich", onchange: (ev) => { A.bereich = ev.target.value; fuellen(); } },
            h("option", { value: "" }, "Alle Bereiche"), bereiche.map((b) => h("option", { value: b, selected: A.bereich === b }, b))),
          h("label", { class: "lw-schalter" }, h("input", { type: "checkbox", checked: A.bezahlbar, onchange: (ev) => { A.bezahlbar = ev.target.checked; fuellen(); } }), " Nur bezahlbare")),
        zaehler, liste);
    }

    // Blatt von unten mit allen Stufen einer Kette; „Lernen“ öffnet dieselbe Rückfrage wie die Perle im Stern
    function blatt(alle) {
      const z = alle.find((x) => x.id === A.kette);
      if (!z) { A.kette = null; return null; }
      const sperre = sperren().lernen;
      const zu = () => { A.kette = null; zeichne(); };
      const stufen = z.zauber ? z.knoten : z.gelernt ? z.knoten.filter((k) => k.wert > z.wert) : z.knoten;
      if (!z.zauber && !wizardBeschreibungen.has(z.id)) wizardBeschreibungen.set(z.id, fertigkeitBeschreibung(z.lname, z.waffe));
      const beschr = z.zauber ? null : wizardBeschreibungen.get(z.id);
      const zeile = (k) => {
        const kann = !!k.aktion && !sperre && k.art !== "spaeter";
        const text = String(k.titel).replace(/^[+–\d]+:\s*/, "");
        return h("li", { class: "lw-stufe lw-" + k.art, "data-wert": k.wert },
          h("span", { class: "lw-stufe-wert" }, z.zauber ? `St. ${k.wert}` : vz(k.wert)),
          h("span", { class: "lw-stufe-text" }, z.zauber ? `${k.zahl} bekannt · ${text.replace(/^Spruchstufe \d+:\s*[^;]*;\s*/, "")}` : text),
          kann ? h("button", { type: "button", class: "lw-lernen", onclick: imKorb(k.aktion) }, z.zauber ? "Wählen" : "Vormerken") : null);
      };
      return h("div", { class: "lw-blatt-grund", onclick: (ev) => { if (ev.target === ev.currentTarget) zu(); } },
        h("article", { class: "lw-blatt", role: "dialog", "aria-modal": "true", "aria-label": lernAnzeige(z.titel) },
          h("button", { type: "button", class: "lw-zu", "aria-label": "Schließen", onclick: zu }, "×"),
          h("div", { class: "lw-ober" }, z.zauber ? "Zauber lernen" : z.gelernt ? "Fertigkeit steigern" : "Neu lernen"),
          h("h3", {}, lernAnzeige(z.titel)),
          h("p", { class: "lw-unter" }, [z.bereich, z.le ? `Leiteigenschaft ${z.le}` : null, `${z.ep} EP je ${z.zauber ? "LE" : "TE"}`, z.gelernt && !z.zauber ? `aktuell ${vz(z.wert)}` : null, z.ppV ? `${z.ppV} PP verfügbar` : null].filter(Boolean).join(" · ")),
          beschr ? h("details", { class: "lw-beschreibung" }, h("summary", {}, "Was kann ich damit?"), beschr) : null,
          sperre ? h("p", { class: "lw-status fehler" }, sperre) : z.grund ? h("p", { class: "lw-status" }, `Hinweis: ${z.grund}.`) : null,
          stufen.length ? h("ol", { class: "lw-stufen" }, stufen.map(zeile)) : h("p", { class: "lw-hinweis" }, "Höchstwert erreicht."),
          h("p", { class: "lw-hinweis" }, z.zauber ? "Im nächsten Fenster wählst du den Spruch, Praxispunkte und Gold statt EP; „Vormerken“ legt ihn ins Lernjournal."
            : "„Vormerken“ legt die Stufe ins Lernjournal und zieht die Kosten gleich vom Konto ab. Praxispunkte sind eingerechnet; Gold statt EP und Belohnung gibt es unter „Genauer einstellen“."),
          h("div", { class: "lw-knoepfe" },
            z.dialog && !sperre ? h("button", { type: "button", class: "lw-zweit", onclick: imKorb(z.dialog) }, z.zauber ? "Zauber lernen …" : "Genauer einstellen …") : null,
            h("button", { type: "button", class: "lw-zweit", onclick: zu }, "Schließen"))));
    }

    function journal() {
      const korbListe = vorgemerkt();
      const gebucht = journalEintraege();
      const letzte = (korb ? korb.basis : S.spiel).protokoll[0];
      const sperre = sperren().lernen;
      const kosten = (e) => [e.pp ? `${fmt(e.pp)} PP` : null, `${fmt(e.ep)} EP`, `${fmt(e.gold)} GS`].filter(Boolean).join(" · ");
      const entfernen = (i) => {
        const mit = korbAbhaengige(i);
        if (!mit.length) { korbEntfernen(i); return; }
        frage("Vormerkung entfernen?", `${korb.eintraege[i].text}. Damit fällt auch weg, was darauf aufbaut: ${mit.map((e) => e.text).join("; ")}.`, "Entfernen", () => korbEntfernen(i));
      };
      const summeKorb = korbListe.reduce((a, e) => ({ ep: a.ep + e.ep, gold: a.gold + e.gold, pp: a.pp + e.pp }), { ep: 0, gold: 0, pp: 0 });
      return h("div", { class: "lw-inhalt" },
        kontoZeile(),
        A.meldung ? h("p", { class: "lw-status gut", role: "status" }, A.meldung) : null,
        korbListe.length ? h("section", { class: "lw-tafel" },
          h("div", { class: "lw-zeilenkopf" }, h("h3", {}, "Vorgemerkt"), h("span", { class: "lw-pille" }, `${korbListe.length} ${korbListe.length === 1 ? "Schritt" : "Schritte"}`)),
          h("ol", { class: "lw-korb" }, korbListe.map((e, i) => h("li", {},
            h("div", {}, h("b", {}, e.text.replace(/ – .*$/, "")), h("small", {}, kosten(e))),
            h("button", { type: "button", class: "lw-entfernen", "aria-label": `${e.text} entfernen`, "data-lw-entfernen": i, onclick: () => entfernen(i) }, "×")))),
          h("div", { class: "lw-summe" }, h("span", {}, "Zusammen"), h("strong", {}, kosten(summeKorb))))
          : h("div", { class: "lw-leer" }, h("b", {}, "Noch nichts vorgemerkt."), "Wähle in der Auswahl eine Fertigkeit, eine Waffe oder einen Zauber."),
        korbListe.length ? h("button", { type: "button", class: "lw-cta", "data-lw": "abschliessen", disabled: !!sperre, onclick: () => {
          const n = korbAbschliessen();
          A.meldung = `${n} ${n === 1 ? "Lernschritt" : "Lernschritte"} gebucht.`;
          zeichne();
        } }, "Lernen abschließen") : null,
        h("button", { type: "button", class: korbListe.length ? "lw-zweit breit" : "lw-cta", onclick: () => gehe("auswahl") }, korbListe.length ? "Weitere auswählen" : "Zur Auswahl"),
        korbListe.length ? h("button", { type: "button", class: "lw-zweit breit", "data-lw": "verwerfen", onclick: () => frage("Alles verwerfen?", "Die vorgemerkten Lernschritte werden entfernt, EP, Gold und Praxispunkte stehen wieder zur Verfügung.", "Verwerfen", () => { korbVerwerfen(); }) }, "Alles verwerfen") : null,
        gebucht.length ? h("section", { class: "lw-tafel" },
          h("div", { class: "lw-zeilenkopf" }, h("h3", {}, "Gebucht seit dem Öffnen"), h("span", { class: "lw-pille" }, String(gebucht.length))),
          h("ol", { class: "lw-journal" }, gebucht.map((e) => h("li", {}, h("span", {}, e.text),
            h("small", {}, new Date(e.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })),
            e === letzte ? h("button", { type: "button", class: "lw-zweit klein", "data-lw": "rueckgaengig", onclick: rueckgaengig }, "Rückgängig") : null)))) : null,
        typeof wopt.beenden === "function" ? h("button", { type: "button", class: "lw-zweit breit", "data-lw": "beenden", onclick: beenden }, "Lernen beenden") : null);
    }

    // Beenden mit Vorgemerktem: erst abschließen oder verwerfen
    function beenden() {
      if (!vorgemerkt().length) { wopt.beenden(); return; }
      fenster("Lernen beenden", (zu) => [h("p", {}, `${vorgemerkt().length} Lernschritte sind vorgemerkt, aber noch nicht gebucht.`),
        h("div", { class: "knopfreihe" },
          h("button", { type: "button", class: "haupt", disabled: !!sperren().lernen, onclick: () => { zu(); korbAbschliessen(); wopt.beenden(); } }, "Abschließen und beenden"),
          h("button", { type: "button", onclick: () => { zu(); korbVerwerfen(); wopt.beenden(); } }, "Verwerfen und beenden"),
          h("button", { type: "button", onclick: zu }, "Abbrechen"))]);
    }

    function fuss() {
      if (A.schritt === "start") return null;
      const n = vorgemerkt().length;
      return h("footer", { class: "lw-fuss" },
        h("div", {}, h("small", {}, "Vorgemerkt"), h("strong", {}, String(n))),
        A.schritt === "auswahl" ? h("button", { type: "button", class: "lw-cta", onclick: () => gehe("journal") }, "Lernjournal →")
          : h("button", { type: "button", class: "lw-cta", onclick: () => gehe("auswahl") }, "← Auswahl"));
    }

    function zeichne() {
      if (!klasse()) { box.replaceChildren(info("Zuerst in der Erschaffung einen Abenteurertyp wählen.")); return; }
      const alle = sternKetten();
      const sperre = sperren().lernen;
      box.replaceChildren(...[kopf(),
        sperre ? h("div", { class: "sperre-hinweis warnung" }, sperre) : null,
        A.schritt === "start" ? start() : A.schritt === "journal" ? journal() : auswahl(alle),
        fuss(),
        A.kette ? blatt(alle) : null].filter(Boolean));
    }
    zeichne();
    box.lernwizard = { gehe, ansicht: A, korb: () => vorgemerkt().map((e) => ({ text: e.text, ep: e.ep, gold: e.gold, pp: e.pp })) };
    if (extern) { const beobachter = () => (box.isConnected ? zeichne() : baumBeobachter.delete(beobachter)); baumBeobachter.add(beobachter); }
    return box;
  }
  function ansichtStern() {
    return [kontoKacheln(),
      info("Jede Fertigkeit, Waffe und Zaubergruppe ist eine Perlenkette vom Startwert bis zum Höchstwert; je weiter außen sie beginnt, desto teurer ist sie. Heranzoomen bis zu den Kosten, dann eine Perle antippen: Das Lernfenster fragt nach und bucht."),
      lernstern()];
  }
  function renderLernen(id) {
    if (!klasse()) return [info("Zuerst in der Erschaffung einen Abenteurertyp wählen.")];
    return id === "konto" ? ansichtKonto() : id === "stern" ? ansichtStern() : ansichtProtokoll();
  }

  // ---------------------------------------------------------------- Rahmen
  // Das Neuzeichnen ersetzt alle Felder. Damit Tab-Navigation nicht nach oben springt, wird das
  // fokussierte Feld über seine Position unter allen Feldern (bzw. Knöpfen) wiedergefunden.
  function fokusMerken() {
    const a = document.activeElement;
    if (!a || !wurzel.contains(a)) return null;
    const gruppe = a.matches("input, select, textarea") ? "input, select, textarea" : a.matches("button") ? "button" : null;
    if (!gruppe) return null;
    let start = null, ende = null;
    try { start = a.selectionStart; ende = a.selectionEnd; } catch (e) { /* Zahlenfelder kennen keine Auswahl */ }
    return { gruppe, index: [...wurzel.querySelectorAll(gruppe)].indexOf(a), start, ende };
  }
  function fokusWiederherstellen(f) {
    if (!f || f.index < 0) return;
    const el = [...wurzel.querySelectorAll(f.gruppe)][f.index];
    if (!el) return;
    el.focus({ preventScroll: true });
    if (f.start !== null) try { el.setSelectionRange(f.start, f.ende); } catch (e) { /* nicht bei allen Feldtypen möglich */ }
  }
  function neuZeichnen() {
    const fokus = fokusMerken();
    zeichnen();
    fokusWiederherstellen(fokus);
    for (const f of [...baumBeobachter]) f();
  }
  let letzteSchrittSperre;
  function zeichnen() {
    speichern();
    if (!FOUNDRY) $(".cmt-charakter").replaceChildren(charakterBereich());
    const liste = sichtbar();
    if (S.schritt >= liste.length) S.schritt = liste.length - 1;
    // gesperrte Schritte (Würfelschritte nur durch die Spielleitung): zum ersten freien Schritt springen
    const spVorab = sperren();
    const schrittGesperrt = (id) => !!(spVorab.schritte && (spVorab.schritte.ids || []).includes(id));
    // nur beim ersten Zeichnen und wenn sich die Sperre ändert (Übergabe), damit Gesperrtes ansehbar bleibt
    const sperrSchluessel = JSON.stringify(spVorab.schritte || null);
    if (sperrSchluessel !== letzteSchrittSperre && spVorab.schritte && spVorab.schritte.springen && !S.ansicht && schrittGesperrt(liste[S.schritt].id)) {
      const frei = liste.findIndex((x) => !schrittGesperrt(x.id));
      if (frei >= 0) S.schritt = frei;
    }
    letzteSchrittSperre = sperrSchluessel;
    const akt = liste[S.schritt];
    const lernListe = TISCH ? [] : lernAnsichten.filter((a) => !a.nur || a.nur());
    if (TISCH) S.ansicht = null;
    // frühere eigene Ansicht „Lernliste“: jetzt der Schalter „Jetzt lernbar“ in den Fertigkeiten
    // frühere Lernlisten und der Lernbaum: jetzt der Lernstern (in Foundry im Reiter „Entwicklung“)
    if (["tabellen", "fert", "waffen", "zauber", "baum"].includes(S.ansicht)) { S.ansicht = FOUNDRY ? "konto" : "stern"; delete S.lernFilter; }
    if (S.ansicht && !lernListe.some((a) => a.id === S.ansicht)) S.ansicht = "konto";
    S.besucht = S.besucht || {};
    if (!S.ansicht) S.besucht[akt.id] = true;
    $(".cmt-schritte").replaceChildren(...liste.map((s, i) => {
      const p = s.pruefen();
      const status = !S.besucht[s.id] ? "" : p.some((x) => x.art === "fehler") ? "offen" : "fertig";
      return h("li", {}, h("button", { type: "button", class: (!S.ansicht && i === S.schritt ? "aktiv " : "") + status + (schrittGesperrt(s.id) ? " schritt-gesperrt" : ""), title: schrittGesperrt(s.id) ? spVorab.schritte.text : null, onclick: () => { S.schritt = i; S.ansicht = null; neuZeichnen(); nachOben(); } },
        h("span", { class: "nr" }, i + 1), h("span", {}, s.titel)));
    }));
    $(".cmt-lernen-nav").replaceChildren(...lernListe.map((a) => h("li", {}, h("button", { type: "button", class: S.ansicht === a.id ? "aktiv" : "", onclick: () => { S.ansicht = a.id; neuZeichnen(); nachOben(); } },
      h("span", { class: "nr punkt" }), h("span", {}, a.titel)))));
    const haupt = $(".cmt-inhalt");
    kopfzeile();
    const sp = sperren();
    if (S.ansicht) {
      const a = lernListe.find((x) => x.id === S.ansicht);
      haupt.replaceChildren(...[h("h2", { class: "schritt-titel" }, `Lernen: ${a.titel}`),
        sp.lernen ? h("div", { class: "sperre-hinweis warnung" }, sp.lernen) : renderLernen(a.id)].flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
      return;
    }
    const meldungen = akt.pruefen();
    // gesperrte Erschaffung: Inhalt sichtbar, aber nicht bedienbar
    const sperrText = sp.erschaffung || (sp.schritte && (sp.schritte.ids || []).includes(akt.id) ? sp.schritte.text : null);
    const inhalt = sperrText ? h("div", { class: "gesperrt", inert: true, "aria-disabled": "true" }, akt.render()) : akt.render();
    haupt.replaceChildren(...[
      h("h2", { class: "schritt-titel" }, `${S.schritt + 1}. ${akt.titel}`),
      sperrText ? h("div", { class: "sperre-hinweis warnung" }, sperrText) : null,
      inhalt,
      meldungen.length ? h("div", { class: "meldungen nicht-drucken" }, meldungen.map((m) => h("p", { class: m.art }, m.text))) : null,
      h("div", { class: "weiter nicht-drucken" },
        S.schritt > 0 ? h("button", { type: "button", onclick: () => { S.schritt--; neuZeichnen(); nachOben(); } }, "Zurück") : h("span"),
        S.schritt < liste.length - 1 ? h("button", { type: "button", class: "haupt", onclick: () => { S.schritt++; neuZeichnen(); nachOben(); } }, "Weiter") : null),
    ].flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
    kopfzeile();
    if (akt.id === "eig" && !sperrText) summenAbfrage();
  }
  // Zusammenfassung für den Foundry-Bogen: alle Werte so, wie sie im Charakterbogen erscheinen
  function auswertung() {
    const kl = klasse(), r = berechne(), grad = aktGrad(), st = stand();
    const eig = {};
    for (const e of ["St", "Gs", "Gw", "Ko", "In", "Zt", "pA", "Wk", "Au"]) eig[e] = wert(e) ?? null;
    const fertigkeiten = alleFertigkeiten().concat(S.spiel.neu.filter((n) => !n.waffe && !n.zauber)).map((f) => {
      const key = "F:" + f.name + "|" + (f.spez || "");
      const fd = fertigkeitDaten(f.name);
      return { name: f.name, lernname: fd ? fd.name : f.name, spez: f.spez || "", wert: aktuellerWert(key, f.wert), le: f.le || (fd ? fd.le : ""), pp: S.spiel.pp[key] || 0, herkunft: f.quelle || "gelernt" };
    });
    const waffen = S.waffen.concat(S.spiel.neu.filter((n) => n.waffe)).map((w) => {
      const key = "W:" + w.name;
      return { name: w.name, wert: aktuellerWert(key, w.wert), pp: S.spiel.pp[key] || 0 };
    });
    const zauberPP = {};
    for (const [k, v] of Object.entries(S.spiel.pp)) if (k.startsWith("Z:") && v) zauberPP[k.slice(2)] = v;
    return {
      fertig: !!(kl && K.eigenschaften.every((e) => S.eig[e] !== null) && r.LP !== null && r.AP !== null),
      name: S.name, spieler: S.spieler, geschlecht: S.geschlecht, rasse: S.rasse,
      typ: S.klasse, typName: kl ? kl.name : "", typArt: kl ? kl.art : "", grad, es: S.spiel.es, ep: S.spiel.ep,
      // während des Einkaufs zählt das restliche Startgeld schon zum Gold auf dem Bogen
      gold: Math.round((S.spiel.gold + (einkaufLaeuft() ? einkaufRest() : 0)) * 100) / 100,
      ausstattung: einkaufLaeuft() ? ausstattungListe() : [], ausstattungOffen: einkaufLaeuft(),
      eigenschaften: eig, lp: r.LP, ap: r.AP === null ? null : r.AP + S.spiel.apPlus, b: r.B, sg: r.SG + fl(grad / 2),
      faehigkeiten: r.faehigkeiten, trinken: r.Trinken, wahrnehmung: r.Wahrnehmung,
      stand: st ? st.name : "", heimat: S.heimat, glaube: S.glaube, alter: S.alter, groesse: S.groesse, gewicht: S.gewicht,
      gestalt: `${istKlein() || S.rasse === "Zwerg" ? "klein" : S.gestaltGroesse}, ${S.gestaltFigur}`, hand: haendigkeit() || "",
      spezialisierung: S.magierSpezial || "", fertigkeiten, waffen,
      spezialwaffen: S.spezialwaffen.map((x) => { const [fertigkeit, name] = x.split("|"); return { fertigkeit, name }; }),
      zauber: kannZaubern() ? bekannteZauber() : [], zauberPP, ausruestung: S.ausruestung || "",
      protokoll: S.spiel.protokoll.map((e) => ({ zeit: e.zeit, text: e.text })),
    };
  }
  function kopfzeile() {
    const kopf = $(".cmt-kopf-name");
    if (kopf) kopf.textContent = [S.name || "Neuer Abenteurer", klasse() ? klasse().name : null, S.rasse !== "Mensch" ? S.rasse : null].filter(Boolean).join(" · ");
  }
  function spaeterZeichnen() { if (zeigerUnten) wartend.add(neuZeichnen); else setTimeout(neuZeichnen, 0); }

  // Gerüst: Seitenleiste mit Erschaffung und Lernen, daneben der Inhalt
  wurzel.classList.add("midgard-cmt");
  if (FOUNDRY) wurzel.classList.add("im-foundry");
  if (TISCH) wurzel.classList.add("am-tisch");
  wurzel.replaceChildren(...[
    FOUNDRY ? null : h("header", { class: "kopf nicht-drucken" },
      TISCH ? h("div", {}, h("h1", {}, "Midgard"), h("p", {}, "Charakter bauen und der Spielleitung schicken"))
        : h("div", {}, h("h1", {}, "Midgard-Charaktere"), h("p", {}, "Erschaffung und Lernen nach dem Kodex (Midgard 5)")),
      h("div", { class: "kopf-name cmt-kopf-name" })),
    h("div", { class: "rahmen" },
      h("nav", { class: "seitenleiste nicht-drucken", "aria-label": "Navigation" },
        FOUNDRY ? null : h("div", { class: "cmt-charakter" }),
        h("h2", { class: "nav-titel" }, "Erschaffung"), h("ol", { class: "cmt-schritte" }),
        TISCH ? null : h("h2", { class: "nav-titel" }, "Lernen"), h("ol", { class: "cmt-lernen-nav" }),
        FOUNDRY ? null : h("p", { class: "speicherhinweis" }, TISCH ? "Charaktere bleiben auf diesem Handy gespeichert, bis der Browserverlauf gelöscht wird." : "Charaktere bleiben in diesem Browser gespeichert. Zum Sichern oder für ein anderes Gerät: „Export“ oben."),
        opts.version ? h("p", { class: "versionshinweis" }, `Midgard-CMT ${opts.version}`) : null),
      h("main", { class: "cmt-inhalt" })),
  ].filter(Boolean));
  neuZeichnen();
  return { neuZeichnen, zustand: zustandOhneKorb, auswertung: () => mitBasis(auswertung), lernstern: () => lernstern(true), lernwizard: (o) => lernwizard(true, o),
    korb: { anzahl: () => (korb ? korb.eintraege.length : 0), offen: () => !!korb, abschliessen: korbAbschliessen, verwerfen: korbVerwerfen, neueBasis: korbNeueBasis } };
  }

  // ---------------------------------------------------------------- Charakter-Code
  // „M5CMT1:“ + Base64 des mit deflate-raw gepackten Zustands + „.“; ohne CompressionStream „M5CMT0:“ +
  // Base64 des JSON. Normales Base64 statt der URL-Variante: Unterstriche deutet WhatsApp als Kursivschrift.
  // Der Punkt am Ende begrenzt den Code, damit er sich aus einer ganzen Nachricht herauslösen lässt.
  const CODE_MUSTER = /M5CMT([01]):([A-Za-z0-9+/=\s]+)\./;
  function bytesZuBase64(bytes) {
    let t = "";
    for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(t);
  }
  function base64ZuBytes(b64) {
    const t = atob(b64.replace(/\s+/g, ""));
    const b = new Uint8Array(t.length);
    for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
    return b;
  }
  async function umwandeln(bytes, strom) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(strom)).arrayBuffer()); }
  async function codeErzeugen(zustand) {
    const json = new TextEncoder().encode(JSON.stringify(zustand));
    if (typeof CompressionStream === "function") {
      try { return "M5CMT1:" + bytesZuBase64(await umwandeln(json, new CompressionStream("deflate-raw"))) + "."; } catch (e) { /* ungepackt weiter */ }
    }
    return "M5CMT0:" + bytesZuBase64(json) + ".";
  }
  /** Zustand aus einem Text mit Charakter-Code (ganze Nachricht genügt); null, wenn keiner darin steht. */
  async function codeLesen(text) {
    const m = String(text || "").match(CODE_MUSTER);
    if (!m) return null;
    let bytes = base64ZuBytes(m[2]);
    if (m[1] === "1") {
      if (typeof DecompressionStream !== "function") throw new Error("Dieser Browser kann den gepackten Code nicht lesen.");
      bytes = await umwandeln(bytes, new DecompressionStream("deflate-raw"));
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  window.MidgardCMT = { starte, codeErzeugen, codeLesen };
})();
