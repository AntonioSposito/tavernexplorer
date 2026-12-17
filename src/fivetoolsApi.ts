import { import5eToolsItems, import5eToolsMonsters, type FiveToolsItem } from "./import5etools";
import { parseBackgrounds, parseClass, parseFeats, parseOriginFeats, parseProgression, parseSpecies, parseSpellCatalog, parseSpells, type CharacterOptions, type ClassProgression, type FeatOption, type SpellOption } from "./fivetoolsCharacter";
import { resolveCopies, type FindMonster } from "./fivetoolsCopy";
import { SOURCE_NAMES } from "./fivetoolsSources";
import type { MonsterSheet } from "./types";

// Il sito applica una challenge Cloudflare; il mirror del progetto espone gli
// stessi file generati con CORS pubblico, adatto all'iframe di Owlbear Rodeo.
const DEFAULT_BASE = "https://raw.githubusercontent.com/5etools-mirror-3/5etools-src/main/data";

export interface FiveToolsSource { id: string; file: string; label: string }

// I file restano nel browser per una settimana. Cache API assente, bloccata o piena: si scarica come senza cache.
const CACHE_NAME = "te-5etools";
const CACHE_MS = 7 * 24 * 60 * 60 * 1000;
const SAVED_AT = "x-saved-at";

async function readCache(url: string): Promise<Record<string, unknown> | undefined> {
  try {
    const saved = await (await caches.open(CACHE_NAME)).match(url);
    if (!saved || !(Date.now() - Number(saved.headers.get(SAVED_AT)) < CACHE_MS)) return undefined;
    return await saved.json();
  } catch { return undefined; }
}

async function writeCache(url: string, data: unknown): Promise<void> {
  try {
    await (await caches.open(CACHE_NAME)).put(url, new Response(JSON.stringify(data), { headers: { [SAVED_AT]: String(Date.now()) } }));
  } catch { /* Senza cache si riscarica alla prossima apertura. */ }
}

async function request(path: string, base = DEFAULT_BASE): Promise<Record<string, unknown>> {
  const url = `${base.replace(/\/$/, "")}/${path}`;
  const cached = await readCache(url);
  if (cached) return cached;
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`5e.tools ha risposto ${response.status}`);
  const data = await response.json() as Record<string, unknown>;
  void writeCache(url, data);
  return data;
}

export async function listBestiarySources(): Promise<FiveToolsSource[]> {
  const index = await request("bestiary/index.json");
  return Object.entries(index).map(([id, file]) => ({ id, file: String(file), label: SOURCE_NAMES[id] ?? id })).sort((a, b) => a.id.localeCompare(b.id));
}

export async function loadBestiarySource(source: FiveToolsSource): Promise<MonsterSheet[]> {
  if (!/^[a-z0-9_.-]+$/i.test(source.file)) throw new Error("Nome sorgente 5e.tools non valido");
  return importMonsters(await request(`bestiary/${source.file}`));
}

// Anche per i file caricati a mano: i mostri "_copy" prendono i dati dell'originale dal suo manuale.
export async function importMonsters(data: Record<string, unknown>): Promise<MonsterSheet[]> {
  const monsters = import5eToolsMonsters({ ...data, monster: await resolveCopies(Array.isArray(data.monster) ? data.monster : [], findMonster) });
  if (!monsters.some((monster) => monster.spells?.length)) return monsters;
  // Incantesimi dei mostri con i dati del catalogo 2024 (gittata, danni, descrizione); quelli non trovati restano col solo nome.
  const catalog = await loadSpells().catch(() => []);
  return monsters.map((monster) => {
    if (!monster.spells?.length) return monster;
    const missing: string[] = [];
    const spells = monster.spells.map((spell) => {
      const found = catalog.find((option) => option.name.toLowerCase() === spell.name.toLowerCase());
      if (!found) { missing.push(spell.name); return spell; }
      return { ...found.spell, id: spell.id, prepared: true, innate: spell.innate, ritual: found.spell.ritual || spell.ritual };
    });
    return { ...monster, spells, importWarnings: missing.length ? [...monster.importWarnings, `Incantesimi non trovati nel catalogo 5e.tools 2024, solo nome e livello: ${missing.join(", ")}`] : monster.importWarnings };
  });
}

let bestiaryIndex: Promise<Record<string, unknown>> | null = null;
const bestiaryFiles = new Map<string, Promise<Array<Record<string, unknown>>>>();
// Un manuale si legge una volta per sessione; se fallisce si riprova alla prossima importazione.
const findMonster: FindMonster = async (name, source) => {
  const index = await (bestiaryIndex ??= request("bestiary/index.json").catch((error) => { bestiaryIndex = null; throw error; }));
  const file = Object.entries(index).find(([id]) => id.toLowerCase() === source.toLowerCase())?.[1];
  if (typeof file !== "string" || !/^[a-z0-9_.-]+$/i.test(file)) return undefined;
  if (!bestiaryFiles.has(file)) bestiaryFiles.set(file, request(`bestiary/${file}`).then((data) => Array.isArray(data.monster) ? data.monster : []).catch((error) => { bestiaryFiles.delete(file); throw error; }));
  const lower = name.toLowerCase();
  return (await bestiaryFiles.get(file)!).find((monster) => String(monster.name).toLowerCase() === lower && String(monster.source).toLowerCase() === source.toLowerCase());
};

const CLASS_FILES = ["barbarian", "bard", "cleric", "druid", "fighter", "monk", "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"];
let optionsCache: Promise<CharacterOptions> | null = null;
// ~4 MB: classi, specie, background, talenti e incantesimi del PHB 2024 per la creazione guidata, scaricati una volta.
export function loadCharacterOptions(): Promise<CharacterOptions> {
  optionsCache ??= Promise.all([
    Promise.all(CLASS_FILES.map((name) => request(`class/class-${name}.json`))),
    request("races.json"), request("backgrounds.json"), request("feats.json"), request("spells/spells-xphb.json"), request("generated/gendata-spell-source-lookup.json"),
  ]).then(([classes, races, backgrounds, feats, spells, lookup]) => ({
    classes: classes.flatMap((file) => parseClass(file) ?? []),
    backgrounds: parseBackgrounds(backgrounds), species: parseSpecies(races), feats: parseOriginFeats(feats), spells: parseSpells(spells, lookup),
  }));
  optionsCache.catch(() => { optionsCache = null; });
  return optionsCache;
}

const progressions = new Map<string, Promise<ClassProgression | undefined>>();
// Privilegi e tabelle di una classe per il level up; undefined se non è del PHB 2024. Un errore permette di riprovare.
export function loadProgression(className: string): Promise<ClassProgression | undefined> {
  const file = className.toLowerCase();
  if (!CLASS_FILES.includes(file)) return Promise.resolve(undefined);
  if (!progressions.has(file)) progressions.set(file, request(`class/class-${file}.json`).then(parseProgression).catch((error) => { progressions.delete(file); throw error; }));
  return progressions.get(file)!;
}

let featsCache: Promise<FeatOption[]> | null = null;
// Talenti del PHB 2024 per il level up; un errore permette di riprovare.
export function loadFeats(): Promise<FeatOption[]> {
  featsCache ??= request("feats.json").then(parseFeats);
  featsCache.catch(() => { featsCache = null; });
  return featsCache;
}

let spellsCache: Promise<SpellOption[]> | null = null;
// Tutti i livelli, per l'import nella scheda: PHB 2024 più i supplementi (~1 MB); un errore permette di riprovare.
// Il PHB 2014 resta fuori: il 2024 lo ristampa (Branding Smite e Feeblemind hanno solo cambiato nome).
export function loadSpells(): Promise<SpellOption[]> {
  spellsCache ??= Promise.all([request("spells/index.json"), request("generated/gendata-spell-source-lookup.json")]).then(async ([index, lookup]) => {
    const others = Object.entries(index).filter(([id, file]) => id !== "PHB" && id !== "XPHB" && /^[a-z0-9_.-]+$/i.test(String(file))).map(([, file]) => `spells/${String(file)}`);
    return parseSpellCatalog(await Promise.all(["spells/spells-xphb.json", ...others].map((path) => request(path))), lookup);
  });
  spellsCache.catch(() => { spellsCache = null; });
  return spellsCache;
}

let itemsCache: Promise<FiveToolsItem[]> | null = null;
// ~3 MB: scaricati alla prima ricerca e tenuti finché la pagina è aperta; un errore permette di riprovare.
export function loadItems(): Promise<FiveToolsItem[]> {
  itemsCache ??= Promise.all([request("items-base.json"), request("items.json"), request("magicvariants.json")]).then(([base, items, variants]) => import5eToolsItems(base, items, variants));
  itemsCache.catch(() => { itemsCache = null; });
  return itemsCache;
}
