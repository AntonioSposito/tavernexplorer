// @vitest-environment jsdom
// @ts-expect-error Node types are intentionally absent from the browser build.
import { webcrypto } from "node:crypto";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STORAGE_CHARACTERS, STORAGE_CLOSED_MONSTER_SECTIONS, STORAGE_CLOSED_SPELL_LEVELS, STORAGE_LIBRARY_SORT, STORAGE_MESSAGES, STORAGE_MONSTERS, TOKEN_META_KEY } from "./constants";
import { apiFetch, store } from "./fakeRedis";
import type { ToolEntry } from "./types";
import { importRoll20 } from "./importer";
import { createBlankSheet } from "./blankSheet";
import { DEFAULT_RULESET } from "./rulesets";

vi.mock("@upstash/redis", async () => (await import("./fakeRedis")).fakeRedisModule);
vi.mock("./privateMessages", () => ({ publishGmMessageKey: async () => undefined }));
vi.mock("./fivetoolsApi", () => ({ loadFeats: vi.fn(async () => [
  { name: "Sentinel", category: "G", abilities: ["strength", "dexterity"], prerequisite: "livello 4", description: "Testo di Sentinel" },
  { name: "Boon of Offense", category: "EB", abilities: ["strength", "dexterity"], prerequisite: "livello 19", description: "Testo del dono" },
]), loadProgression: vi.fn(async () => ({ features: [{ name: "Tactical Shift", level: 3, description: "Testo del privilegio" }, { name: "Improved Critical", level: 3, description: "", subclass: "Champion" }], columns: [{ label: "Second Wind", values: ["2", "2", "3", "3"] }] })), listBestiarySources: async () => [], loadSpells: async () => [{ name: "Fireball", level: 3, classes: ["Wizard"], spell: { name: "Fireball", level: 3, school: "Evocation", prepared: false, ritual: false, concentration: false } }, { name: "Sleep", level: 1, classes: ["Wizard"], spell: { name: "Sleep", level: 1, prepared: false, ritual: false, concentration: false } }], loadItems: async () => [
  { id: "Shield|XPHB", name: "Shield", source: "XPHB", detail: "XPHB · Shield · 6 lb", item: { name: "Shield", weight: 6, modifiersText: "Item Type: Shield, AC +2", description: "Uno scudo." } },
] }));
const viewer = vi.hoisted(() => ({ name: "GM", role: "GM" as "GM" | "PLAYER", tokens: [] as unknown[], turns: [] as unknown[] }));
const saveTurns = vi.hoisted(() => vi.fn<(state: { entries: unknown[] }) => Promise<void>>(async () => undefined));
const setInitiative = vi.hoisted(() => vi.fn(async () => undefined));
const tokenScene = vi.hoisted(() => ({ images: {} as Record<string, string>, ready: new Set<() => void>() }));
// Vecchio inventario comune nei metadata della stanza.
const legacyInventory = vi.hoisted(() => ({ items: [] as unknown[] }));
const permissions = vi.hoisted(() => ({ receive: (() => undefined) as (value: unknown) => void }));
const notify = vi.hoisted(() => vi.fn(async () => undefined));
const openPanel = vi.hoisted(() => vi.fn(async () => undefined));
const raisePanel = vi.hoisted(() => vi.fn(async () => undefined));
const raisedState = vi.hoisted(() => ({ value: null as unknown }));
const noop = () => undefined;
const unsubscribe = () => noop;
vi.mock("./obr", () => ({
  OBR: { isAvailable: true, isReady: true, onReady: (callback: () => void) => callback(), room: { id: "r1", getPermissions: async () => [], onPermissionsChange: unsubscribe }, party: { onChange: unsubscribe }, scene: { isReady: async () => false, onReadyChange: (callback: () => void) => { tokenScene.ready.add(callback); return () => tokenScene.ready.delete(callback); }, items: { onChange: unsubscribe, getItems: async () => viewer.tokens } }, player: { getRole: async () => viewer.role }, popover: { close: async () => undefined }, notification: { show: notify } },
  DEFAULT_PERMISSIONS: { playersEditInventory: true, playersImportContent: false, playersManageTurns: false },
  getPlayerInfo: async () => ({ id: viewer.name, ...viewer }),
  getTurnState: async () => ({ round: 1, activeIndex: 0, entries: viewer.turns }),
  setTurnState: saveTurns, setCharacterTokensInitiative: setInitiative,
  getSharedInventory: async () => legacyInventory.items, getPermissions: async () => ({ playersEditInventory: true, playersImportContent: false, playersManageTurns: false }),
  getPartyCharacters: async () => [], getPartyMembers: async () => [{ id: "marco", name: "Marco", role: "PLAYER" }], getTokenImages: async () => tokenScene.images,
  onTurnStateChange: unsubscribe, onBroadcastMessage: unsubscribe, onPermissionsChange: (callback: (value: unknown) => void) => { permissions.receive = callback; return noop; },
  onPartyCharactersChange: unsubscribe, onSheetsChanged: unsubscribe, notifySheetsChanged: noop,
  getCharacterTokens: async () => [], highlightToken: async () => undefined, setTokenCharacter: async () => undefined, setTokenOwner: async () => undefined,
  setActiveCharacter: async () => undefined, showRollOnMap: async () => undefined, broadcastMessage: async () => undefined,
  pickOwlbearImage: async () => "https://owlbear.example/token.png",
  getFloatingPanelPosition: () => ({ left: 24, top: 100 }), getFloatingPanelSize: () => ({ width: 400, height: 620 }), openFloatingPanel: openPanel, resizeFloatingPanel: async () => undefined,
  getScreenSize: async () => [1000, 800], getRaisedState: () => raisedState.value, clearRaisedState: noop, raiseFloatingPanel: raisePanel,
}));

const { default: App } = await import("./App");
// Già caricato: nei test il popup lazy si apre senza attese variabili.
await import("./LevelUpDialog");
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  // jsdom non ha matchMedia: schermo largo, barra delle tab di lato.
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  vi.stubGlobal("fetch", apiFetch);
  viewer.name = "GM"; viewer.role = "GM"; viewer.tokens = []; viewer.turns = []; legacyInventory.items = [];
  store.clear(); localStorage.clear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

const settle = (ms = 50) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const click = async (label: string) => {
  const buttons = [...host.querySelectorAll("button")];
  // Le tab principali sono solo icone: si cercano per aria-label.
  const button = buttons.find((item) => item.getAttribute("aria-label") === label) ?? buttons.find((item) => item.textContent?.includes(label));
  expect(button, `Pulsante ${label}`).toBeTruthy();
  await act(async () => button!.click());
};
const cloudSheet = () => JSON.parse(store.get("te:room:r1:sheets")?.values().next().value ?? "null");

it("menu delle schede in ordine alfabetico; di default la prima modificabile, poi l'ultima aperta", async () => {
  viewer.name = "Marco"; viewer.role = "PLAYER";
  for (const [name, edit] of [["Zara", ["Marco"]], ["Anna", []], ["Bruno", ["Marco"]]] as const) {
    const sheet = importRoll20({ character: { name }, normalized: { identity: { character_name: name } } });
    await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: ["Marco"], edit }, updatedBy: "GM" } }) });
  }
  await act(async () => root.render(<App/>));
  await settle();
  const select = () => host.querySelector<HTMLSelectElement>("header select")!;
  const selected = () => select().selectedOptions[0]?.textContent;
  expect([...select().options].map((option) => option.textContent)).toEqual(["Nessuna scheda", "Anna", "Bruno", "Zara"]);
  expect(selected()).toBe("Bruno");
  const zara = [...select().options].find((option) => option.textContent === "Zara")!.value;
  await act(async () => { select().value = zara; select().dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(<App/>));
  await settle();
  expect(selected()).toBe("Zara");
});

it("carica nel cloud le schede locali e vi salva il riposo lungo", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { hp: { current: 2, max: 12 }, hit_dice: { current: 0, max: 2, die: "d8" } } } });
  localStorage.setItem(STORAGE_CHARACTERS, JSON.stringify([sheet]));
  await act(async () => root.render(<App/>));
  await settle();
  expect(cloudSheet()).toMatchObject({ kind: "pc", rev: 1, acl: { view: [], edit: [] }, sheet: { name: "Eroe" } });
  expect(JSON.parse(localStorage.getItem(STORAGE_CHARACTERS) || "[]")).toEqual([]);

  await click("Riposo lungo");
  await click("Completa riposo");
  await settle(1_700);
  expect(cloudSheet().sheet.combat.hp.current).toBe(12);
  expect(cloudSheet().sheet.combat.hitDice.current).toBe(2);
  expect(cloudSheet().rev).toBe(2);
});

it("l'immagine token si sceglie dalle immagini Owlbear e si toglie", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Modifica");
  await click("Scegli immagine token");
  await settle(1_700);
  expect(cloudSheet().sheet.avatar).toBe("https://owlbear.example/token.png");
  expect(host.querySelector<HTMLImageElement>(".hero img")?.src).toBe("https://owlbear.example/token.png");
  await click("Rimuovi immagine");
  await settle(1_700);
  expect(cloudSheet().sheet.avatar).toBeUndefined();
});

it("l'immagine token di un mostro si cambia dal popup Modifica, si toglie e con Annulla resta com'era", async () => {
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Nuovo mostro");
  await type('input[aria-label="Nome del mostro"]', "Bandito");
  await click("Scegli immagine token");
  await click("Salva");
  const stored = () => JSON.parse(localStorage.getItem(STORAGE_MONSTERS) ?? "[]")[0];
  expect(stored()).toMatchObject({ name: "Bandito", image: "https://owlbear.example/token.png" });
  expect(host.querySelector<HTMLImageElement>(".statblock-head img")?.src).toBe("https://owlbear.example/token.png");
  await click("Modifica");
  await click("Rimuovi immagine");
  // × con modifiche non salvate chiede cosa fare: "Continua" lascia il popup aperto.
  await click("Chiudi");
  await click("Continua a modificare");
  expect([...host.querySelectorAll(".ui-dialog h2")].map((title) => title.textContent)).toEqual(["Modifica mostro"]);
  await click("Annulla");
  expect(host.querySelector(".ui-dialog")).toBeNull();
  expect(stored().image).toBe("https://owlbear.example/token.png");
  await click("Modifica");
  await click("Rimuovi immagine");
  await click("Salva");
  expect(stored()).not.toHaveProperty("image");
  expect(host.querySelector(".statblock-head img")).toBeNull();
});

it("la Libreria si ordina in ordine alfabetico e si cerca come il bestiario", async () => {
  for (const name of ["Zeno", "ada", "Berto"]) {
    const sheet = importRoll20({ character: { name }, normalized: { identity: { character_name: name } } });
    await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  }
  await act(async () => root.render(<App/>));
  await settle();
  await click("Libreria");
  const names = () => [...host.querySelectorAll(".library-entry strong")].map((item) => item.textContent);
  await click("Ordine alfabetico");
  expect(names()).toEqual(["ada", "Berto", "Zeno"]);
  expect(localStorage.getItem(STORAGE_LIBRARY_SORT)).toBe("true");

  await click("Cerca nel party");
  await type('input[aria-label="Cerca nel catalogo"]', "ber");
  expect([...host.querySelectorAll(".catalog-option strong")].map((item) => item.textContent)).toEqual(["Berto"]);
  await act(async () => host.querySelector<HTMLButtonElement>(".catalog-option")!.click());
  expect(host.querySelector(".hero h1")?.textContent).toBe("Berto");
});

it("il GM assegna la vista dalla Libreria e il giocatore vede solo quella scheda", async () => {
  for (const name of ["Ada", "Berto"]) {
    const sheet = importRoll20({ character: { name }, normalized: { identity: { character_name: name } } });
    await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  }
  await act(async () => root.render(<App/>));
  await settle();
  await click("Libreria");
  const picker = host.querySelector<HTMLSelectElement>('select[aria-label="Può vedere: aggiungi giocatore"]')!;
  expect([...picker.options].map((option) => option.textContent)).toContain("Marco");
  await act(async () => { picker.value = "Marco"; picker.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle(1_700);
  const entries = [...store.get("te:room:r1:sheets")!.values()].map((value) => JSON.parse(value));
  expect(entries.filter((entry) => entry.acl.view.includes("Marco"))).toHaveLength(1);
  const visibleName = entries.find((entry) => entry.acl.view.includes("Marco")).sheet.name;

  await act(async () => root.unmount());
  localStorage.clear(); viewer.name = "Marco"; viewer.role = "PLAYER";
  root = createRoot(host);
  await act(async () => root.render(<App/>));
  await settle();
  await click("Libreria");
  expect(host.querySelectorAll(".library-entry")).toHaveLength(1);
  expect(host.textContent).toContain(`${visibleName}`);
  expect(host.textContent).toContain("sola lettura");
  expect(host.textContent).not.toContain("Importa Roll20");
  expect(host.querySelector('select[aria-label="Può vedere: aggiungi giocatore"]')).toBeNull();
});

it("il GM rende incantatore un mostro: Magia come le schede PG, con CD calcolata, slot e incantesimi tirati dal mostro", async () => {
  const mage = { schemaVersion: 1, id: "mage", name: "Mago", source: "MM", creatureType: "Umanoide", challengeRating: "6", ruleset: { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version }, size: "M", alignment: "N", ac: 12, hp: { average: 40, formula: "9d8" }, speed: "30 ft.", abilities: { int: 17 }, saves: {}, skills: {}, passivePerception: 11, traits: [], actions: [], reactions: [], legendaryActions: [], importWarnings: [],
    spells: [{ id: "bolt", name: "Dardo di fuoco", level: 0, prepared: true, ritual: false, concentration: false, description: "", attackBonus: 6, damage: "2d10" }] };
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([mage]));
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Mago");
  expect(host.textContent).not.toContain("Incantesimi");
  await click("Modifica");
  await act(async () => host.querySelector<HTMLInputElement>('.action-form legend input[type="checkbox"]')!.click());
  await type('input[aria-label="Livello incantatore"]', "3");
  // INT 17 (+3) e competenza +3 a GS 6: CD 14, attacco +6.
  expect(host.querySelector(".form-note")?.textContent).toBe("CD 14 · attacco +6 · slot fino al 2° livello");
  await click("Salva");
  const stored = () => JSON.parse(localStorage.getItem(STORAGE_MONSTERS) ?? "[]")[0];
  expect(stored().spellcasting).toEqual({ ability: "intelligence", attackModifier: 0, dcModifier: 0, casterLevel: 3, slots: { level_1: { total: 4, used: 0 }, level_2: { total: 2, used: 0 } } });
  expect(host.querySelector(".spell-head")?.textContent).toContain("CD 14");
  await click("Usa slot level_1");
  expect(stored().spellcasting.slots.level_1.used).toBe(1);
  await click("Dardo di fuoco");
  await settle();
  expect(JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1)).toMatchObject({ author: "Mago", visibility: "gm" });
});

it("la finestra del token di un mostro usa gli effetti di quel token nei valori e nei tiri", async () => {
  const mage = { schemaVersion: 1, id: "mage", name: "Mago", source: "MM", creatureType: "Umanoide", challengeRating: "6", ruleset: { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version }, size: "M", alignment: "N", ac: 12, hp: { average: 40, formula: "9d8" }, speed: "30 ft.", abilities: { int: 17 }, saves: { int: 6 }, skills: {}, passivePerception: 11, traits: [], actions: [], reactions: [], legendaryActions: [], importWarnings: [] };
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([mage]));
  viewer.tokens = [{ id: "t1", name: "Mago", metadata: { [TOKEN_META_KEY]: { characterId: "mage" } } }, { id: "t2", name: "Mago 2", metadata: { [TOKEN_META_KEY]: { characterId: "mage" } } }];
  viewer.turns = [{ id: "e1", name: "Mago", initiative: 10, tokenId: "t1", characterId: "mage", conditions: [
    { id: "buff", name: "Focus", active: true, modifiers: [{ id: "m1", target: "ability:intelligence", amount: 2 }, { id: "m2", target: "save:intelligence", amount: 1 }, { id: "m3", target: "ac", amount: 2 }] },
    { id: "off", name: "Spento", active: false, modifiers: [{ id: "m4", target: "ac", amount: 5 }] },
  ] }];
  const open = async (token: string, section: string) => {
    window.history.replaceState(null, "", `/?view=sheet&token=${token}&section=${section}`);
    await act(async () => root.render(<App key={token + section}/>));
    await settle();
  };
  await open("t1", "abilities");
  // INT 17 → 19 (+4); TS +6, +1 dal modificatore e +1 dall'effetto.
  expect(host.querySelector('[aria-label="Prova di Intelligenza"]')?.textContent).toBe("INT19+4");
  expect([...host.querySelectorAll(".core-list.saves .proficient")].map((save) => save.textContent)).toEqual(["+8Intelligenza"]);
  await open("t1", "details");
  expect(host.querySelector(".quick-details")?.textContent).toContain("CA14");
  // Un altro token dello stesso mostro non ha effetti.
  await open("t2", "details");
  expect(host.querySelector(".quick-details")?.textContent).toContain("CA12");
});

it("la finestra del token di un mostro mostra solo la parte scelta dal menu, come le schede PG", async () => {
  const mage = { schemaVersion: 1, id: "mage", name: "Mago", source: "MM", creatureType: "Umanoide", challengeRating: "6", ruleset: { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version }, size: "M", alignment: "N", ac: 12, hp: { average: 40, formula: "9d8" }, speed: "30 ft.", abilities: { int: 17 }, saves: { int: 6 }, skills: {}, passivePerception: 11, traits: [], actions: [{ id: "a", name: "Bastone", description: "" }], reactions: [], legendaryActions: [], importWarnings: [],
    spellcasting: { ability: "intelligence", attackModifier: 0, dcModifier: 0, casterLevel: 1, slots: { level_1: { total: 2, used: 0 } } }, spells: [{ id: "bolt", name: "Dardo di fuoco", level: 0, prepared: true, ritual: false, concentration: false, description: "" }] };
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([mage]));
  viewer.tokens = [{ id: "t1", name: "Mago", metadata: { [TOKEN_META_KEY]: { characterId: "mage" } } }];
  const open = async (section: string) => {
    window.history.replaceState(null, "", `/?view=sheet&token=t1&section=${section}`);
    await act(async () => root.render(<App key={section}/>));
    await settle();
  };
  // Prove e TS nella stessa finestra, con gli stessi riquadri della scheda PG.
  await open("abilities");
  expect(host.querySelector("h2")?.textContent).toBe("Prove e tiri salvezza · Mago");
  expect([...host.querySelectorAll(".paper h2")].map((title) => title.textContent)).toEqual(["Caratteristiche", "Tiri salvezza"]);
  expect(host.querySelector('[aria-label="Prova di Intelligenza"]')?.textContent).toBe("INT17+3");
  expect([...host.querySelectorAll(".core-list.saves .proficient")].map((save) => save.textContent)).toEqual(["+6Intelligenza"]);
  expect(host.textContent).not.toContain("Bastone");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Prova di Intelligenza"]')!.click());
  await settle();
  expect(JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1)).toMatchObject({ author: "Mago", visibility: "gm" });
  await open("skills");
  expect(host.textContent).toContain("+3Arcano (INT)");
  expect(host.textContent).toContain("Percezione passiva11");
  await open("details");
  expect([...host.querySelectorAll(".quick-details dt")].map((label) => label.textContent)).toEqual(["CA", "PF", "Velocità", "GS", "Sensi"]);
  expect(host.querySelector(".quick-details")?.textContent).toContain("Percezione passiva 11");
  await open("spells");
  expect(host.textContent).toContain("Dardo di fuoco");
  expect(host.textContent).not.toContain("Bastone");
  await open("actions");
  expect(host.textContent).toContain("Bastone");
  expect(host.textContent).not.toContain("Dardo di fuoco");
});

it("il GM condivide un mostro del bestiario dai permessi del mostro", async () => {
  const wolf = { schemaVersion: 1, id: "wolf", name: "Lupo", source: "XMM", creatureType: "Bestia", challengeRating: "1/4", ruleset: { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version }, size: "M", alignment: "N", ac: 13, hp: { average: 11, formula: "2d8+2" }, speed: "40 ft.", abilities: { dex: 15 }, saves: {}, skills: {}, passivePerception: 13, traits: [], actions: [{ id: "bite", name: "Morso", description: "" }], reactions: [], legendaryActions: [], importWarnings: [] };
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([wolf]));
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Lupo");
  expect(host.textContent).not.toContain("Aggiungi agli NPC");
  expect(host.textContent).not.toContain("Riepilogo mostro");
  // Tutto ciò che il mostro manda in chat è solo per il GM, salvo scelta diversa nel selettore del mostro.
  const lastMessage = () => JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1);
  await click("Mostra in chat");
  await settle();
  expect(lastMessage()).toMatchObject({ title: "Lupo", visibility: "gm", body: expect.stringContaining("CA 13") });
  await click("Mostra in chat Morso");
  await settle();
  expect(lastMessage()).toMatchObject({ kind: "share", author: "Lupo", title: "Morso", visibility: "gm", card: { monster: true } });
  await choose("Visibilità tiri del mostro", "everyone");
  await choose("Modo tiri del mostro", "advantage");
  await click("Prova di Destrezza");
  await settle();
  expect(lastMessage()).toMatchObject({ kind: "roll", author: "Lupo", visibility: "everyone", card: { monster: true } });
  // Card dei mostri in blu (classe "monster"), sia per i tiri sia per le voci mandate in chat.
  await click("Messaggi");
  expect([...host.querySelectorAll(".r20-card.monster header strong")].map((title) => title.textContent)).toEqual(["Morso", "Destrezza"]);
  await click("Bestiario");
  expect(lastMessage().dice).toHaveLength(2);
  await click("Mostra in chat");
  await settle();
  expect(lastMessage()).toMatchObject({ title: "Lupo", visibility: "everyone" });
  await choose("Può vedere: aggiungi giocatore", "Marco");
  await settle();
  expect(cloudEntries()).toEqual([expect.objectContaining({ kind: "npc", acl: { view: ["Marco"], edit: [] }, sheet: expect.objectContaining({ id: "wolf", name: "Lupo" }) })]);
  // Il giocatore che può solo vedere legge lo statblock nel Bestiario, senza tiri.
  await act(async () => root.unmount());
  localStorage.clear(); viewer.name = "Marco"; viewer.role = "PLAYER";
  root = createRoot(host);
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Lupo");
  expect(host.textContent).toContain("Morso");
  expect(host.querySelector(".monster-readonly")).toBeTruthy();
  expect(host.querySelector('select[aria-label="Può vedere: aggiungi giocatore"]')).toBeNull();

  // Con il permesso di modifica può tirare.
  await act(async () => root.unmount());
  localStorage.clear(); viewer.name = "GM"; viewer.role = "GM";
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([wolf]));
  root = createRoot(host);
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Lupo");
  await choose("Può modificare: aggiungi giocatore", "Marco");
  await settle(1_700);
  expect(cloudEntries()[0].acl).toEqual({ view: ["Marco"], edit: ["Marco"] });
  await act(async () => root.unmount());
  localStorage.clear(); viewer.name = "Marco"; viewer.role = "PLAYER";
  root = createRoot(host);
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Lupo");
  expect(host.querySelector(".monster-readonly")).toBeNull();
}, 15_000);

it("il Bestiario ha cartelle come il Journal: il GM sposta un mostro, il giocatore vede la cartella del mostro condiviso", async () => {
  const wolf = { schemaVersion: 1, id: "wolf", name: "Lupo", source: "XMM", creatureType: "Bestia", challengeRating: "1/4", ruleset: { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version }, size: "M", alignment: "N", ac: 13, hp: { average: 11, formula: "2d8+2" }, speed: "40 ft.", abilities: { dex: 15 }, saves: {}, skills: {}, passivePerception: 13, traits: [], actions: [{ id: "bite", name: "Morso", description: "" }], reactions: [], legendaryActions: [], importWarnings: [] };
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([wolf]));
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Nuova cartella");
  await type('input[aria-label="Nome della cartella"]', "Foresta");
  await click("Salva");
  await settle();
  const folder = cloudEntries().find((entry) => entry.kind === "folder");
  expect(folder).toMatchObject({ sheet: { name: "Foresta", area: "bestiary" } });
  await click("Lupo");
  await choose("Cartella", folder.sheet.id);
  await choose("Può vedere: aggiungi giocatore", "Marco");
  await settle();
  expect(JSON.parse(localStorage.getItem(STORAGE_MONSTERS)!)[0].folderId).toBe(folder.sheet.id);
  await click("← Bestiario");
  expect(host.querySelector(".journal-folder summary")?.textContent).toContain("Foresta");
  expect(host.querySelector(".journal-folder .journal-open")?.textContent).toBe("Lupo");
  const tag = host.querySelector(".journal-folder .inventory-mods");
  expect(tag?.textContent).toBe("Visibile");
  expect(tag?.getAttribute("title")).toBe("Può vedere: Marco");
  await click("Note");
  expect(host.textContent).not.toContain("Foresta");

  await act(async () => root.unmount());
  localStorage.clear(); viewer.name = "Marco"; viewer.role = "PLAYER";
  root = createRoot(host);
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  expect(host.querySelector(".journal-folder summary")?.textContent).toContain("Foresta");
  expect(host.querySelector(".journal-folder .journal-open")?.textContent).toBe("Lupo");
  expect(host.querySelector(".inventory-mods")).toBeNull();
}, 15_000);

it("il GM crea, modifica e duplica un mostro; la modifica arriva anche alla copia condivisa", async () => {
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Nuovo mostro");
  await type('input[aria-label="Nome del mostro"]', "Bandito");
  await type('input[aria-label="CA"]', "12");
  await type('input[aria-label="Punteggio DES"]', "14");
  await type('input[aria-label="TS DES"]', "4");
  await type('input[aria-label="Abilità Furtività"]', "6");
  // "Competente" come su Roll20: modificatore (SAG 10 → +0) più bonus competenza (+2 a GS 0).
  await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="Competente Percezione"]')!.click());
  await type('input[aria-label="Resistenze ai danni"]', "veleno");
  await click("Salva");
  const stored = () => JSON.parse(localStorage.getItem(STORAGE_MONSTERS) ?? "[]");
  expect(stored()).toEqual([expect.objectContaining({ name: "Bandito", ac: 12, abilities: expect.objectContaining({ dex: 14 }), saves: { dex: 4 }, skills: { stealth: 6, perception: 2 }, resistances: "veleno", updatedAt: expect.any(Number) })]);
  expect(stored()[0]).not.toHaveProperty("languages");
  expect(host.querySelector(".statblock-details")?.textContent).toBe("Resistenze ai danni veleno");
  expect(host.querySelector(".statblock-head h1")?.textContent).toBe("Bandito");
  expect(host.querySelector('[aria-label="Prova di Destrezza"]')?.textContent).toContain("+2");
  expect(host.querySelector('[aria-label="TS Destrezza"]')?.textContent).toBe("TS +4");
  expect(host.querySelector('[aria-label="TS Forza"]')?.textContent).toBe("TS +0");
  expect([...host.querySelectorAll(".statblock-line .proficient")].map((skill) => skill.textContent)).toEqual(["Percezione +2", "Furtività +6"]);
  // Le abilità non impostate si tirano con il modificatore della caratteristica.
  await click("Acrobazia +2");
  await settle();
  expect(JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1)).toMatchObject({ author: "Bandito", visibility: "gm" });

  await choose("Può vedere: aggiungi giocatore", "Marco");
  await settle();
  await click("Modifica");
  await type('input[aria-label="CA"]', "15");
  await click("Salva");
  await settle(1_700);
  expect(stored()[0].ac).toBe(15);
  expect(cloudEntries().find((entry) => entry.kind === "npc").sheet.ac).toBe(15);

  await click("Duplica");
  await type('input[aria-label="Nome del mostro"]', "Bandito capo");
  await click("Salva");
  expect(stored().map((monster: { name: string }) => monster.name)).toEqual(["Bandito", "Bandito capo"]);
  expect(stored()[1].id).not.toBe(stored()[0].id);
}, 15_000);

it("il GM aggiunge, modifica ed elimina tratti e azioni del mostro nei popup", async () => {
  const wolf = { schemaVersion: 1, id: "wolf", name: "Lupo", source: "XMM", creatureType: "Bestia", challengeRating: "1/4", ruleset: { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version }, size: "M", alignment: "N", ac: 13, hp: { average: 11, formula: "2d8+2" }, speed: "40 ft.", abilities: { dex: 15 }, saves: {}, skills: {}, passivePerception: 13, traits: [], actions: [{ id: "bite", name: "Morso", description: "" }], reactions: [], legendaryActions: [], importWarnings: [] };
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([wolf]));
  vi.stubGlobal("confirm", () => true);
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Lupo");
  // Azioni bonus solo con la spunta; Reazioni, con la loro frase, solo con un numero > 0.
  const button = (label: string) => host.querySelector(`button[aria-label="${label}"]`);
  expect(button("Nuova reazione")).toBeNull();
  expect(button("Nuova azione bonus")).toBeNull();
  expect(button("Nuova azione leggendaria")).toBeNull();
  await click("Modifica");
  await act(async () => [...host.querySelectorAll<HTMLLabelElement>("label.action-form-check")].find((label) => label.textContent?.includes("Ha azioni bonus"))!.querySelector("input")!.click());
  await click("Salva");
  expect(button("Nuova azione bonus")).not.toBeNull();
  expect(button("Nuova reazione")).toBeNull();
  await click("Modifica");
  await type('input[aria-label="Reazioni per round"]', "2");
  await type('input[aria-label="Usi azioni leggendarie"]', "1");
  await click("Salva");
  expect(host.textContent).toContain("Lupo can take up to two reactions per round");
  expect(host.textContent).toContain("Legendary Action Uses: 1.");
  expect(button("Nuova azione leggendaria")).not.toBeNull();
  await click("Nuova reazione");
  await type('input[aria-label="Nome voce"]', "Schivata");
  await click("Salva");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Morso"]')!.click());
  await type('input[aria-label="Bonus attacco"]', "4");
  await type('input[aria-label="Danno"]', "2d4+2");
  await type('input[aria-label="Tipo di danno"]', "perforante");
  // Riempita una riga ne compare un'altra, come "Danno 2" di Roll20.
  await type('input[aria-label="Danno 2"]', "1d6");
  await type('input[aria-label="Tipo di danno 2"]', "veleno");
  await click("Salva");
  const stored = () => JSON.parse(localStorage.getItem(STORAGE_MONSTERS)!)[0];
  expect(stored().reactions).toEqual([expect.objectContaining({ name: "Schivata" })]);
  expect(stored().actions).toEqual([expect.objectContaining({ name: "Morso", attackBonus: 4, damage: "2d4+2+1d6", damageType: "perforante / veleno", damages: [
    { dice: "2d4", bonus: 2, ability: "none", type: "perforante", critDice: "2d4" }, { dice: "1d6", bonus: 0, ability: "none", type: "veleno", critDice: "1d6" }] })]);
  // In chat ogni danno ha la sua riga con il suo tipo.
  const rollBite = async () => { await click("Morso"); await settle(); return JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1).card; };
  // Con un 1 naturale l'attacco manca e non ci sono danni: si ritira.
  let card = await rollBite();
  while (card.note) card = await rollBite();
  expect(card.rolls.map((row: { formula: string; type: string }) => [row.formula, row.type])).toEqual(expect.arrayContaining([[expect.stringMatching(/^2d4/), "perforante"], [expect.stringMatching(/^(1d6|1d6\+1d6)$/), "veleno"]]));
  expect(card.rolls).toHaveLength(2);
  expect(host.textContent).toContain("Reazioni");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Schivata"]')!.click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Elimina")!.click());
  expect(stored().reactions).toEqual([]);
  // Le sezioni sono riquadri richiudibili; lo stato vale per tutti i mostri.
  const actionsBox = [...host.querySelectorAll<HTMLDetailsElement>("details.statblock-section")].find((box) => box.querySelector("summary h2")?.textContent === "Azioni")!;
  expect(actionsBox.open).toBe(true);
  await act(async () => { actionsBox.open = false; actionsBox.dispatchEvent(new Event("toggle")); });
  expect(JSON.parse(localStorage.getItem(STORAGE_CLOSED_MONSTER_SECTIONS) ?? "[]")).toEqual(["actions"]);
});

it("gli NPC già nella libreria passano nel bestiario e la Libreria mostra solo il party", async () => {
  const innkeeper = { ...{ schemaVersion: 1, ruleset: { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version }, source: "XMM", size: "M", alignment: "N", ac: 10, hp: { average: 4, formula: "1d8" }, speed: "30 ft.", abilities: { dex: 10 }, saves: {}, skills: {}, passivePerception: 10, traits: [], actions: [], reactions: [], legendaryActions: [], importWarnings: [] }, id: "oste", name: "Oste", creatureType: "Umanoide", challengeRating: "0" };
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "npc", sheet: innkeeper, acl: { view: ["Marco"], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  expect(JSON.parse(localStorage.getItem(STORAGE_MONSTERS) ?? "[]").map((monster: { id: string }) => monster.id)).toEqual(["oste"]);
  await click("Libreria");
  expect(host.textContent).not.toContain("Oste");
  expect([...host.querySelectorAll("button")].some((button) => button.textContent === "NPC")).toBe(false);
  await click("Bestiario");
  await click("Oste");
  expect(host.textContent).toContain("Marco");
});

it("un giocatore crea un personaggio da zero, lo modifica e il punteggio aggiorna i derivati", async () => {
  viewer.name = "Marco"; viewer.role = "PLAYER";
  await act(async () => root.render(<App/>));
  await settle();
  await click("Libreria");
  await click("Nuovo personaggio");
  await type('input[aria-label="Nome del personaggio"]', "Lia");
  await click("Scheda vuota");
  await settle();
  expect(cloudSheet()).toMatchObject({ kind: "pc", acl: { view: [], edit: ["Marco"] }, sheet: { name: "Lia", identity: { level: 1 } } });
  expect(host.querySelector(".hero h1")?.textContent).toBe("Lia");
  await type('input[aria-label="Punteggio Destrezza"]', "14");
  await settle(1_700);
  expect(cloudSheet().sheet.combat.initiative).toBe(2);
  await click("Base");
  expect(host.querySelector<HTMLElement>(".metric-explained[title^='Iniziativa']")?.title).toMatch(/^Iniziativa \+2\n/);
});

it("il bestiario si cerca con il pulsante ⌕e i tiri dei mostri vanno solo al GM a nome del mostro", async () => {
  const monster = (id: string, name: string, actions: unknown[]) => ({ schemaVersion: 1, id, name, source: "XMM", creatureType: "Umanoide", challengeRating: "1/2", ruleset: { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version }, size: "M", alignment: "CM", ac: 13, hp: { average: 15, formula: "2d8+6" }, speed: "30 ft.", abilities: { dex: 12 }, saves: {}, skills: {}, passivePerception: 10, traits: [], actions, reactions: [], legendaryActions: [], importWarnings: [] });
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([monster("wolf", "Lupo", []), monster("orc", "Orco", [{ id: "club", name: "Clava", damage: "1d6+2" }])]));
  await act(async () => root.render(<App/>));
  await settle();
  await click("Bestiario");
  await click("Cerca nel bestiario");
  await type('input[aria-label="Cerca nel catalogo"]', "orc");
  expect([...host.querySelectorAll(".catalog-option strong")].map((item) => item.textContent)).toEqual(["Orco"]);
  await act(async () => host.querySelector<HTMLButtonElement>(".catalog-option")!.click());
  expect(host.querySelector(".statblock-head h1")?.textContent).toBe("Orco");

  await click("Clava");
  await settle();
  const messages = JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]");
  expect(messages.at(-1)).toMatchObject({ kind: "roll", author: "Orco", visibility: "gm", title: "Clava" });
  expect(messages.at(-1).characterId).toBeUndefined();
});

const type = async (selector: string, value: string) => {
  const input = host.querySelector<HTMLInputElement>(selector)!;
  expect(input, selector).toBeTruthy();
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
};

it("crea una nuova azione e converte un'azione importata senza cambiarne i tiri", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.abilities.strength = { score: 16, mod: 3, save: 3, saveProficient: false };
  sheet.combat.proficiencyBonus = 2;
  sheet.actions = [{ id: "dagger", name: "Pugnale", attackBonus: 5, damage: "1d4+3", damageType: "Perforante" }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Azioni");

  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Pugnale"]')!.click());
  await click("Salva");
  await click("+ Nuova azione");
  await type(".action-form input", "Spada lunga");
  await type('.action-form input[placeholder="1d8"]', "1d8");
  await click("Salva");
  await settle(1_700);

  const actions = cloudSheet().sheet.actions;
  expect(actions[0]).toMatchObject({ name: "Pugnale", attack: { ability: "none", bonus: 5, proficient: false }, damages: [{ dice: "1d4+3", critDice: "1d4", type: "Perforante" }] });
  expect(actions[0].attackBonus).toBeUndefined();
  expect(actions[1]).toMatchObject({ name: "Spada lunga", attack: { ability: "strength", proficient: true }, damages: [{ dice: "1d8", ability: "strength" }] });
  expect(host.textContent).toContain("+5 1d4+3");
  expect(host.textContent).toContain("+5 1d8+3");
});

it("l'attacco tira anche il danno, critico se il d20 naturale è nella gamma", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.abilities.strength = { score: 16, mod: 3, save: 3, saveProficient: false };
  sheet.combat.proficiencyBonus = 2;
  sheet.actions = [{ id: "sword", name: "Spada", attack: { ability: "strength", bonus: 0, proficient: true }, critRange: 19, damages: [{ dice: "1d8", ability: "strength", bonus: 0, type: "Tagliente", critDice: "1d8" }] }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Azioni");
  expect([...host.querySelectorAll(".entry-icons button")].map((button) => button.getAttribute("aria-label"))).toEqual(["Mostra in chat Spada", "Modifica Spada"]);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Mostra in chat Spada"]')!.click());
  expect(host.querySelector<HTMLDetailsElement>(".entry")?.open).toBe(false);
  expect(host.querySelector(".app-tabs .active")?.getAttribute("aria-label")).toBe("Scheda");
  vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => { (array as Uint32Array)[0] = 18; return array; });
  await act(async () => host.querySelector<HTMLButtonElement>(".entry-use")!.click());
  vi.restoreAllMocks();
  expect(host.querySelector(".app-tabs .active")?.getAttribute("aria-label")).toBe("Scheda");
  await click("Messaggi");
  const card = host.querySelectorAll(".r20-card")[1];
  expect(card.querySelector("header")?.textContent).toBe("Spada");
  expect([...card.querySelectorAll(".r20-row")].map((row) => row.textContent)).toEqual(["Colpire24", "Danno critico9Tagliente"]);
  expect(card.querySelector(".r20-roll.crit")?.textContent).toBe("24");
  expect([...card.querySelectorAll(".r20-roll")].map((roll) => roll.getAttribute("title"))).toEqual(["Roll 1d20 + 3[STR] + 2[PROF] = (19) + 3 + 2", "Roll 1d8 + 1d8 + 3[STR] = (3) + (3) + 3"]);
  const shared = host.querySelectorAll(".r20-card")[0];
  expect([...shared.querySelectorAll(".r20-row")].map((row) => row.textContent)).toEqual(["Colpire+5critico 19-20", "Danno1d8+3Tagliente"]);
});

it("l'arma scelta nel popup dell'azione dà la maestria nella card d'attacco, con la CD di Topple", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.options = { weaponMasteries: ["Maul"] };
  sheet.abilities.strength = { score: 16, mod: 3, save: 3, saveProficient: false };
  sheet.combat.proficiencyBonus = 2;
  sheet.actions = [{ id: "axe", name: "Ascia", attack: { ability: "strength", bonus: 0, proficient: true }, damages: [{ dice: "1d12", ability: "strength", bonus: 0, type: "Tagliente", critDice: "1d12" }] }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Azioni");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Ascia"]')!.click());
  const weapon = host.querySelector<HTMLSelectElement>('select[aria-label="Arma"]')!;
  await act(async () => { weapon.value = "Maul"; weapon.dispatchEvent(new Event("change", { bubbles: true })); });
  await click("Salva");
  await settle(1_700);
  expect(cloudSheet().sheet.actions[0].weapon).toBe("Maul");
  expect(host.querySelector(".entry-meta")?.textContent).toContain("Maestria Topple");
  vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => { (array as Uint32Array)[0] = 10; return array; });
  await act(async () => host.querySelector<HTMLButtonElement>(".entry-use")!.click());
  vi.restoreAllMocks();
  await click("Messaggi");
  const row = [...host.querySelectorAll(".r20-card .r20-row")].find((item) => item.textContent?.startsWith("Maestria"))!;
  expect(row.textContent).toBe("MaestriaToppleOn a hit: Constitution save DC 13 or the target is Prone.");
  expect(row.querySelector("strong")?.title).toMatch(/^If you hit a creature with this weapon, you can force/);
});

it("Weapon Mastery: l'arma spuntata nella tab Modifica attiva la maestria dell'azione con quell'arma", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.actions = [{ id: "sword", name: "Spada lunga", attack: { ability: "strength", bonus: 0, proficient: true }, weapon: "Longsword", damages: [{ dice: "1d8", ability: "strength", bonus: 0, type: "Tagliente", critDice: "1d8" }] }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Azioni");
  expect(host.querySelector(".entry-meta")?.textContent ?? "").not.toContain("Maestria");
  await click("Modifica");
  await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="Weapon Mastery Longsword"]')!.click());
  await settle(1_700);
  expect(cloudSheet().sheet.options?.weaponMasteries).toEqual(["Longsword"]);
  await click("Azioni");
  expect(host.querySelector(".entry-meta")?.textContent).toContain("Maestria Sap");
});

it("riordina le azioni con Modifica ordine e salva il nuovo ordine", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.actions = [{ id: "a", name: "Arco" }, { id: "b", name: "Bastone" }, { id: "c", name: "Coltello" }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Azioni");
  await click("Modifica ordine");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Sposta giù Arco"]')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Sposta su Coltello"]')!.click());
  expect([...host.querySelectorAll(".order-list li span")].map((item) => item.textContent)).toEqual(["Bastone", "Coltello", "Arco"]);
  await click("Fine");
  expect([...host.querySelectorAll(".entry summary strong")].map((item) => item.textContent)).toEqual(["Bastone", "Coltello", "Arco"]);
  await settle(1_700);
  expect(cloudSheet().sheet.actions.map((action: { name: string }) => action.name)).toEqual(["Bastone", "Coltello", "Arco"]);
});

it("le magie si usano dal nome: attacco con danno o card con la CD", async () => {
  const sheet = importRoll20({ character: { name: "Maga" }, normalized: { identity: { character_name: "Maga" } } });
  sheet.spellcasting.saveDc = 13;
  sheet.spellcasting.slots = { level_2: { total: 3, used: 1 }, level_3: { total: 2, used: 0 } };
  sheet.spells = [
    { id: "bolt", name: "Dardo di fuoco", level: 0, school: "Invocazione", prepared: true, ritual: false, concentration: false, attackBonus: 5, damage: "1d10", damageType: "Fuoco", range: "36 m", description: "" },
    { id: "hold", name: "Blocca persone", level: 2, school: "Ammaliamento", prepared: true, ritual: false, concentration: true, saveDc: 13, description: "Paralizza." },
    { id: "shield", name: "Scudo", level: 2, prepared: true, ritual: false, concentration: false, description: "+5 alla CA." },
  ];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  expect([...host.querySelectorAll(".spell-level")].map((section) => [section.querySelector("h2")?.textContent, section.querySelector(".slot strong")?.textContent ?? null])).toEqual([["Trucchetti", null], ["Livello 2", "2 / 3"], ["Livello 3", "2 / 2"]]);
  expect([...host.querySelectorAll<HTMLDetailsElement>(".spell-level")].every((level) => level.tagName === "DETAILS" && level.open)).toBe(true);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Usa slot level_2"]')!.click());
  expect(host.querySelectorAll(".spell-level")[1].querySelector(".slot strong")?.textContent).toBe("1 / 3");
  expect(host.querySelectorAll(".spell-level")[1].querySelector("summary .slot strong")?.textContent).toBe("1 / 3");
  await act(async () => { host.querySelectorAll<HTMLDetailsElement>(".spell-level")[2].open = false; });
  await settle();
  expect(JSON.parse(localStorage.getItem(STORAGE_CLOSED_SPELL_LEVELS) ?? "[]")).toEqual([`${sheet.id}:3`]);
  expect([...host.querySelectorAll(".spell-level")[1].querySelectorAll(".slot button")].map((button) => `${button.textContent} ${button.getAttribute("aria-label")}`)).toEqual(["− Usa slot level_2", "+ Recupera slot level_2"]);
  const [bolt, hold, shield] = [...host.querySelectorAll<HTMLButtonElement>(".entry-use")];
  expect(shield.textContent).toBe("Scudo");
  await act(async () => bolt.click());
  await act(async () => hold.click());
  expect([...host.querySelectorAll(".cast-choice button")].map((button) => button.textContent)).toEqual(["Livello 2 (1/3)", "Livello 3 (2/2)", "Senza slot"]);
  await click("Livello 3 (2/2)");
  expect(host.querySelectorAll(".spell-level")[2].querySelector(".slot strong")?.textContent).toBe("1 / 2");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Recupera slot level_2"]')!.click());
  await act(async () => hold.click());
  await click("Senza slot");
  expect(host.querySelector(".app-tabs .active")?.getAttribute("aria-label")).toBe("Scheda");
  await click("Messaggi");
  const [boltCard, holdCard, notice, freeCast] = [...host.querySelectorAll(".r20-card")];
  expect(holdCard.querySelector(".r20-alert")).toBeNull();
  expect(notice.querySelector(".r20-alert")?.textContent).toBe("⚠ Slot di livello 2 recuperato a mano: 2/3");
  expect(freeCast.querySelector(".r20-alert")?.textContent).toBe("⚠ Lanciato senza slot");
  expect(boltCard.querySelector("header")?.textContent).toBe("Dardo di fuocoTrucchetto · Invocazione · Gittata 36 m");
  expect(boltCard.querySelector(".r20-label")?.textContent).toBe("Colpire");
  expect(holdCard.querySelector("header")?.textContent).toBe("Blocca personeLivello 2 · Ammaliamento · concentrazione · slot di livello 3");
  expect(holdCard.textContent).toContain("CD 13");
  expect(host.querySelector(".message header strong")?.textContent).toBe("Maga (GM)");
});

it("aggiunge e modifica un incantesimo dal suo livello", async () => {
  const sheet = importRoll20({ character: { name: "Maga" }, normalized: { identity: { character_name: "Maga" } } });
  sheet.spellcasting.slots = { level_1: { total: 2, used: 0 } };
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  expect([...host.querySelectorAll(".spell-add")].map((button) => button.textContent)).toEqual(["+ Aggiungi trucchetto", "+ Aggiungi incantesimo"]);
  await act(async () => host.querySelectorAll<HTMLButtonElement>(".spell-add")[1].click());
  await type(".spell-form input", "Dardo incantato");
  await type('.spell-form input[placeholder="1d4+1"]', "1d4+1");
  await click("Salva");
  expect(host.querySelectorAll(".spell-level")[1].querySelector(".entry-use")?.textContent).toBe("Dardo incantato");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Dardo incantato"]')!.click());
  await type('.spell-form input[placeholder="36 metri"]', "36 metri");
  await click("Salva");
  await settle(1_700);
  expect(cloudSheet().sheet.spells).toMatchObject([{ name: "Dardo incantato", level: 1, range: "36 metri", damages: [{ dice: "1d4+1" }] }]);
});

it("modifica PF attuali e temporanei con frecce e campo numerico, i massimi restano in sola lettura", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { hp: { current: 10, max: 12 } } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const press = (label: string) => act(async () => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());
  await press("Aumenta PF attuali");
  await press("Aumenta PF attuali");
  await press("Aumenta PF attuali");
  const temp = host.querySelector<HTMLInputElement>('input[aria-label="PF temporanei"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(temp, "5"); temp.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => { temp.focus(); temp.blur(); });
  expect(host.querySelector('[aria-label="Diminuisci PF massimi"]')).toBeNull();
  expect(host.querySelector(".hit-point-box.max strong")?.textContent).toBe("12");
  expect([...host.querySelectorAll<HTMLInputElement>(".hit-point-control:not(.hit-dice-control) .hit-point-box input")].map((input) => input.value)).toEqual(["12", "5"]);
  await settle(1_700);
  expect(cloudSheet().sheet.combat.hp).toEqual({ current: 12, max: 12, temp: 5 });
});

it("prepara un incantesimo e avvisa il tavolo in chat", async () => {
  const sheet = importRoll20({ character: { name: "Maga" }, normalized: { identity: { character_name: "Maga" } } });
  sheet.spells = [
    { id: "light", name: "Luce", level: 0, prepared: false, ritual: false, concentration: false },
    { id: "sleep", name: "Sonno", level: 1, prepared: false, ritual: false, concentration: false },
  ];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  expect(host.querySelectorAll(".prepared-toggle")).toHaveLength(1);
  const toggle = () => host.querySelector<HTMLButtonElement>('[aria-label="Preparato Sonno"]')!;
  await act(async () => toggle().click());
  expect(toggle().getAttribute("aria-pressed")).toBe("true");
  await act(async () => toggle().click());
  expect(toggle().getAttribute("aria-pressed")).toBe("false");
  await act(async () => toggle().click());
  await settle(1_700);
  expect(cloudSheet().sheet.spells[1].prepared).toBe(true);
  await click("Messaggi");
  expect([...host.querySelectorAll(".r20-alert")].map((alert) => alert.textContent)).toEqual(["⚠ Sonno (livello 1) preparato", "⚠ Sonno (livello 1) preparato"]);
});

it("gli incantesimi mostrano i tag accanto al nome; un innato non si prepara", async () => {
  const sheet = importRoll20({ character: { name: "Maga" }, normalized: { identity: { character_name: "Maga" } } });
  sheet.spells = [
    { id: "mask", name: "Camuffare se stesso", level: 1, prepared: false, innate: "a volontà", ritual: false, concentration: false },
    { id: "alarm", name: "Allarme", level: 1, prepared: true, alwaysPrepared: true, ritual: true, concentration: true },
    { id: "sleep", name: "Sonno", level: 1, prepared: false, ritual: false, concentration: false },
  ];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  const rows = [...host.querySelectorAll(".entry")];
  expect(rows.map((row) => [...row.querySelectorAll(".entry-name .inventory-mods span")].map((tag) => tag.textContent))).toEqual([["Innato: a volontà"], ["Concentrazione", "Rituale", "Sempre preparato"], []]);
  expect(rows.map((row) => !!row.querySelector(".prepared-toggle"))).toEqual([false, true, true]);
  expect(rows.map((row) => row.classList.contains("unprepared"))).toEqual([false, false, true]);
});

it("lanciare un incantesimo non preparato mostra l'avviso in chat", async () => {
  const sheet = importRoll20({ character: { name: "Maga" }, normalized: { identity: { character_name: "Maga" } } });
  sheet.spellcasting.slots = { level_1: { total: 2, used: 0 } };
  sheet.spells = [
    { id: "sleep", name: "Sonno", level: 1, prepared: false, ritual: false, concentration: false },
    { id: "armor", name: "Armatura magica", level: 1, prepared: true, ritual: false, concentration: false },
    { id: "innate", name: "Passo velato", level: 1, prepared: false, innate: "1/giorno", ritual: false, concentration: false },
  ];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  const [sleep, armor, innate] = [...host.querySelectorAll<HTMLButtonElement>(".entry-use")];
  await act(async () => sleep.click());
  await click("Livello 1 (2/2)");
  await act(async () => armor.click());
  await click("Livello 1 (1/2)");
  await act(async () => innate.click());
  await click("Messaggi");
  expect([...host.querySelectorAll(".r20-card")].map((card) => card.querySelector(".r20-alert")?.textContent ?? null)).toEqual(["⚠ Incantesimo non preparato", null, null]);
});

it("importa un incantesimo da 5e.tools nella scheda; un doppione resta in elenco e non si importa", async () => {
  const sheet = importRoll20({ character: { name: "Maga" }, normalized: { identity: { character_name: "Maga" } } });
  sheet.spells = [{ id: "sleep", name: "Sleep", level: 1, prepared: true, ritual: false, concentration: false }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  await click("Importa da 5e.tools");
  await settle();
  expect([...host.querySelectorAll(".catalog-option")].map((option) => option.textContent)).toEqual([expect.stringContaining("Fireball"), expect.stringContaining("già nella scheda")]);
  await click("Sleep");
  expect(host.querySelector(".catalog-list")).not.toBeNull();
  await click("Fireball");
  await settle(1_700);
  expect(cloudSheet().sheet.spells).toMatchObject([{ name: "Sleep" }, { name: "Fireball", level: 3, prepared: false }]);
  expect([...host.querySelectorAll(".spell-level h2")].map((title) => title.textContent)).toContain("Livello 3");
});

it("in Owlbear la chat riceve dal cloud i messaggi scritti da telefono, una volta sola", async () => {
  const body = JSON.stringify({ room: "r1", message: { id: "dal-telefono", kind: "text", author: "Marco", body: "arrivo dal telefono", visibility: "everyone", createdAt: 1 } });
  await apiFetch("/api/messages", { method: "POST", body });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Messaggi");
  expect([...host.querySelectorAll(".message")].filter((message) => message.textContent?.includes("arrivo dal telefono"))).toHaveLength(1);
});

it("tira un dado vita scalandolo dagli attuali; totale e dado si cambiano in Modifica", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { hp: { current: 5, max: 30 }, hit_dice: { current: 1, max: 3, die: "d10" } } } });
  sheet.abilities.constitution = { score: 14, mod: 2, save: 2, saveProficient: false };
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  expect(host.querySelector(".hit-dice-control .hit-point-box.max strong")?.textContent).toBe("3");
  vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => { (array as Uint32Array)[0] = 6; return array; });
  await click("Dado vita (d10)");
  await settle();
  vi.restoreAllMocks();
  // d10 = 7, +2 COS: 5 + 9 = 14 PF.
  expect(host.querySelector<HTMLInputElement>('input[aria-label="PF attuali"]')?.value).toBe("14");
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Dadi vita attuali"]')?.value).toBe("0");
  expect(host.querySelector<HTMLButtonElement>(".hit-dice-roll")?.disabled).toBe(true);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Aumenta Dadi vita attuali"]')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Aumenta Dadi vita attuali"]')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Aumenta Dadi vita attuali"]')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Aumenta Dadi vita attuali"]')!.click());
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Dadi vita attuali"]')?.value).toBe("3");
  await click("Messaggi");
  expect(host.querySelector(".r20-card .r20-row")?.textContent).toBe("PF recuperati9");
  expect(host.querySelector(".r20-card .r20-roll")?.getAttribute("title")).toBe("Roll 1d10 + 2[CON] = (7) + 2");
  await click("Scheda");
  await click("Modifica");
  const select = [...host.querySelectorAll<HTMLSelectElement>("select")].find((item) => item.closest("label")?.textContent?.startsWith("Dado vita"))!;
  await act(async () => { select.value = "d8"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle(1_700);
  expect(cloudSheet().sheet.combat.hitDice).toEqual({ current: 3, max: 3, die: "d8" });
});

it("TS contro la morte solo a 0 PF: un 1 naturale colora due fallimenti", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { hp: { current: 0, max: 10 } } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  vi.spyOn(crypto, "getRandomValues").mockImplementation((array) => { (array as Uint32Array)[0] = 0; return array; });
  await click("TS morte");
  await settle();
  vi.restoreAllMocks();
  expect(host.querySelectorAll(".death-dot.failure")).toHaveLength(2);
  expect(host.querySelectorAll(".death-dot.success")).toHaveLength(0);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Aumenta PF attuali"]')!.click());
  expect(host.querySelectorAll(".death-dot.failure")).toHaveLength(0);
  expect([...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "TS morte")?.disabled).toBe(true);
});

it("i tratti danno vantaggio al TS contro la morte e al TS di concentrazione, mostrato mentre ci si concentra", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { hp: { current: 0, max: 10 } } } });
  sheet.abilities.constitution = { score: 14, mod: 2, save: 2, saveProficient: false };
  sheet.traits = [
    { id: "durable", name: "Durable", description: "", modifiers: [{ id: "a", target: "adv:save:death", amount: 0 }] },
    { id: "war", name: "War Caster", description: "", modifiers: [{ id: "b", target: "adv:save:concentration", amount: 0 }] },
  ];
  sheet.effects = [{ id: "c", name: "Concentrazione: Bless", active: true, modifiers: [] }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  // Ultimo tiro: dopo il TS contro la morte arriva anche il resoconto dei pallini, senza d20.
  const last = () => JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").filter((message: { card?: { d20?: unknown } }) => message.card?.d20).at(-1).card;
  const concentration = () => [...host.querySelectorAll<HTMLButtonElement>(".saves button")].find((button) => button.textContent?.includes("Concentrazione"));
  await click("TS morte");
  await settle();
  expect(last()).toMatchObject({ name: "TS contro la morte · vantaggio (Durable)", d20: { mode: "advantage" } });

  await act(async () => concentration()!.click());
  await settle();
  expect(last()).toMatchObject({ name: "TS concentrazione · vantaggio (War Caster)", d20: { mode: "advantage", formula: "1d20+2[CON]" } });
});

it("i pallini dei TS contro la morte si cambiano a mano e 3 successi scrivono in chat che è stabile", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { hp: { current: 0, max: 10 } } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Fallimenti 2"]')!.click());
  expect(host.querySelectorAll(".death-dot.failure")).toHaveLength(2);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Fallimenti 2"]')!.click());
  expect(host.querySelectorAll(".death-dot.failure")).toHaveLength(1);
  await settle();
  const lastMessage = () => JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1);
  expect(lastMessage()).toMatchObject({ kind: "share", author: "Eroe", title: "TS contro la morte", body: "Successi 0/3 · Fallimenti 1/3" });
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Successi 3"]')!.click());
  await settle();
  expect(host.querySelectorAll(".death-dot.success")).toHaveLength(3);
  expect(lastMessage()).toMatchObject({ kind: "share", author: "Eroe", title: "Eroe è stabile", body: "Successi 3/3 · Fallimenti 1/3" });
});

it("attiva e toglie l'ispirazione dalla tab Base", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const box = () => host.querySelector<HTMLButtonElement>(".inspiration")!;
  expect(box().getAttribute("aria-pressed")).toBe("false");
  await act(async () => box().click());
  expect(box().getAttribute("aria-pressed")).toBe("true");
  await settle(1_700);
  expect(cloudSheet().sheet.combat.inspiration).toBe(true);
});

it("il riposo breve chiede i dadi vita da spendere nella finestra di conferma", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { hp: { current: 3, max: 30 }, hit_dice: { current: 2, max: 3, die: "d8" } } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  expect(host.querySelector('input[aria-label="Dadi vita da spendere"]')).toBeNull();
  await click("Riposo breve");
  await type('input[aria-label="Dadi vita da spendere"]', "5");
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Dadi vita da spendere"]')?.value).toBe("2");
  await click("Completa riposo");
  await settle(1_700);
  expect(cloudSheet().sheet.combat.hitDice.current).toBe(0);
  expect(cloudSheet().sheet.combat.hp.current).toBeGreaterThan(3);
});

it("modifica una risorsa nel popup e chiede conferma prima di eliminarla", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.counters = [{ id: "ki", name: "Ki", current: 2, max: 3, recovery: "short" }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const dialogButton = (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === label)!.click());
  expect(host.querySelector('input[aria-label="Nome risorsa"]')).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Ki"]')!.click());
  await type('input[aria-label="Nome risorsa"]', "Punti Ki");
  await type('input[aria-label="Massimo risorsa"]', "1");
  await dialogButton("Salva");
  expect(host.querySelector(".ui-dialog")).toBeNull();
  expect(host.textContent).toContain("1 / 1");

  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Punti Ki"]')!.click());
  await dialogButton("Elimina");
  expect(host.querySelector(".ui-dialog p")?.textContent).toBe("Punti Ki verrà rimossa dalla scheda.");
  await click("Annulla");
  expect(host.querySelector('[aria-label="Modifica Punti Ki"]')).not.toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Punti Ki"]')!.click());
  await dialogButton("Elimina");
  await dialogButton("Elimina");
  expect(host.querySelector('[aria-label="Modifica Punti Ki"]')).toBeNull();
});

it("aggiunge una risorsa dal pulsante e ne cambia l'ordine", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.counters = [{ id: "ki", name: "Ki", current: 2, max: 3, recovery: "short" }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("+ Nuova risorsa");
  await type('input[aria-label="Nome risorsa"]', "Ira");
  await click("Aggiungi");
  await click("Modifica ordine");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Sposta su Ira"]')!.click());
  await click("Fine");
  await settle(1_700);
  expect(cloudSheet().sheet.counters.map((counter: { name: string }) => counter.name)).toEqual(["Ira", "Ki"]);
});

it("riordina gli incantesimi dentro il loro livello; gli slot nel titolo non chiudono il riquadro", async () => {
  const sheet = importRoll20({ character: { name: "Maga" }, normalized: { identity: { character_name: "Maga" } } });
  sheet.spellcasting.slots = { level_1: { total: 2, used: 0 } };
  sheet.spells = [
    { id: "a", name: "Armatura magica", level: 1, prepared: true, ritual: false, concentration: false },
    { id: "l", name: "Luce", level: 0, prepared: true, ritual: false, concentration: false },
    { id: "s", name: "Sonno", level: 1, prepared: true, ritual: false, concentration: false },
  ];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  const levelOne = () => host.querySelectorAll<HTMLDetailsElement>(".spell-level")[1];
  await act(async () => levelOne().querySelector<HTMLButtonElement>('[aria-label="Usa slot level_1"]')!.click());
  expect(levelOne().open).toBe(true);
  expect(levelOne().querySelector("summary .slot strong")?.textContent).toBe("1 / 2");
  await act(async () => [...levelOne().querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Modifica ordine")!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Sposta su Sonno"]')!.click());
  await click("Fine");
  expect([...levelOne().querySelectorAll(".entry-use")].map((button) => button.textContent)).toEqual(["Sonno", "Armatura magica"]);
  await settle(1_700);
  expect(cloudSheet().sheet.spells.map((spell: { name: string }) => spell.name)).toEqual(["Sonno", "Luce", "Armatura magica"]);
});

it("crea, modifica ed elimina competenze e strumenti dalla tab Base", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, proficiencies: [{ name: "Comune", type: "LANGUAGE", _rowid: "common" }] } });
  sheet.combat.proficiencyBonus = 2;
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const select = async (label: string, value: string) => {
    const element = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    await act(async () => { element.value = value; element.dispatchEvent(new Event("change", { bubbles: true })); });
  };

  await click("+ Nuova competenza");
  await type('input[aria-label="Nome competenza"]', "Strumenti da scasso");
  await select("Tipo competenza", "TOOL");
  await select("Caratteristica strumento", "dexterity");
  await select("Bonus competenza strumento", "expertise");
  await type('input[aria-label="Mod strumento"]', "1");
  await click("Salva");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Comune"]')!.click());
  await type('input[aria-label="Nome competenza"]', "Elfico");
  await click("Salva");
  await settle(1_700);

  let saved = cloudSheet().sheet;
  expect(saved.proficiencies).toEqual([{ id: "common", name: "Elfico", type: "LANGUAGE" }]);
  expect(saved.tools).toMatchObject([{ name: "Strumenti da scasso", ability: "dexterity", proficiency: "expertise", mods: 1 }]);
  expect(host.textContent).toContain("(DES) +5");
  expect(host.querySelector('[aria-label="Mostra in chat Elfico"]')).not.toBeNull();

  // Il nome dello strumento tira 1d20 + caratteristica + competenza + mod.
  await click("Strumenti da scasso");
  await settle();
  expect(JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1).card.d20.formula).toContain("1d20+4[PROF]+1[MOD]");

  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Elfico"]')!.click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Elimina")!.click());
  await settle(1_700);
  saved = cloudSheet().sheet;
  expect(saved.proficiencies).toEqual([]);
  expect(saved.tools).toHaveLength(1);
});

it("crea, modifica ed elimina resistenze e sensi dalla tab Base, con la distanza solo per sensi e velocità", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const select = async (label: string, value: string) => {
    const element = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    await act(async () => { element.value = value; element.dispatchEvent(new Event("change", { bubbles: true })); });
  };
  expect(host.textContent).toContain("Nessuna resistenza, immunità o senso speciale.");

  await click("+ Nuova difesa o senso");
  await type('input[aria-label="Nome difesa"]', "Veleno");
  expect(host.querySelector('input[aria-label="Distanza difesa"]')).toBeNull();
  await click("Salva");
  await click("+ Nuova difesa o senso");
  await type('input[aria-label="Nome difesa"]', "Scurovisione");
  await select("Tipo difesa", "SENSE");
  await type('input[aria-label="Distanza difesa"]', "18");
  await click("Salva");
  await settle(1_700);

  let saved = cloudSheet().sheet;
  expect(saved.defenses).toMatchObject([{ name: "Veleno", type: "RESISTANCE" }, { name: "Scurovisione", type: "SENSE", meters: 18 }]);
  expect(saved.defenses[0].meters).toBeUndefined();
  expect(host.textContent).toContain("Scurovisione 18 m");
  expect(host.querySelector('[aria-label="Mostra in chat Veleno"]')).not.toBeNull();

  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Veleno"]')!.click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Elimina")!.click());
  await settle(1_700);
  saved = cloudSheet().sheet;
  expect(saved.defenses.map((entry: { name: string }) => entry.name)).toEqual(["Scurovisione"]);
});

it("crea e modifica un buff nel popup, senza salvare se si annulla", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const dialogButton = (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === label)!.click());
  await click("Modifica");
  await click("Aggiungi");
  await type('input[aria-label="Nome effetto"]', "Benedizione");
  await dialogButton("Annulla");
  expect(host.querySelector('[aria-label="Modifica Benedizione"]')).toBeNull();

  await click("Aggiungi");
  await type('input[aria-label="Nome effetto"]', "Benedizione");
  await dialogButton("Salva");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Benedizione"]')!.click());
  await type('input[aria-label="Nome effetto"]', "Benedetto");
  await dialogButton("Salva");
  await settle(1_700);
  expect(cloudSheet().sheet.effects).toMatchObject([{ name: "Benedetto", active: true, modifiers: [] }]);
});

it("scegliendo una condizione il buff prende la sua regola come descrizione", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Modifica");
  await click("Aggiungi");
  await type('input[aria-label="Nome effetto"]', "Poisoned");
  expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Descrizione effetto"]')?.value).toContain("svantaggio ai tiri per colpire e alle prove di caratteristica");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Salva")!.click());
  await settle(1_700);
  expect(cloudSheet().sheet.effects?.[0]).toMatchObject({ name: "Poisoned", description: expect.stringContaining("svantaggio") });
});

it("strumento con caratteristica a scelta: chiede la caratteristica e poi tira", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.combat.proficiencyBonus = 2;
  sheet.abilities.charisma = { score: 16, mod: 3, save: 3, saveProficient: false };
  // Formato salvato prima di proficiency/mods: solo il bonus (competenza + mod).
  sheet.tools = [{ id: "kit", name: "Disguise Kit", ability: "", bonus: 2 } as unknown as ToolEntry];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Disguise Kit");
  expect(host.querySelector(".ui-dialog")?.textContent).toContain("Scegli la caratteristica");
  expect(host.querySelector(".ui-dialog")?.textContent).toContain("Carisma +5");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent?.startsWith("Carisma"))!.click());
  await settle();
  expect(JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1).card.d20.formula).toContain("1d20+3[CHA]+2[PROF]");
});

it("le condizioni cambiano attacchi e TS, con il motivo nel titolo; Exhaustion toglie 2 per livello", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.abilities.strength = { score: 16, mod: 3, save: 3, saveProficient: false };
  sheet.abilities.dexterity = { score: 12, mod: 1, save: 1, saveProficient: false };
  sheet.abilities.wisdom = { score: 10, mod: 0, save: 0, saveProficient: false };
  sheet.actions = [{ id: "sword", name: "Spada", attack: { ability: "strength", bonus: 0, proficient: true }, damages: [{ dice: "1d8", ability: "strength", bonus: 0, type: "Tagliente", critDice: "1d8" }] }];
  sheet.effects = [{ id: "p", name: "Poisoned", active: true, modifiers: [] }, { id: "r", name: "Restrained", active: true, modifiers: [] }, { id: "e", name: "Exhaustion 1", active: true, modifiers: [] }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const last = () => JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1).card;
  const save = (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".saves button")].find((button) => button.textContent?.includes(label))!.click());
  await save("Destrezza");
  expect(last()).toMatchObject({ name: "TS Destrezza · svantaggio (Restrained) · Indebolimento 1 (−2)", d20: { mode: "disadvantage" } });
  await save("Saggezza");
  expect(last()).toMatchObject({ name: "TS Saggezza · Indebolimento 1 (−2)", d20: { mode: "normal", formula: "1d20-2[EXH]" } });
  await click("Azioni");
  await act(async () => host.querySelector<HTMLButtonElement>(".entry-use")!.click());
  expect(last()).toMatchObject({ name: "Spada · svantaggio (Poisoned, Restrained) · Indebolimento 1 (−2)", d20: { mode: "disadvantage" } });
});

it("lanciare un incantesimo di concentrazione mette l'effetto e toglie la concentrazione precedente", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.spells = [
    { id: "bless", name: "Bless", level: 1, prepared: true, ritual: false, concentration: true },
    { id: "hold", name: "Hold Person", level: 2, prepared: true, ritual: false, concentration: true },
  ];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  const cast = (name: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".entry-use")].find((button) => button.textContent?.includes(name))!.click());
  await cast("Bless");
  await settle(1_700);
  expect(cloudSheet().sheet.effects?.map((effect: { name: string }) => effect.name)).toEqual(["Concentrazione: Bless"]);
  await cast("Hold Person");
  await settle(1_700);
  expect(cloudSheet().sheet.effects?.map((effect: { name: string }) => effect.name)).toEqual(["Concentrazione: Hold Person"]);
});

it("crea, modifica ed elimina oggetti dello zaino nel popup", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, inventory: [{ name: "Leather Armor", count: 1, weight: null, equipped: false, properties: "AC", modifiers: "+1", description: "", _rowid: "armor" }] } });
  expect(sheet.inventory[0]).toMatchObject({ weight: null, properties: "AC", modifiersText: "+1" });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const dialogButton = (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === label)!.click());
  await click("Zaino");

  await click("+ Nuovo oggetto");
  await type('input[aria-label="Nome oggetto"]', "Frecce");
  await type('input[aria-label="Quantità oggetto"]', "20");
  await type('input[aria-label="Peso oggetto"]', "0.5");
  await dialogButton("Salva");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Leather Armor"]')!.click());
  await type('input[aria-label="Nome oggetto"]', "Armatura di cuoio");
  await dialogButton("Salva");
  await act(async () => host.querySelector<HTMLInputElement>('[aria-label="Equipaggiato Armatura di cuoio"]')!.click());
  await type('input[aria-label="Quantità Frecce"]', "18");
  await settle(1_700);

  let saved = cloudSheet().sheet.inventory;
  expect(saved).toMatchObject([{ id: "armor", name: "Armatura di cuoio", equipped: true, properties: "AC", modifiersText: "+1" }, { name: "Frecce", count: 18, weight: 1, equipped: false }]);
  expect(host.querySelector('[aria-label="Mostra in chat Frecce"]')).not.toBeNull();

  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Frecce"]')!.click());
  await dialogButton("Elimina");
  await settle(1_700);
  saved = cloudSheet().sheet.inventory;
  expect(saved.map((item: { name: string }) => item.name)).toEqual(["Armatura di cuoio"]);
});

it("modifica le monete nella tab Modifica e mostra il carico dello zaino", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, currency: { cp: 60, sp: null, gp: 12 }, inventory: [{ name: "Frecce", count: 20, weight: 0.05, _rowid: "arrows" }, { name: "Corda", count: null, weight: 10, _rowid: "rope" }] } });
  sheet.abilities.strength = { score: 10, mod: 0, save: 0, saveProficient: false };
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Zaino");
  expect(host.textContent).toContain("Carico 5,5 / 75 kg");
  // Nello Zaino le monete si leggono soltanto: si cambiano con i popup o nella tab Modifica.
  expect(host.querySelector('input[aria-label="Monete Argento"]')).toBeNull();

  await click("Modifica");
  await type('input[aria-label="Monete Argento"]', "7");
  await type('input[aria-label="Monete Oro"]', "");
  await settle(1_700);
  expect(cloudSheet().sheet.currency).toEqual({ cp: 60, sp: 7, gp: 0 });
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Monete Platino"]')!.value).toBe("0");
});

it("spende e guadagna monete dal popup e lo scrive in chat", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, currency: { gp: 2 } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Zaino");
  const lastMessage = () => JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1);
  const submit = () => act(async () => host.querySelector<HTMLButtonElement>('.ui-dialog button[type="submit"]')!.click());

  await click("Spendi monete");
  await type('input[aria-label="Spendi Oro"]', "3");
  expect(host.textContent).toContain("Monete insufficienti.");
  await type('input[aria-label="Spendi Oro"]', "");
  await type('input[aria-label="Spendi Argento"]', "3");
  await type('input[aria-label="Motivo"]', "Locanda");
  await submit();
  await settle(1_700);
  expect(cloudSheet().sheet.currency).toMatchObject({ sp: 7, gp: 1 });
  expect(lastMessage()).toMatchObject({ kind: "share", author: "Eroe", title: "Monete spese", card: { stats: [{ label: "Spese", value: "3 ma" }, { label: "Borsa", value: "1 mo, 7 ma" }], note: "Locanda" } });

  await click("Guadagna monete");
  await type('input[aria-label="Guadagna Platino"]', "1");
  await submit();
  await settle(1_700);
  expect(cloudSheet().sheet.currency).toMatchObject({ sp: 7, gp: 1, pp: 1 });
  expect(lastMessage()).toMatchObject({ title: "Monete guadagnate", card: { stats: [{ label: "Guadagnate", value: "1 mp" }, { label: "Borsa", value: "1 mp, 1 mo, 7 ma" }] } });
});

it("in chat si sceglie se parlare come personaggio o col proprio nome", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Messaggi");
  const lastMessage = () => JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1);
  const select = host.querySelector<HTMLSelectElement>('select[aria-label="Parla come"]')!;
  expect([...select.options].map((option) => option.textContent)).toEqual(["GM", "Eroe"]);
  const send = async (text: string) => {
    const box = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Nuovo messaggio"]')!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, text); box.dispatchEvent(new Event("input", { bubbles: true })); });
    await click("Invia");
    await settle();
  };

  await act(async () => { select.value = select.options[1].value; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await send("Avanti!");
  expect(lastMessage()).toMatchObject({ kind: "text", author: "Eroe", body: "Avanti!" });

  await act(async () => { select.value = ""; select.dispatchEvent(new Event("change", { bubbles: true })); });
  await send("Pausa pizza");
  expect(lastMessage()).toMatchObject({ kind: "text", author: "GM", body: "Pausa pizza" });
});

it("la CA si passa al calcolo automatico dal popup e mostra da cosa è data", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { ac: 12 }, abilities: { dexterity: { score: 14, mod: 2 } }, inventory: [{ name: "Cuoio", equipped: true, modifiers: "Item Type: Light Armor, AC 11", _rowid: "leather" }] } });
  sheet.combat.acMode = "manual";
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const metric = () => host.querySelector<HTMLButtonElement>("button.metric-explained")!;
  expect(metric().title).toBe("CA 12\nBase 12");
  await act(async () => metric().click());
  await act(async () => host.querySelector<HTMLInputElement>(".ui-dialog .action-form-check input")!.click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Salva")!.click());
  expect(metric().title).toBe("CA 13\nCuoio 11\nDES +2");
  await settle(1_700);
  expect(cloudSheet().sheet.combat).toMatchObject({ acMode: "auto", acBase: 10 });
});

it("nel popup dell'oggetto un modificatore somma caratteristica e competenza", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe", level: 1 }, combat: { ac: 10, proficiency_bonus: 2 }, abilities: { wisdom: { score: 16, mod: 3 } } } });
  sheet.inventory = [{ id: "robe", name: "Veste", count: 1, equipped: true, modifiers: [{ id: "m1", target: "ac", amount: 1 }] }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Zaino");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Veste"]')!.click());
  const select = host.querySelector<HTMLSelectElement>('select[aria-label="Aggiungi modificatore di caratteristica"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "wisdom");
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="Aggiungi bonus di competenza"]')!.click());
  await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="Moltiplica per il livello del personaggio"]')!.click());
  await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="Valore minimo 1"]')!.click());
  expect(host.querySelector('input[aria-label="Punteggio massimo"]')).toBeNull();
  const when = host.querySelector<HTMLSelectElement>('select[aria-label="Condizione del modificatore"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(when, "noArmor");
    when.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await click("Salva");
  await settle(1_700);
  expect(cloudSheet().sheet.inventory[0].modifiers[0]).toMatchObject({ target: "ac", amount: 1, ability: "wisdom", proficient: true, scale: "level", when: "noArmor", min: 1 });
  expect(host.querySelector(".inventory-mods")?.textContent).toBe("Classe armatura +1 +Saggezza +Competenza × livello (minimo +1) (senza armatura)");
});

it("nel popup Nuovo oggetto importa i campi da 5e.tools", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Zaino");
  await click("+ Nuovo oggetto");
  await click("Importa da 5e.tools");
  await settle();
  await click("Shield");
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Nome oggetto"]')!.value).toBe("Shield");
  expect(host.querySelector<HTMLSelectElement>('select[aria-label="Caratteristica modificata"]')!.value).toBe("ac");
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Valore modificatore"]')!.value).toBe("+2");
  // Il passaggio dal catalogo non fa dimenticare che l'oggetto è da salvare.
  await click("Chiudi");
  await click("Salva e chiudi");
  expect(host.querySelector(".ui-dialog")).toBeNull();
  await settle(1_700);
  expect(cloudSheet().sheet.inventory).toMatchObject([{ name: "Shield", count: 1, weight: 6, modifiers: [{ target: "ac", amount: 2 }], description: "Uno scudo." }]);
  expect(cloudSheet().sheet.inventory[0].modifiersText).toBeUndefined();
});

it("dallo zaino apre Nuova azione precompilata e la crea solo al salvataggio", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, inventory: [{ name: "Longsword", count: 1, properties: "1d8 Tagliente, Versatile", _rowid: "sword" }] } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const dialogButton = (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === label)!.click());
  await click("Zaino");
  await click("Crea azione");
  expect(host.querySelector(".ui-dialog h2")?.textContent).toBe("Nuova azione");
  expect([...host.querySelectorAll(".ui-dialog button")].some((button) => button.textContent === "Elimina")).toBe(false);
  await dialogButton("Annulla");
  await settle(1_700);
  expect(cloudSheet().sheet.actions).toEqual([]);

  await click("Crea azione");
  await dialogButton("Salva");
  await settle(1_700);
  expect(cloudSheet().sheet.actions).toMatchObject([{ name: "Longsword", attack: { ability: "strength", proficient: true }, damages: [{ dice: "1d8", type: "Tagliente" }] }]);
});

it("dal popup Modifica oggetto si creano azione e risorsa, salvando prima le modifiche", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, inventory: [{ name: "Pozione", count: 2, _rowid: "potion" }] } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const dialogButton = (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === label)!.click());
  const edit = (name: string) => act(async () => host.querySelector<HTMLButtonElement>(`[aria-label="Modifica ${name}"]`)!.click());
  await click("Zaino");
  await click("+ Nuovo oggetto");
  expect([...host.querySelectorAll(".ui-dialog button")].some((button) => button.textContent === "Crea azione")).toBe(false);
  await dialogButton("Annulla");

  await edit("Pozione");
  await type('input[aria-label="Nome oggetto"]', "Pozione di cura");
  await type('input[aria-label="Quantità oggetto"]', "5");
  await dialogButton("Crea risorsa");
  expect(host.querySelector(".ui-dialog h2")?.textContent).toBe("Nuova risorsa");
  await dialogButton("Aggiungi");

  await edit("Pozione di cura");
  await dialogButton("Crea azione");
  expect(host.querySelector(".ui-dialog h2")?.textContent).toBe("Nuova azione");
  await dialogButton("Salva");

  await edit("Pozione di cura");
  await dialogButton("Modifica risorsa");
  expect(host.querySelector(".ui-dialog h2")?.textContent).toBe("Modifica risorsa");
  await dialogButton("Annulla");
  await settle(1_700);
  const saved = cloudSheet().sheet;
  expect(saved.inventory).toMatchObject([{ name: "Pozione di cura", count: 5 }]);
  expect(saved.counters).toMatchObject([{ name: "Pozione di cura", max: 5, itemId: saved.inventory[0].id }]);
  expect(saved.actions).toMatchObject([{ name: "Pozione di cura" }]);
});

it("Crea risorsa dallo zaino e dai tratti: frecce collegate alla quantità, tratto con recupero scelto", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, inventory: [{ name: "Frecce", count: 20, _rowid: "arrows" }], traits: [{ name: "Recupero energie", description: "Recuperi PF.", _rowid: "wind" }] } });
  sheet.actions = [{ id: "bow", name: "Arco lungo", damage: "1d8" }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const dialogButton = (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === label)!.click());
  await click("Zaino");
  await click("Crea risorsa");
  expect(host.querySelector(".ui-dialog h2")?.textContent).toBe("Nuova risorsa");
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Massimo risorsa"]')!.value).toBe("20");
  // Dal popup risorsa si sceglie l'azione che la consuma.
  const bow = [...host.querySelectorAll<HTMLLabelElement>(".ui-dialog label")].find((label) => label.textContent?.includes("Arco lungo"))!.querySelector("input")!;
  await act(async () => bow.click());
  await dialogButton("Aggiungi");
  expect([...host.querySelectorAll("button")].some((button) => button.textContent === "Crea risorsa")).toBe(false);
  await click("Modifica risorsa");
  expect(host.querySelector(".ui-dialog h2")?.textContent).toBe("Modifica risorsa");
  await dialogButton("Annulla");

  await click("Tratti");
  await click("Crea risorsa");
  const recovery = host.querySelector<HTMLSelectElement>('select[aria-label="Recupero risorsa"]')!;
  await act(async () => { recovery.value = "short"; recovery.dispatchEvent(new Event("change", { bubbles: true })); });
  await dialogButton("Aggiungi");
  await settle(1_700);
  const saved = cloudSheet().sheet;
  expect(saved.counters).toMatchObject([
    { name: "Frecce", current: 20, max: 20, recovery: "none", itemId: saved.inventory[0].id },
    { name: "Recupero energie", current: 1, max: 1, recovery: "short", traitId: saved.traits[0].id },
  ]);
  expect(saved.actions[0].resourceId).toBe(saved.counters[0].id);

  // Usare l'azione scala una freccia dallo zaino.
  await click("Azioni");
  await click("Arco lungo");
  await settle(1_700);
  expect(cloudSheet().sheet.inventory[0].count).toBe(19);

  await click("Scheda");
  await click("Base");
  await click("Riduci Frecce");
  await settle(1_700);
  expect(cloudSheet().sheet.inventory[0].count).toBe(18);
  expect(host.textContent).toContain("18 / 20");

  // Nome e tasto chat mostrano la risorsa senza consumarla.
  await click("Mostra in chat Frecce");
  await act(async () => host.querySelector<HTMLButtonElement>(".resource-row .entry-use")!.click());
  await settle(1_700);
  expect(cloudSheet().sheet.inventory[0].count).toBe(18);

  await click("Messaggi");
  expect(host.textContent).toContain("Frecce −1 (19/20)");
  expect(host.textContent).toContain("Eroe usa Frecce: 18/20");
  expect(host.textContent?.match(/Eroe: 18\/20/g)).toHaveLength(2);
}, 10_000);

it("riordina lo zaino e mette in cima gli equipaggiati senza cambiare l'ordine salvato", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, inventory: [
    { name: "Corda", _rowid: "rope" }, { name: "Torcia", _rowid: "torch" }, { name: "Spada", equipped: true, _rowid: "sword" },
  ] } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const names = () => [...host.querySelectorAll(".inventory-item summary strong")].map((node) => node.textContent);
  await click("Zaino");
  await click("Modifica ordine");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Sposta su Torcia"]')!.click());
  await click("Fine");
  expect(names()).toEqual(["Torcia", "Corda", "Spada"]);

  await act(async () => [...host.querySelectorAll<HTMLLabelElement>("label")].find((label) => label.textContent?.includes("Equipaggiati in cima"))!.querySelector("input")!.click());
  expect(names()).toEqual(["Spada", "Torcia", "Corda"]);
  await settle(1_700);
  expect(cloudSheet().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Torcia", "Corda", "Spada"]);
});

it("nella tab Tratti crea, modifica e riordina i tratti con il form Roll20", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, traits: [{ name: "Scurovisione", source: "Elfo • Racial", description: "Vedi al buio.", _rowid: "dark" }] } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const dialogButton = (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === label)!.click());
  await click("Tratti");
  await click("+ Nuovo tratto");
  await type('input[aria-label="Nome tratto"]', "Mercante");
  const source = host.querySelector<HTMLSelectElement>('select[aria-label="Source tratto"]')!;
  expect([...source.options].map((option) => option.textContent)).toEqual(["Choose...", "Racial", "Class", "Feat", "Background", "Item", "Other"]);
  await act(async () => { source.value = "Background"; source.dispatchEvent(new Event("change", { bubbles: true })); });
  await type('input[aria-label="Source type tratto"]', "background");
  await dialogButton("Salva");

  // Tratto salvato prima del form: il testo "Elfo • Racial" riempie i due campi.
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Scurovisione"]')!.click());
  expect(host.querySelector<HTMLSelectElement>('select[aria-label="Source tratto"]')!.value).toBe("Racial");
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Source type tratto"]')!.value).toBe("Elfo");
  await dialogButton("Annulla");

  await click("Modifica ordine");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Sposta su Mercante"]')!.click());
  await click("Fine");
  await settle(1_700);
  expect(cloudSheet().sheet.traits).toMatchObject([{ name: "Mercante", source: "background • Background", sourceKind: "Background", sourceType: "background" }, { name: "Scurovisione" }]);
});

it("nel popup oggetto aggiunge modificatori scelti dalla lista", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { ac: 12 } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Zaino");
  await click("+ Nuovo oggetto");
  await type('input[aria-label="Nome oggetto"]', "Anello");
  await act(async () => host.querySelector<HTMLInputElement>(".ui-dialog .action-form-check input")!.click());
  await click("+ Modificatore");
  expect(host.querySelector(".ui-dialog")).not.toBeNull();
  const target = host.querySelector<HTMLSelectElement>('select[aria-label="Caratteristica modificata"]')!;
  await act(async () => { target.value = "save:wisdom"; target.dispatchEvent(new Event("change", { bubbles: true })); });
  await type('input[aria-label="Valore modificatore"]', "2");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Salva")!.click());
  await settle(1_700);
  expect(cloudSheet().sheet.inventory).toMatchObject([{ name: "Anello", equipped: true, modifiers: [{ target: "save:wisdom", amount: 2 }] }]);
  expect(host.querySelector(".inventory-mods")?.textContent).toBe("TS Saggezza +2");
});

it("un oggetto salvato con il vecchio testo Roll20 passa alla lista quando si riapre il form", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" } } });
  sheet.inventory = [{ id: "leather", name: "Cuoio", count: 1, equipped: true, modifiersText: "Item Type: Light Armor, AC 11, Volare +5" }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Zaino");
  expect(host.querySelector(".inventory-mods")?.textContent).toBe("Armatura leggera (CA base) 11");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Cuoio"]')!.click());
  expect(host.querySelector<HTMLSelectElement>('select[aria-label="Caratteristica modificata"]')!.value).toBe("armor:light");
  expect(host.querySelector(".ui-dialog")?.textContent).toContain("Testo Roll20 non riconosciuto: Volare +5");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Salva")!.click());
  await settle(1_700);
  expect(cloudSheet().sheet.inventory).toMatchObject([{ modifiers: [{ target: "armor:light", amount: 11 }], modifiersText: "Volare +5" }]);
});

it("un tratto ha modificatori sempre attivi e crea un'azione precompilata", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { initiative: 1 }, traits: [{ name: "Allerta", source: "Feat", description: "Sempre pronto.", _rowid: "alert" }] } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const dialogButton = (label: string) => act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === label)!.click());
  await click("Tratti");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Allerta"]')!.click());
  await click("+ Modificatore");
  const target = host.querySelector<HTMLSelectElement>('select[aria-label="Caratteristica modificata"]')!;
  await act(async () => { target.value = "initiative"; target.dispatchEvent(new Event("change", { bubbles: true })); });
  await type('input[aria-label="Valore modificatore"]', "5");
  await dialogButton("Salva");

  await click("Crea azione");
  expect(host.querySelector(".ui-dialog h2")?.textContent).toBe("Nuova azione");
  await dialogButton("Salva");
  await settle(1_700);
  const saved = cloudSheet().sheet;
  expect(saved.traits[0].modifiers).toMatchObject([{ target: "initiative", amount: 5 }]);
  expect(host.querySelector(".entry .inventory-mods")?.textContent).toBe("Iniziativa +5");
  expect(saved.actions).toMatchObject([{ name: "Allerta", description: "Sempre pronto." }]);

  await click("Scheda");
  await click("Base");
  expect(host.querySelector<HTMLElement>(".metric-explained[title^='Iniziativa']")?.title).toBe("Iniziativa +6\nDestrezza +0\nAllerta +5\nAltro +1");
});

it("la tab Modifica salva le opzioni e cambia i valori della scheda", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { initiative: 2 } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Modifica");
  await type('input[aria-label="Modificatore iniziativa"]', "3");
  const style = host.querySelector<HTMLSelectElement>('select[aria-label="Stile iniziativa"]')!;
  await act(async () => { style.value = "advantage"; style.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle(1_700);
  expect(cloudSheet().sheet.options).toMatchObject({ bonuses: { initiative: 3 }, initiativeMode: "advantage" });
  await click("Base");
  expect(host.querySelector<HTMLElement>(".metric-explained[title^='Iniziativa']")?.title).toBe("Iniziativa +5\nDestrezza +0\nOpzioni +3\nAltro +2");
});

it("nella tab Modifica aggiunge una multiclasse e aggiorna livello e slot", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe", class: "Wizard", level: 1 }, combat: { proficiency_bonus: 2 }, spellcasting: { ability: "@{intelligence_mod}+", slots: { level_1: { total: 2, expended: 0 } } } }, raw: { attributes: { base_level: { current: "1" } } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Modifica");
  await click("+ Multiclasse");
  const second = host.querySelector<HTMLSelectElement>('select[aria-label="2ª classe: classe"]')!;
  await act(async () => { second.value = "Cleric"; second.dispatchEvent(new Event("change", { bubbles: true })); });
  await type('input[aria-label="2ª classe: livello"]', "2");
  await settle(1_700);
  expect(cloudSheet().sheet).toMatchObject({ classes: [{ name: "Wizard", level: 1 }, { name: "Cleric", level: 2 }], identity: { level: 3, classDisplay: "Wizard 1 / Cleric 2" } });
  expect(cloudSheet().sheet.spellcasting.slots).toEqual({ level_1: { total: 4, used: 0 }, level_2: { total: 2, used: 0 } });
});

it("in Modifica ogni abilità ha competenza, Maestria e bonus in una sola riga", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe", level: 1 }, combat: { proficiency_bonus: 2 }, abilities: { wisdom: { score: 12, mod: 1, save: 1 } }, skills: { insight: { ability: "wisdom", bonus: 1, proficient: false } } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Modifica");
  expect(host.querySelector('[aria-label="Bonus insight"]')).toBeNull();
  const expertise = () => host.querySelector<HTMLInputElement>('input[aria-label="Maestria Intuizione"]')!;
  expect(expertise().disabled).toBe(true);
  await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="Competenza Intuizione"]')!.click());
  await act(async () => expertise().click());
  await type('input[aria-label="Bonus aggiuntivo Intuizione"]', "1");
  await settle(1_700);
  const saved = cloudSheet().sheet;
  expect(saved.skills.insight).toMatchObject({ proficient: true, bonus: 3 });
  expect(saved.options).toMatchObject({ expertise: ["insight"], bonuses: { "skill:insight": 1 } });

  await act(async () => host.querySelector<HTMLInputElement>('input[aria-label="Competenza TS Saggezza"]')!.click());
  await type('input[aria-label="Bonus aggiuntivo TS Saggezza"]', "1");
  await settle(1_700);
  expect(cloudSheet().sheet.abilities.wisdom).toMatchObject({ saveProficient: true, save: 3 });
  expect(cloudSheet().sheet.options.bonuses).toMatchObject({ "save:wisdom": 1 });

  expect([...host.querySelectorAll(".options-panel h2, .stack h2")].filter((node) => node.textContent === "Caratteristiche")).toHaveLength(1);
  await type('input[aria-label="Punteggio Saggezza"]', "14");
  await type('input[aria-label="Bonus aggiuntivo Saggezza"]', "2");
  await settle(1_700);
  expect(cloudSheet().sheet.abilities.wisdom).toMatchObject({ score: 14, mod: 2 });
  expect(cloudSheet().sheet.options.bonuses).toMatchObject({ "ability:wisdom": 2 });
}, 15_000);

const choose = async (label: string, value: string) => {
  const select = [...host.querySelectorAll("select")].find((item) => item.getAttribute("aria-label") === label);
  expect(select, label).toBeTruthy();
  await act(async () => { select!.value = value; select!.dispatchEvent(new Event("change", { bubbles: true })); });
};
const cloudEntries = () => [...(store.get("te:room:r1:sheets")?.values() ?? [])].map((value) => JSON.parse(value));

it("Journal: il GM crea cartelle e note con i permessi, il giocatore vede solo ciò che gli è concesso", async () => {
  await act(async () => root.render(<App/>));
  await settle();
  await click("Note");
  await click("Nuova cartella");
  await type('input[aria-label="Nome della cartella"]', "Avventura");
  await click("Salva");
  await settle();
  const folder = cloudEntries().find((entry) => entry.kind === "folder");
  expect(folder).toMatchObject({ sheet: { name: "Avventura" }, acl: { view: [], edit: [] } });

  await click("Nuova nota");
  await type('input[aria-label="Titolo della nota"]', "Indizio");
  await act(async () => { const area = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Testo della nota"]')!; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, "La chiave è nel pozzo."); area.dispatchEvent(new Event("input", { bubbles: true })); });
  await choose("Cartella", folder.sheet.id);
  await choose("Può vedere: aggiungi giocatore", "Marco");
  await click("Salva");
  await settle();
  await click("Nuova nota");
  await type('input[aria-label="Titolo della nota"]', "Piano segreto");
  await click("Salva");
  await settle();
  expect(cloudEntries().filter((entry) => entry.kind === "note").map((entry) => [entry.sheet.name, entry.sheet.folderId ?? null, entry.acl.view])).toEqual([["Indizio", folder.sheet.id, ["Marco"]], ["Piano segreto", null, []]]);
  const tags = () => [...host.querySelectorAll(".journal-note")].map((row) => [...row.querySelectorAll(".inventory-mods span")].map((tag) => tag.getAttribute("title") ?? tag.textContent));
  expect(tags()).toEqual([["Può vedere: Marco"], ["Solo GM"]]);

  await act(async () => root.unmount());
  localStorage.clear(); viewer.name = "Marco"; viewer.role = "PLAYER";
  root = createRoot(host);
  await act(async () => root.render(<App/>));
  await settle();
  await click("Note");
  expect(host.querySelector(".journal-folder strong")?.textContent).toBe("Avventura");
  expect([...host.querySelectorAll(".journal-open")].map((item) => item.textContent)).toEqual(["Indizio"]);
  expect(host.querySelector(".inventory-mods")).toBeNull();
  expect(host.textContent).not.toContain("Nuova nota");
  expect(host.querySelector('button[aria-label="Modifica Indizio"]')).toBeNull();
  await click("Indizio");
  expect(host.querySelector(".ui-dialog")?.textContent).toContain("La chiave è nel pozzo.");
});

it.each([
  ["Note", "Nuova nota", 'input[aria-label="Titolo della nota"]', "note"],
  ["Note", "Nuova cartella", 'input[aria-label="Nome della cartella"]', "folder"],
  ["Bestiario", "Nuova cartella", 'input[aria-label="Nome della cartella"]', "folder"],
])("%s, %s: Salva chiude subito il popup e crea una voce sola; se fallisce il popup si riapre", async (tab, button, field, kind) => {
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([{ schemaVersion: 1, id: "wolf", name: "Lupo", source: "XMM", creatureType: "Bestia", challengeRating: "1/4", ruleset: { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version }, size: "M", alignment: "N", ac: 13, hp: { average: 11, formula: "2d8+2" }, speed: "40 ft.", abilities: { dex: 15 }, saves: {}, skills: {}, passivePerception: 13, traits: [], actions: [], reactions: [], legendaryActions: [], importWarnings: [] }]));
  const puts: Array<(fail: boolean) => void> = [];
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => input.startsWith("/api/sheets") && init?.method === "PUT"
    ? new Promise<Response>((resolve) => { puts.push((fail) => resolve(fail ? new Response("{}", { status: 500 }) : apiFetch(input, init))); })
    : apiFetch(input, init));
  await act(async () => root.render(<App/>));
  await settle();
  await click(tab);
  await click(button);
  await type(field, "Indizio");
  const save = [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((item) => item.textContent === "Salva")!;
  await act(async () => save.click());
  expect(host.querySelector(".ui-dialog")).toBeNull();
  await act(async () => save.click());
  expect(puts).toHaveLength(1);
  // Server ancora in attesa: la voce è già in elenco.
  expect(host.textContent).toContain("Indizio");

  await act(async () => puts[0](true));
  await settle();
  expect(host.querySelector<HTMLInputElement>(field)?.value).toBe("Indizio");
  expect(cloudEntries()).toEqual([]);
  await click("Salva");
  await act(async () => puts[1](false));
  await settle();
  expect(host.querySelector(".ui-dialog")).toBeNull();
  expect(cloudEntries().map((entry) => [entry.kind, entry.sheet.name])).toEqual([[kind, "Indizio"]]);
});

it("Journal: eliminando una cartella il suo contenuto sale di un livello", async () => {
  const put = (entry: unknown) => apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry }) });
  const acl = { view: [], edit: [] };
  await put({ kind: "folder", sheet: { schemaVersion: 1, id: "outer", name: "Fuori" }, acl, updatedBy: "GM" });
  await put({ kind: "folder", sheet: { schemaVersion: 1, id: "inner", name: "Dentro", parentId: "outer" }, acl, updatedBy: "GM" });
  await put({ kind: "note", sheet: { schemaVersion: 1, id: "n1", name: "Nota", body: "", folderId: "inner" }, acl: { view: ["Marco", "Luca"], edit: ["*"] }, updatedBy: "GM" });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Note");
  expect([...host.querySelectorAll(".journal-note .inventory-mods span")].map((tag) => tag.getAttribute("title"))).toEqual(["Può vedere: Marco, Luca", "Può modificare: Tutti"]);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await click("Modifica Dentro");
  await click("Elimina");
  await settle(1_700);
  const byId = Object.fromEntries(cloudEntries().map((entry) => [entry.sheet.id, entry]));
  expect(byId.inner.deletedAt).toEqual(expect.any(Number));
  expect(byId.n1.sheet.folderId).toBe("outer");
  expect([...host.querySelectorAll(".journal-folder strong")].map((item) => item.textContent)).toEqual(["Fuori"]);
  vi.restoreAllMocks();
});

it("i pallini dell'Indebolimento creano, cambiano e tolgono l'effetto della scheda", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { hp: { current: 5, max: 10 } } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Indebolimento 3"]')!.click());
  expect(host.querySelector('[aria-label="Indebolimento: livello 3 su 6"]')).not.toBeNull();
  await settle(1_700);
  expect(cloudSheet().sheet.effects?.map((effect: { name: string }) => effect.name)).toEqual(["Indebolimento 3"]);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Indebolimento 3"]')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Indebolimento 2"]')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Indebolimento 1"]')!.click());
  await settle(1_700);
  expect(cloudSheet().sheet.effects).toEqual([]);
});

it("i PE si aggiungono dal popup e superata la soglia la scheda avvisa che si può salire di livello", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe", level: 1, experience: "250" }, combat: { hp: { current: 5, max: 10 } } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  expect(host.querySelector(".xp-text")?.textContent).toBe("PE 250 / 300");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica esperienza di Eroe"]')!.click());
  await type('input[aria-label="PE da aggiungere o togliere"]', "100");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "+ Aggiungi")!.click());
  expect(host.querySelector(".xp-ready")?.textContent).toBe("↑ Pronto per il livello 2");
  expect(host.querySelector(".level-up-open.ready")?.textContent).toBe("↑ Sali di livello");
  await settle(1_700);
  expect(cloudSheet().sheet.identity.experience).toBe("350");
});

it("Sali di livello: sottoclasse al 3 e ASI al 4, con riepilogo prima della conferma e messaggio in chat", async () => {
  const sheet = createBlankSheet("Eroe");
  sheet.classes = [{ name: "Fighter", level: 2 }];
  sheet.identity = { ...sheet.identity, level: 2, className: "Fighter" };
  sheet.combat.hp = { current: 20, max: 20, temp: 0 };
  sheet.combat.hitDice = { current: 2, max: 2, die: "d10" };
  sheet.abilities.strength = { ...sheet.abilities.strength, score: 15, mod: 2 };
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("↑ Sali di livello");
  await settle();
  const confirm = () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Conferma")!;
  expect(confirm().disabled).toBe(true);
  await choose("Sottoclasse", "Samurai");
  expect(host.querySelector(".ui-dialog")?.textContent).toContain("Privilegi di Samurai da aggiungere ai tratti");
  await choose("Sottoclasse", "Champion");
  expect(host.querySelector(".ui-dialog")?.textContent).not.toContain("da aggiungere ai tratti");
  const summary = () => [...host.querySelectorAll(".level-up-summary li")].map((item) => item.textContent);
  expect(summary()).toEqual(["Livello 2 → 3: Champion Fighter 3", "PF massimi 20 → 26", "Dadi vita 2 → 3", "Nuovo tratto: Tactical Shift", "Nuovo tratto: Improved Critical", "Second Wind 2 → 3", "Privilegi da impostare se hanno modificatori, risorse, azioni o effetti: Tactical Shift, Improved Critical"]);
  // Le classi senza 13 nella caratteristica principale non si possono prendere.
  expect(host.querySelector<HTMLOptionElement>('option[value="Wizard"]')?.disabled).toBe(true);
  await act(async () => confirm().click());
  await settle(1_700);
  expect(cloudSheet().sheet.identity).toMatchObject({ level: 3, subclass: "Champion" });
  expect(JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1)).toMatchObject({ title: "Eroe sale al livello 3", visibility: "everyone" });

  await click("↑ Sali di livello");
  await settle();
  expect(confirm().disabled).toBe(true);
  await act(async () => host.querySelector<HTMLInputElement>('input[name="level-up-feat"]')!.click());
  await choose("Caratteristica +2", "strength");
  expect(summary()).toContain("FOR 15 → 17");
  await act(async () => confirm().click());
  await settle(1_700);
  expect(cloudSheet().sheet.traits).toMatchObject([{ name: "Tactical Shift", description: "Testo del privilegio" }, { name: "Improved Critical" }, { name: "Ability Score Improvement", featureId: "Fighter:4:feat" }]);
});

it("il GM divide i PE di un incontro tra i PG scelti dalla tab Turni", async () => {
  for (const name of ["Ada", "Bea"]) {
    const sheet = importRoll20({ character: { name }, normalized: { identity: { character_name: name, experience: "100" }, combat: { hp: { current: 5, max: 10 } } } });
    await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  }
  await act(async () => root.render(<App/>));
  await settle();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Turni"]')!.click());
  await click("Punti esperienza");
  await type('input[aria-label="PE dell\'incontro"]', "1000");
  expect(host.querySelector(".ui-dialog small")?.textContent).toBe("500 PE a ciascuno dei 2 PG");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Dai PE")!.click());
  await settle(1_700);
  const xp = [...store.get("te:room:r1:sheets")!.values()].map((value) => JSON.parse(value).sheet.identity.experience);
  expect(xp).toEqual(["600", "600"]);
});

it("nella tab Modifica la sottoclasse si sceglie dal menu della classe, o si scrive a mano", async () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe", class: "Fighter", level: 3 }, combat: { proficiency_bonus: 2 } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Modifica");
  const pick = async (value: string) => { const select = host.querySelector<HTMLSelectElement>('select[aria-label="Classe principale: sottoclasse"]')!; await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); }); };
  expect([...host.querySelectorAll<HTMLOptionElement>('select[aria-label="Classe principale: sottoclasse"] option')].map((option) => option.value)).toEqual(["", "Battle Master", "Champion", "Eldritch Knight", "Psi Warrior", "Arcane Archer", "Cavalier", "Samurai", "Rune Knight", "custom"]);
  await pick("Eldritch Knight");
  await settle(1_700);
  expect(cloudSheet().sheet.classes[0].subclass).toBe("Eldritch Knight");
  await pick("custom");
  await type('input[aria-label="Classe principale: nome sottoclasse"]', "Rune Knight");
  await settle(1_700);
  expect(cloudSheet().sheet.classes[0].subclass).toBe("Rune Knight");
});

it("nel popup dell'effetto Ira il bonus ai danni mostra il valore calcolato dal livello da barbaro", async () => {
  const sheet = createBlankSheet("Eroe");
  sheet.classes = [{ name: "Barbarian", level: 9 }];
  sheet.identity.level = 9;
  sheet.effects = [{ id: "ira", name: "Ira", active: true, modifiers: [{ id: "danni", target: "damage", amount: 0, scale: "rage" }] }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Modifica");
  await act(async () => host.querySelector<HTMLButtonElement>('.effects-list [aria-label="Modifica Ira"]')!.click());
  expect(host.querySelector(".ui-dialog .modifier-bonus small")?.textContent).toBe("+ danni d'Ira: +3 (totale +3)");
});

it("Sali di livello: se 5e.tools non risponde si può riprovare o confermare senza privilegi", async () => {
  const { loadProgression } = await import("./fivetoolsApi");
  vi.mocked(loadProgression).mockRejectedValueOnce(new Error("offline"));
  const sheet = createBlankSheet("Eroe");
  sheet.classes = [{ name: "Fighter", level: 1 }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("↑ Sali di livello");
  await settle();
  expect(host.querySelector('.ui-dialog [role="alert"]')?.textContent).toContain("Privilegi non caricati");
  expect([...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Conferma")!.disabled).toBe(false);
  await click("Riprova");
  expect(host.querySelector('.ui-dialog [role="alert"]')).toBeNull();
});

it("Magia: conteggio dei preparati e incantesimo segnato come sempre preparato dal popup", async () => {
  const sheet = createBlankSheet("Maga");
  sheet.spells = [
    { id: "light", name: "Luce", level: 0, prepared: true, ritual: false, concentration: false },
    { id: "sleep", name: "Sonno", level: 1, prepared: true, ritual: false, concentration: false },
    { id: "bless", name: "Benedizione", level: 1, prepared: true, ritual: false, concentration: false },
  ];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  const head = () => host.querySelector(".spell-head")?.textContent;
  expect(head()).toContain("2Preparati");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Benedizione"]')!.click());
  const label = [...host.querySelectorAll<HTMLLabelElement>(".spell-form .action-form-check")].find((item) => item.textContent?.trim() === "Sempre preparato")!;
  await act(async () => label.querySelector("input")!.click());
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".spell-form button")].find((item) => item.textContent === "Salva")!.click());
  expect(head()).toContain("1Preparati (+1 sempre)");
  expect(host.querySelector<HTMLButtonElement>('[aria-label="Sempre preparato Benedizione"]')!.disabled).toBe(true);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Preparato Sonno"]')!.click());
  expect(head()).toContain("0Preparati (+1 sempre)");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Luce"]')!.click());
  expect(host.querySelector(".spell-form")?.textContent).not.toContain("Sempre preparato");
});

it("Magia: il massimo dei preparati viene dalle classi, col modificatore, e si evidenzia se superato", async () => {
  const sheet = createBlankSheet("Maga");
  sheet.classes = [{ name: "Sorcerer", level: 1 }];
  sheet.options = { ...sheet.options, preparedBonus: -1 };
  sheet.spells = ["a", "b"].map((id) => ({ id, name: id, level: 1, prepared: true, ritual: false, concentration: false }));
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Magia");
  expect(host.querySelector(".spell-head .over strong")?.textContent).toBe("2 / 1");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Preparato a"]')!.click());
  expect(host.querySelector(".spell-head .over")).toBeNull();
});

it("Sali di livello: i privilegi di una sottoclasse fuori dal PHB 2024 si ricordano solo ai livelli di sottoclasse", async () => {
  const sheet = createBlankSheet("Eroe");
  sheet.classes = [{ name: "Fighter", level: 4, subclass: "Samurai" }];
  sheet.identity.level = 4;
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("↑ Sali di livello");
  await settle();
  expect(host.querySelector(".level-up")?.textContent).toContain("Livello 4 → 5");
  expect(host.querySelector(".level-up")?.textContent).not.toContain("Privilegi di Samurai");
});

it("l'avviso del level up nei Tratti si chiude solo dopo la conferma", async () => {
  const sheet = createBlankSheet("Eroe");
  sheet.levelUpNotes = [{ title: "Livello 3 (Fighter 3)", lines: ["Second Wind 2 → 3"] }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  // Avviso nei Tratti: annullando la conferma resta, confermando sparisce.
  await click("Tratti");
  expect(host.querySelector(".level-up-notes")?.textContent).toContain("Second Wind 2 → 3");
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  await click("Chiudi avviso");
  expect(ask.mock.calls[0][0]).toContain("non sarà più visualizzabile fino al prossimo level up");
  expect(host.querySelector(".level-up-notes")).not.toBeNull();
  ask.mockReturnValue(true);
  await click("Chiudi avviso");
  ask.mockRestore();
  expect(host.querySelector(".level-up-notes")).toBeNull();
  await settle(1_700);
  expect(cloudSheet().sheet.levelUpNotes).toBeUndefined();
});

it("Sali di livello: talento dalla lista, scritto a mano, e Dono epico con le sue caratteristiche", async () => {
  const sheet = createBlankSheet("Eroe");
  sheet.classes = [{ name: "Fighter", level: 18, subclass: "Champion" }];
  sheet.identity.level = 18;
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  const choose = async (label: string, value: string) => { const select = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!; await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); }); };
  const mode = async (index: number) => act(async () => host.querySelectorAll<HTMLInputElement>('input[name="level-up-feat"]')[index].click());
  const confirm = () => [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Conferma")!;
  await click("↑ Sali di livello");
  await settle();
  await mode(0);
  await choose("Dono epico", "Boon of Offense");
  expect([...[...host.querySelectorAll("select")].find((item) => item.getAttribute("aria-label") === "Caratteristica +1")!.options].map((item) => item.value)).toEqual(["", "strength", "dexterity"]);
  expect(confirm().disabled).toBe(true);
  await mode(3);
  await choose("Talento", "custom");
  expect(confirm().disabled).toBe(true);
  await type('input[aria-label="Talento: nome"]', "Mio talento");
  expect(confirm().disabled).toBe(false);
  await choose("Talento", "Sentinel");
  expect(host.querySelector(".level-up-feat")?.textContent).toBe("Testo di Sentinel");
  expect(host.querySelector(".level-up")?.textContent).toContain("Sentinel: +1 a FOR o DES ed effetti del talento");
  await act(async () => confirm().click());
  await settle(1_700);
  expect(cloudSheet().sheet.traits).toMatchObject([{ name: "Sentinel", description: "Testo di Sentinel", featureId: "Fighter:19:feat" }]);
});

it("Sali di livello: senza la lista dei talenti il nome si scrive a mano", async () => {
  const { loadFeats } = await import("./fivetoolsApi");
  vi.mocked(loadFeats).mockRejectedValueOnce(new Error("offline"));
  const sheet = createBlankSheet("Eroe");
  sheet.classes = [{ name: "Fighter", level: 3, subclass: "Champion" }];
  sheet.identity.level = 3;
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("↑ Sali di livello");
  await settle();
  await act(async () => host.querySelectorAll<HTMLInputElement>('input[name="level-up-feat"]')[2].click());
  expect(host.querySelector('select[aria-label="Talento"]')).toBeNull();
  expect(host.querySelector('input[aria-label="Talento: nome"]')).not.toBeNull();
});

it("doppio clic sulla barra riduce la finestra; solo un vero trascinamento la sposta", async () => {
  window.history.replaceState(null, "", "/?view=messages");
  await act(async () => root.render(<App/>));
  await settle();
  const bar = host.querySelector<HTMLElement>(".floating-handle")!;
  bar.setPointerCapture = noop; bar.releasePointerCapture = noop;
  const pointer = (type: string, screenX: number) => act(async () => { bar.dispatchEvent(new MouseEvent(type, { bubbles: true, buttons: type === "pointerup" || type === "dblclick" ? 0 : 1, screenX, screenY: 10 })); });
  openPanel.mockClear();
  // Due clic con un tremolio di 2 px: riaprire la finestra a dimensione piena annullerebbe la riduzione.
  for (let i = 0; i < 2; i++) { await pointer("pointerdown", 10); await pointer("pointermove", 12); await pointer("pointerup", 12); }
  await settle();
  expect(openPanel).not.toHaveBeenCalled();
  await pointer("dblclick", 12);
  expect(openPanel).toHaveBeenCalledExactlyOnceWith("messages", undefined, undefined, expect.objectContaining({ height: bar.offsetHeight }));

  await pointer("pointerdown", 10); await pointer("pointermove", 60); await pointer("pointerup", 60);
  expect(openPanel).toHaveBeenLastCalledWith("messages", { left: 74, top: 100 }, undefined, expect.anything());

  // Tasto rilasciato fuori dalla finestra: il pointerup non arriva, ma ripassandoci sopra non deve seguire il mouse.
  await pointer("pointerdown", 10); await pointer("pointermove", 60); await settle();
  openPanel.mockClear();
  await act(async () => { bar.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, buttons: 0, screenX: 200, screenY: 10 })); });
  await settle();
  expect(openPanel).not.toHaveBeenCalled();

  // Zoom del browser al 125%: 50 pixel di schermo sono 40 della pagina. Il rapporto si misura dal mouse sulla finestra ferma.
  await settle(350);
  const hover = (screenX: number, clientX: number) => act(async () => { window.dispatchEvent(new MouseEvent("pointermove", { screenX, clientX })); });
  await hover(0, 0); await hover(250, 200);
  await pointer("pointerdown", 10); await pointer("pointermove", 60); await pointer("pointerup", 60);
  expect(openPanel).toHaveBeenLastCalledWith("messages", { left: 64, top: 100 }, undefined, expect.anything());
});

it("Porta davanti salva le modifiche in attesa, poi la finestra riaperta riprende da dov'era", async () => {
  for (const name of ["Anna", "Bruno"]) {
    const sheet = importRoll20({ character: { name }, normalized: { identity: { character_name: name } } });
    await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  }
  window.history.replaceState(null, "", "/?view=sheet");
  await act(async () => root.render(<App/>));
  await settle();
  const select = () => host.querySelector<HTMLSelectElement>(".floating-select")!;
  const bruno = [...select().options].find((option) => option.textContent === "Bruno")!.value;
  await act(async () => { select().value = bruno; select().dispatchEvent(new Event("change", { bubbles: true })); });
  await click("Zaino");
  await click("Porta davanti");
  await settle();
  const state = (raisePanel.mock.lastCall as unknown as unknown[])[3];
  expect(state).toMatchObject({ tab: "sheet", activeId: bruno, sheetTab: "inventory" });

  raisedState.value = state;
  await act(async () => root.render(<App key="riaperta"/>));
  await settle();
  raisedState.value = null;
  expect(select().value).toBe(bruno);
  expect(host.querySelector(".sheet-tabs .active")?.textContent).toBe("Zaino");
});

it("Turno successivo mostra subito turno e PF rigenerati; se Owlbear non salva tornano com'erano", async () => {
  const sheet = importRoll20({ character: { name: "Ada" }, normalized: { identity: { character_name: "Ada" } } });
  sheet.combat.hp = { current: 5, max: 20, temp: 0 };
  sheet.effects = [{ id: "r", name: "Rigenerazione", active: true, modifiers: [{ id: "m", target: "regeneration", amount: 4 }] }];
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  viewer.turns = [{ id: "e1", name: "Goblin", initiative: 12 }, { id: "e2", name: "Ada", initiative: 8, characterId: sheet.id }];
  let fail: (reason: Error) => void = () => undefined;
  saveTurns.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  await act(async () => root.render(<App/>));
  await settle();
  await act(async () => host.querySelector<HTMLButtonElement>('.app-tabs [aria-label="Turni"]')!.click());
  const hp = () => host.querySelector<HTMLInputElement>('input[aria-label="PF di Ada"]')!.value;
  expect(hp()).toBe("5");
  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Turno successivo"]')!.click());
  // Owlbear non ha ancora risposto.
  expect(hp()).toBe("9");
  expect(host.querySelector(".turn-row.current")?.textContent).toContain("Ada");
  await act(async () => fail(new Error("spazio finito")));
  await settle();
  expect(hp()).toBe("5");
  expect(host.querySelector(".turn-row.current")?.textContent).toContain("Goblin");
});

it("il nome cambiato nei turni si vede subito; se Owlbear non salva torna quello di prima", async () => {
  viewer.turns = [{ id: "e1", name: "Goblin", initiative: 12 }];
  let fail: (reason: Error) => void = () => undefined;
  saveTurns.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  await act(async () => root.render(<App/>));
  await settle();
  await click("Turni");
  await click("Modifica Goblin");
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Nome nel turn order"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Capo"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => document.querySelector<HTMLButtonElement>(".ui-dialog [data-save]")!.click());
  expect(host.querySelector(".turn-name")?.textContent).toContain("Capo");
  await act(async () => fail(new Error("spazio finito")));
  await settle();
  expect(host.querySelector(".turn-name")?.textContent).toContain("Goblin");
  expect(notify).toHaveBeenCalledWith("spazio finito", "ERROR");
});

it("il numero sulla tab Turni non conta per i giocatori i token nascosti", async () => {
  viewer.turns = [{ id: "e1", name: "Ada", initiative: 12 }, { id: "e2", name: "Assassino", initiative: 9, hidden: true }];
  viewer.name = "Marco"; viewer.role = "PLAYER";
  await act(async () => root.render(<App/>));
  await settle();
  expect(host.querySelector('.app-tabs [aria-label="Turni"]')?.textContent).toBe("1");
});

it("le immagini dei mostri nei turni arrivano quando la mappa è pronta, anche se il pannello si è caricato prima", async () => {
  viewer.turns = [{ id: "t1", name: "Guard", initiative: 1, tokenId: "token-guard" }];
  await act(async () => root.render(<App/>));
  await settle();
  await click("Turni");
  expect(host.querySelector(".turn-avatar img")).toBeNull();
  tokenScene.images = { "token-guard": "https://owlbear.example/guard.png" };
  await act(async () => tokenScene.ready.forEach((callback) => callback()));
  await settle();
  expect(host.querySelector(".turn-avatar img")?.getAttribute("src")).toBe("https://owlbear.example/guard.png");
  tokenScene.images = {};
});

it("un mostro nei turni senza token leggibile mostra l'immagine del Bestiario", async () => {
  const { import5eToolsMonsters } = await import("./import5etools");
  const guard = { ...import5eToolsMonsters({ monster: [{ name: "Guard", source: "XMM" }] })[0], id: "guard", image: "https://bestiary.example/guard.webp" };
  localStorage.setItem(STORAGE_MONSTERS, JSON.stringify([guard]));
  viewer.turns = [{ id: "t1", name: "Guard", initiative: 1, tokenId: "altra-scena", characterId: "guard" }];
  await act(async () => root.render(<App/>));
  await settle();
  await click("Turni");
  expect(host.querySelector(".turn-avatar img")?.getAttribute("src")).toBe("https://bestiary.example/guard.webp");
});

it("l'iniziativa dalla scheda entra nei turni senza aspettare il salvataggio della chat", async () => {
  const sheet = importRoll20({ character: { name: "Ada" }, normalized: { identity: { character_name: "Ada" } } });
  await apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet, acl: { view: [], edit: [] }, updatedBy: "GM" } }) });
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => init?.method === "POST" ? new Promise(() => undefined) : apiFetch(input, init));
  await act(async () => root.render(<App/>));
  await settle();
  await act(async () => [...host.querySelectorAll<HTMLElement>(".metric")].find((item) => item.textContent?.includes("Iniziativa"))!.click());
  await settle();
  expect(setInitiative).toHaveBeenCalledWith(sheet.id, "Ada", expect.any(Number), expect.any(Number));
});

it("dal telefono il turno cambia subito, una rilettura più vecchia non lo riporta indietro e senza rete torna com'era", async () => {
  const value = { round: 1, activeIndex: 0, entries: [{ id: "e1", name: "Goblin", initiative: 12 }, { id: "e2", name: "Orco", initiative: 8 }] };
  let finish: (response: Response) => void = () => undefined;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    if (!input.startsWith("/api/room-state")) return apiFetch(input, init);
    return init?.method === "PUT" ? new Promise<Response>((resolve) => { finish = resolve; }) : Promise.resolve(Response.json({ state: { turns: { value, updatedAt: 1 } } }));
  });
  const poll = vi.spyOn(globalThis, "setInterval");
  await act(async () => root.render(<App phone={{ room: "r1", name: "GM", gmToken: "t" }}/>));
  await settle();
  const refresh = poll.mock.calls.filter(([, ms]) => ms === 10_000).map(([callback]) => callback as () => void);
  poll.mockRestore();
  expect(refresh).toHaveLength(1);
  const current = () => host.querySelector(".turn-row.current")?.textContent;
  await act(async () => host.querySelector<HTMLButtonElement>('.app-tabs [aria-label="Turni"]')!.click());
  expect(current()).toContain("Goblin");
  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Turno successivo"]')!.click());
  expect(current()).toContain("Orco");
  await act(async () => refresh[0]());
  await settle();
  expect(current()).toContain("Orco");
  await act(async () => finish(new Response("{}", { status: 500 })));
  await settle();
  expect(current()).toContain("Goblin");
});

const stored = (id: string) => JSON.parse(store.get("te:room:r1:sheets")?.get(id) ?? "null")?.sheet;
const lastMessage = () => JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").at(-1);
const submitDialog = () => act(async () => host.querySelector<HTMLFormElement>(".ui-dialog form")!.requestSubmit());
const putPc = (name: string, edit: string[], extra = {}) => apiFetch("/api/sheets", { method: "PUT", body: JSON.stringify({ room: "r1", rev: 0, entry: { kind: "pc", sheet: { ...createBlankSheet(name), id: name.toLowerCase(), ...extra }, acl: { view: [], edit }, updatedBy: "GM" } }) });

it("doppio clic su Mostra in chat: un messaggio solo; voci diverse, o la stessa più tardi, si mandano", async () => {
  await putPc("Ada", [], { inventory: ["Corda", "Torcia"].map((name) => ({ id: name, name, count: 1, weight: null, equipped: false })) });
  await act(async () => root.render(<App/>));
  await settle();
  await click("Zaino");
  const titles = () => JSON.parse(localStorage.getItem(STORAGE_MESSAGES) ?? "[]").map((message: { title: string }) => message.title);
  await click("Mostra in chat Corda");
  await click("Mostra in chat Corda");
  await click("Mostra in chat Torcia");
  await settle();
  expect(titles()).toEqual(["Corda", "Torcia"]);
  await settle(1_000);
  await click("Mostra in chat Torcia");
  await settle();
  expect(titles()).toEqual(["Corda", "Torcia", "Torcia"]);
  expect(host.querySelector(".inventory-item[open]")).toBeNull();
});

it("doppio clic che chiude un popup: il secondo clic non tocca ciò che c'è sotto", async () => {
  await act(async () => root.render(<App/>));
  await settle();
  await click("Note");
  await click("Nuova cartella");
  const press = (label: string, detail: number) => act(async () => { [...host.querySelectorAll("button")].find((item) => item.textContent === label)!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail })); });
  await press("Annulla", 1);
  await press("Nuova nota", 2);
  expect(host.querySelector(".ui-dialog")).toBeNull();
  await press("Nuova nota", 1);
  expect(host.querySelector(".ui-dialog h2")?.textContent).toBe("Nuova nota");
});

// Doppio clic su Salva con il server lento: ogni popup che crea una voce deve crearne una sola.
it.each<[string, string[], string, string, () => unknown[]]>([
  ["azione", ["Azioni", "+ Nuova azione"], ".action-form input", "", () => stored("ada").actions],
  ["incantesimo", ["Magia", "+ Aggiungi trucchetto"], ".action-form input", "", () => stored("ada").spells],
  ["oggetto", ["Zaino", "+ Nuovo oggetto"], 'input[aria-label="Nome oggetto"]', "", () => stored("ada").inventory],
  ["tratto", ["Tratti", "+ Nuovo tratto"], 'input[aria-label="Nome tratto"]', "", () => stored("ada").traits],
  ["risorsa", ["+ Nuova risorsa"], 'input[aria-label="Nome risorsa"]', "", () => stored("ada").counters],
  ["competenza", ["+ Nuova competenza"], 'input[aria-label="Nome competenza"]', "", () => stored("ada").proficiencies],
  ["difesa", ["+ Nuova difesa o senso"], 'input[aria-label="Nome difesa"]', "", () => stored("ada").defenses],
  ["effetto", ["Modifica", "Aggiungi"], 'input[aria-label="Nome effetto"]', "", () => stored("ada").effects],
  ["oggetto comune", ["Inventario comune", "+ Nuovo oggetto"], 'input[aria-label="Nome oggetto"]', "", () => stored("shared-inventory").inventory],
  ["mostro", ["Bestiario", "Nuovo mostro"], 'input[aria-label="Nome del mostro"]', "", () => JSON.parse(localStorage.getItem(STORAGE_MONSTERS) ?? "[]")],
  ["personaggio", ["Libreria", "Nuovo personaggio"], 'input[aria-label="Nome del personaggio"]', "Scheda vuota", () => cloudEntries().filter((entry) => entry.sheet.name === "Doppio")],
])("doppio clic su Salva, una voce sola: %s", async (_name, path, field, label, saved) => {
  await putPc("Ada", []);
  await act(async () => root.render(<App/>));
  await settle();
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => { if (init?.method === "PUT") await new Promise((resolve) => setTimeout(resolve, 300)); return apiFetch(input, init); });
  for (const step of path) await click(step);
  await type(field, "Doppio");
  const save = label ? [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((item) => item.textContent === label)! : [...host.querySelectorAll<HTMLButtonElement>(".ui-dialog .action-form-buttons button")].at(-1)!;
  await act(async () => save.click());
  expect(host.querySelector(".ui-dialog")).toBeNull();
  await act(async () => save.click());
  await settle(2_200);
  expect(saved()).toHaveLength(1);
});

it("inventario comune: si crea, modifica ed elimina un oggetto, e l'aggiunta va in chat", async () => {
  await act(async () => root.render(<App/>));
  await settle();
  await click("Inventario comune");
  expect(host.querySelector("main form")).toBeNull();
  await click("+ Nuovo oggetto");
  expect(host.querySelector(".ui-dialog")?.textContent).toContain("Importa da 5e.tools");
  expect(host.querySelector(".ui-dialog")?.textContent).not.toContain("Equipaggiato");
  await type('input[aria-label="Nome oggetto"]', "Corda");
  await type('input[aria-label="Peso oggetto"]', "2");
  await submitDialog();
  await settle();
  expect(stored("shared-inventory").inventory).toMatchObject([{ name: "Corda", count: 1, weight: 4 }]);
  expect(lastMessage()).toMatchObject({ kind: "share", author: "GM", visibility: "everyone", card: { name: "Corda", subtitle: "Aggiunto all'inventario comune" } });
  await click("Modifica Corda");
  await type('input[aria-label="Nome oggetto"]', "Corda di seta");
  await submitDialog();
  await settle();
  expect(stored("shared-inventory").inventory).toMatchObject([{ name: "Corda di seta" }]);
  await click("Modifica Corda di seta");
  await click("Elimina");
  await settle();
  expect(stored("shared-inventory").inventory).toEqual([]);
});

it("un giocatore manda i suoi oggetti e monete all'inventario comune e li riprende solo per le schede che può modificare", async () => {
  viewer.name = "Marco"; viewer.role = "PLAYER";
  legacyInventory.items = [{ id: "old", name: "Torcia", quantity: 2, description: "", updatedAt: 1 }];
  await putPc("Ada", ["Marco"], { inventory: [{ id: "i", name: "Frecce", count: 20, equipped: true }], currency: { gp: 10 } });
  await putPc("Bea", []);
  await act(async () => root.render(<App/>));
  await settle();
  await click("Zaino");
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".inventory-body button")].find((button) => button.textContent === "Sposta")!.click());
  expect([...host.querySelectorAll('select[aria-label="Destinazione"] option')].map((option) => option.textContent)).toEqual(["Inventario comune"]);
  await type('input[aria-label="Quantità da spostare"]', "5");
  await submitDialog();
  await settle();
  expect(stored("ada").inventory).toMatchObject([{ name: "Frecce", count: 15, equipped: true }]);
  expect(stored("shared-inventory").inventory).toMatchObject([{ name: "Torcia", count: 2 }, { name: "Frecce", count: 5, equipped: false }]);
  expect(lastMessage()).toMatchObject({ author: "Ada", visibility: "everyone", card: { name: "Frecce", stats: [{ value: "5" }, { label: "Da", value: "Ada" }, { label: "A", value: "Inventario comune" }] } });
  await click("Sposta monete");
  await type('input[aria-label="Sposta Oro"]', "4");
  await submitDialog();
  await settle();
  expect(stored("ada").currency.gp).toBe(6);
  expect(stored("shared-inventory").currency.gp).toBe(4);
  await click("Inventario comune");
  await settle();
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".inventory-body button")].find((button) => button.textContent === "Sposta")!.click());
  expect([...host.querySelectorAll('select[aria-label="Destinazione"] option')].map((option) => option.textContent)).toEqual(["Ada"]);
  await submitDialog();
  await settle();
  expect(stored("ada").inventory.at(-1)).toMatchObject({ name: "Torcia", count: 2 });
  expect(stored("shared-inventory").inventory).toMatchObject([{ name: "Frecce" }]);
});

it("se lo spostamento non si salva l'oggetto torna al suo posto, c'è un avviso e niente messaggio", async () => {
  await putPc("Ada", [], { inventory: [{ id: "i", name: "Corda", count: 1, equipped: false }] });
  let down = false;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => down && init?.method === "PUT" ? Promise.reject(new TypeError("Failed to fetch")) : apiFetch(input, init));
  await act(async () => root.render(<App/>));
  await settle();
  await click("Zaino");
  down = true;
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".inventory-body button")].find((button) => button.textContent === "Sposta")!.click());
  await submitDialog();
  await settle();
  expect(host.querySelector(".inventory-name strong")?.textContent).toBe("Corda");
  expect(notify).toHaveBeenCalledWith("Modifica non salvata: server non raggiungibile", "ERROR");
  expect(lastMessage()).toBeUndefined();
});

it("inventario comune in sola lettura: il giocatore può solo mandare in chat", async () => {
  viewer.name = "Marco"; viewer.role = "PLAYER";
  legacyInventory.items = [{ id: "old", name: "Torcia", quantity: 2, description: "", updatedAt: 1 }];
  await putPc("Ada", ["Marco"], { inventory: [{ id: "i", name: "Corda", count: 1, equipped: false }] });
  await act(async () => root.render(<App/>));
  await settle();
  await act(async () => permissions.receive({ playersEditInventory: false, playersImportContent: false, playersManageTurns: false }));
  await click("Inventario comune");
  expect(host.textContent).toContain("sola lettura");
  expect([...host.querySelectorAll("main .inventory-item button")].map((button) => button.getAttribute("aria-label"))).toEqual(["Mostra in chat Torcia"]);
  await click("Scheda");
  await click("Zaino");
  expect([...host.querySelectorAll("button")].some((button) => button.textContent?.startsWith("Sposta"))).toBe(false);
});
