import OBR, { buildPath, buildShape, buildText, Command, type BoundingBox, type Item } from "@owlbear-rodeo/sdk";
import { STORAGE_CLOUD_CACHE, TOKEN_AURA_META_KEY, TOKEN_BLOOD_META_KEY, TOKEN_STATS_META_KEY, TOKEN_STATUS_META_KEY } from "./constants";
import { effectEmoji, exhaustionLevel } from "./conditions";
import { armorClass, effectiveSheet, effectsTotal, isEffectOn } from "./effects";
import { canViewCloudSheet } from "./cloudSheets";
import { getTurnState, onSheetsChanged, setTurnState } from "./obr";
import { storage } from "./storage";
import { linkedCharacterId } from "./tokenTurns";
import { fillTurnStats } from "./turnStats";
import type { CharacterEffect, CharacterSheet, CloudSheet, MonsterSheet, TokenAura, TurnEntry, TurnState } from "./types";

// Icone degli effetti attivi in alto a sinistra del token: della scheda per i PG (anche fuori dai turni), del token per gli altri.
// Le condizioni hanno un'emoji, gli altri effetti le prime due lettere; oltre MAX_ICONS l'ultima icona è "+N".
// rounds: i turni rimasti, mostrati in un badge sull'icona.
const MAX_ICONS = 4;
const effectIcon = (name: string) => effectEmoji(name) ?? name.trim().slice(0, 2);
// successes/failures: tiri contro la morte di un PG a 0 PF, in due badge (verde e rosso).
export interface ConditionIcon { icon: string; rounds?: number; successes?: number; failures?: number; level?: number }
// seesTurnEffects: effetti del token (mostri e NPC), per il GM e per chi può vedere o modificare il mostro.
export function tokenConditionIcons(turn: TurnEntry | undefined, role: "GM" | "PLAYER", sheetEffects?: CharacterEffect[], deathSaves?: { successes: number; failures: number }, seesTurnEffects = role === "GM"): ConditionIcon[] {
  if (role !== "GM" && turn?.hidden) return [];
  const icons = [
    // Per primo, accanto al token: non finisce mai nel "+N".
    ...deathSaves ? [{ icon: "💀", successes: deathSaves.successes, failures: deathSaves.failures }] : [],
    ...(sheetEffects ?? (seesTurnEffects ? turn?.conditions : undefined) ?? []).filter(isEffectOn)
      .map((effect): ConditionIcon => ({ icon: effectIcon(effect.name), ...effect.remainingRounds ? { rounds: effect.remainingRounds } : {}, ...exhaustionLevel(effect.name) ? { level: exhaustionLevel(effect.name) } : {} })),
  ];
  return icons.length > MAX_ICONS ? [...icons.slice(0, MAX_ICONS - 1), { icon: `+${icons.length - MAX_ICONS + 1}` }] : icons;
}

// Barra della vita e CA sotto il token, disegnate in locale da ognuno: i PG a tutti, NPC e mostri solo al GM
// (il bestiario è solo nel browser del GM).
export interface TokenStats { hp?: { current: number; max: number; temp: number }; ac: number }
// NPC e mostri: PF e CA dalla loro voce del turn order, se il token ci è.
export function tokenStats(entry: CloudSheet | undefined, monster: MonsterSheet | undefined, turn?: TurnEntry): TokenStats | null {
  if (entry?.kind === "pc") {
    const view = effectiveSheet(entry.sheet);
    return { hp: view.combat.hp, ac: armorClass(entry.sheet, view.abilities.dexterity?.mod ?? 0).total };
  }
  const statblock = entry?.kind === "npc" ? entry.sheet : monster;
  if (!statblock) return null;
  return { ...turn?.hp ? { hp: { ...turn.hp, temp: 0 } } : {}, ac: (turn?.ac ?? statblock.ac) + effectsTotal(turn?.conditions, "ac") };
}

// Colori chiari come le barre di Roll20; il testo è bianco con il bordo scuro, leggibile su ogni colore.
const hpColor = (ratio: number) => ratio > 0.5 ? "#7bd88f" : ratio > 0.25 ? "#f6c560" : "#f08080";

// Barra in stile Roll20: larga quanto il token, poco sopra il suo bordo basso, con "PF/massimi" dentro.
// Tocca appena il nome che Owlbear disegna sotto il token. La CA è uno scudo in alto a destra.
// La barra è larga quanto il token; altezza, scritte e scudo hanno misure fisse in caselle della griglia
// (cell = DPI della scena), così un token grande non li ingrandisce.
// sig: cosa è disegnato; se cambia (PF, CA, dimensione del token o della griglia) gli elementi si ricreano.
function statsItems(tokenId: string, bounds: BoundingBox, stats: TokenStats, sig: string, cell: number): Item[] {
  const width = bounds.width * 0.9;
  const height = cell * 0.16;
  const x = bounds.center.x - width / 2;
  const y = bounds.max.y - height - cell * 0.07;
  const metadata = { [TOKEN_STATS_META_KEY]: { tokenId, sig } };
  // zIndex esplicito: creati insieme, sfondo, riempimento e testo non hanno un ordine garantito.
  const z = Date.now();
  const bar = (offset: number, size: number, color: string, level: number, opacity = 1) => buildShape().shapeType("RECTANGLE").width(size).height(height)
    .position({ x: x + offset, y }).fillColor(color).fillOpacity(opacity).strokeWidth(0).strokeOpacity(0).zIndex(z + level)
    .attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build();
  const items: Item[] = [];
  if (stats.hp && stats.hp.max > 0) {
    const { current, max, temp } = stats.hp;
    const ratio = Math.min(1, Math.max(0, current / max));
    const extra = Math.min(1 - ratio, temp / max);
    items.push(bar(0, width, "#1f2937", 0, 0.75));
    if (ratio > 0) items.push(bar(0, width * ratio, hpColor(ratio), 1, 0.95));
    if (extra > 0) items.push(bar(width * ratio, width * extra, "#7dd3fc", 1, 0.95));
    items.push(buildText().textType("PLAIN").plainText(`${current}/${max}${temp > 0 ? ` +${temp}` : ""}`).width(width).height(height)
      .position({ x, y }).textAlign("CENTER").textAlignVertical("MIDDLE").padding(0).fontSize(height * 0.75).fontWeight(700).fillColor("#ffffff").strokeColor("#111827").strokeWidth(Math.max(1, height * 0.08))
      .zIndex(z + 2).attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build());
  }
  // Scudo: lati dritti in alto, punta in basso; i comandi sono relativi alla posizione dello scudo.
  const size = cell * 0.32;
  // Centrato sul bordo del token in alto a destra (45°): resta attaccato anche ai token grandi e rotondi.
  const edge = (bounds.width / 2) * Math.SQRT1_2;
  const shield = { x: bounds.center.x + edge - size / 2, y: bounds.center.y - edge - size / 2 };
  items.push(buildPath().commands([
    [Command.MOVE, 0, size * 0.12], [Command.LINE, size * 0.5, 0], [Command.LINE, size, size * 0.12], [Command.LINE, size, size * 0.5],
    [Command.QUAD, size, size * 0.85, size * 0.5, size * 1.1], [Command.QUAD, 0, size * 0.85, 0, size * 0.5], [Command.CLOSE],
  ]).position(shield).fillColor("#334155").fillOpacity(0.95).strokeColor("#0f172a").strokeWidth(Math.max(1, size * 0.06)).zIndex(z + 3)
    .attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build());
  items.push(buildText().textType("PLAIN").plainText(String(stats.ac)).width(size).height(size).position(shield)
    .textAlign("CENTER").textAlignVertical("MIDDLE").padding(0).fontSize(size * 0.5).fontWeight(700).fillColor("#ffffff")
    .zIndex(z + 4).attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build());
  return items;
}

// Icone delle condizioni: grandi come lo scudo della CA (misura fissa in caselle), la prima nel punto in alto a sinistra
// speculare allo scudo, le altre in fila verso sinistra con uno spazio tra l'una e l'altra.
// I turni rimasti sono un badge tondo in basso a destra dell'icona, che non arriva all'icona accanto.
function conditionItems(tokenId: string, bounds: BoundingBox, icons: ConditionIcon[], sig: string, cell: number): Item[] {
  const size = cell * 0.32;
  const gap = cell * 0.04;
  const edge = (bounds.width / 2) * Math.SQRT1_2;
  const metadata = { [TOKEN_STATUS_META_KEY]: { tokenId, sig } };
  const z = Date.now();
  const badge = size * 0.5;
  return icons.flatMap(({ icon, rounds, successes, failures, level }, index) => {
    const center = { x: bounds.center.x - edge - index * (size + gap), y: bounds.center.y - edge };
    // Badge tondo sul bordo destro dell'icona: dy +1 in basso, -1 in alto.
    const badgeItems = (value: number, color: string, dy: 1 | -1) => [
      buildShape().shapeType("CIRCLE").width(badge).height(badge).position({ x: center.x + size * 0.35, y: center.y + dy * size * 0.35 })
        .fillColor(color).fillOpacity(1).strokeColor("#0f172a").strokeWidth(Math.max(1, badge * 0.08)).zIndex(z + 2)
        .attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build(),
      buildText().textType("PLAIN").plainText(String(value)).width(badge).height(badge)
        .position({ x: center.x + size * 0.35 - badge / 2, y: center.y + dy * size * 0.35 - badge / 2 })
        .textAlign("CENTER").textAlignVertical("MIDDLE").padding(0).fontSize(badge * 0.65).fontWeight(700).fillColor("#0f172a")
        .zIndex(z + 3).attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build(),
    ];
    return [
      buildShape().shapeType("CIRCLE").width(size).height(size).position(center).fillColor("#334155").fillOpacity(0.95)
        .strokeColor("#0f172a").strokeWidth(Math.max(1, size * 0.06)).zIndex(z)
        .attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build(),
      buildText().textType("PLAIN").plainText(icon).width(size).height(size).position({ x: center.x - size / 2, y: center.y - size / 2 })
        .textAlign("CENTER").textAlignVertical("MIDDLE").padding(0).fontSize(size * 0.5).fontWeight(700).fillColor("#ffffff")
        .zIndex(z + 1).attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build(),
      ...rounds ? badgeItems(rounds, "#f59e0b", 1) : [],
      ...successes !== undefined ? badgeItems(successes, "#22c55e", 1) : [],
      ...failures !== undefined ? badgeItems(failures, "#ef4444", -1) : [],
      ...level ? badgeItems(level, "#ef4444", -1) : [],
    ];
  });
}

// Sangue sul token di mostri, NPC e PG: lo vedono tutti, anche chi non vede i PF.
// 0 illeso o sopra metà, 1 sotto metà (sanguinante), 2 sotto un quarto, 3 a terra.
export function bloodStage(hp: { current: number; max: number } | undefined): 0 | 1 | 2 | 3 {
  if (!hp || hp.max <= 0) return 0;
  if (hp.current <= 0) return 3;
  const ratio = hp.current / hp.max;
  return ratio <= 0.25 ? 2 : ratio <= 0.5 ? 1 : 0;
}

// Schizzi fissi (posizione e raggio in frazioni del token), così il disegno non cambia a ogni aggiornamento.
const SPLATS: [number, number, number][] = [[-0.18, -0.12, 0.16], [0.22, 0.18, 0.11], [0.05, 0.3, 0.07], [-0.28, 0.24, 0.06],
  [0.26, -0.25, 0.13], [-0.05, 0.05, 0.2], [-0.3, -0.32, 0.08], [0.32, 0.02, 0.07]];
const SPIKES = [1, 0.7, 1.45, 0.65, 0.95, 0.75, 1.3, 0.6, 1, 0.8, 1.6, 0.62, 0.9, 0.72, 1.2, 0.66];
function bloodItems(tokenId: string, bounds: BoundingBox, stage: 1 | 2 | 3, sig: string): Item[] {
  const metadata = { [TOKEN_BLOOD_META_KEY]: { tokenId, sig } };
  const size = Math.min(bounds.width, bounds.height);
  // zIndex 0: sotto barra, scudo e icone, che stanno sullo stesso livello.
  const item = (path: ReturnType<typeof buildPath>) => path.zIndex(0).attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build();
  // Ogni schizzo è ruotato in modo diverso e ha due gocce intorno.
  const splat = ([dx, dy, r]: [number, number, number], index: number) => {
    const radius = r * size;
    const rotation = index * 1.7;
    const center = { x: bounds.center.x + dx * size, y: bounds.center.y + dy * size };
    const points = SPIKES.map((k, i) => {
      const angle = (i / SPIKES.length) * Math.PI * 2 + rotation;
      return [Math.cos(angle) * radius * k, Math.sin(angle) * radius * k];
    });
    const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const start = mid(points[points.length - 1], points[0]);
    const drops = [rotation + 0.5, rotation + 2.6].map((angle) => buildShape().shapeType("CIRCLE").width(radius * 0.36).height(radius * 0.36)
      .position({ x: center.x + Math.cos(angle) * radius * 1.9, y: center.y + Math.sin(angle) * radius * 1.9 })
      .fillColor("#8b0000").fillOpacity(0.75).strokeWidth(0).strokeOpacity(0).zIndex(0)
      .attachedTo(tokenId).layer("ATTACHMENT").locked(true).disableHit(true).metadata(metadata).build());
    return [item(buildPath().commands([[Command.MOVE, start[0], start[1]],
      ...points.map((point, i) => { const end = mid(point, points[(i + 1) % points.length]); return [Command.QUAD, point[0], point[1], end[0], end[1]] as [Command.QUAD, number, number, number, number]; }),
      [Command.CLOSE]]).position(center).fillColor("#8b0000").fillOpacity(0.75).strokeWidth(0).strokeOpacity(0)), ...drops];
  };
  const items = SPLATS.slice(0, stage === 1 ? 3 : SPLATS.length).flatMap(splat);
  if (stage === 3) {
    // A terra: una X rossa sopra il sangue.
    const arm = size * 0.32;
    items.push(item(buildPath().commands([[Command.MOVE, -arm, -arm], [Command.LINE, arm, arm], [Command.MOVE, arm, -arm], [Command.LINE, -arm, arm]])
      .position(bounds.center).fillOpacity(0).strokeColor("#b91c1c").strokeOpacity(0.9).strokeWidth(size * 0.08)));
  }
  return items;
}

// Cerchi sotto i token (strato DRAWING), così non ne cambiano il colore. foot: pixel della scena per un piede.
function auraItems(tokenId: string, bounds: BoundingBox, auras: TokenAura[], sig: string, foot: number): Item[] {
  return auras.map((aura) => {
    const size = Math.max(bounds.width, bounds.height) + aura.radius * foot * 2;
    return buildShape().shapeType("CIRCLE").width(size).height(size).position(bounds.center)
      .fillColor(aura.color).fillOpacity(0.15).strokeColor(aura.color).strokeOpacity(0.8).strokeWidth(foot * 0.2)
      .attachedTo(tokenId).layer("DRAWING").locked(true).disableHit(true).metadata({ [TOKEN_AURA_META_KEY]: { tokenId, sig } }).build();
  });
}

// Elementi locali attaccati ai token, marcati con key → { tokenId, sig }: un token resta com'è solo se tutti i suoi
// elementi hanno la firma voluta, altrimenti si ricrea.
async function syncAttached(key: string, desired: Map<string, { sig: string; build: () => Item[] }>): Promise<void> {
  const drawn = new Map<string, Item[]>();
  for (const item of await OBR.scene.local.getItems((entry) => !!entry.metadata[key])) {
    const { tokenId } = item.metadata[key] as { tokenId: string };
    drawn.set(tokenId, [...drawn.get(tokenId) ?? [], item]);
  }
  const kept = new Set<string>();
  const remove: string[] = [];
  for (const [tokenId, items] of drawn) {
    if (items.every((item) => (item.metadata[key] as { sig: string }).sig === desired.get(tokenId)?.sig)) kept.add(tokenId);
    else remove.push(...items.map((item) => item.id));
  }
  if (remove.length) await OBR.scene.local.deleteItems(remove);
  const additions = [...desired].filter(([tokenId]) => !kept.has(tokenId)).flatMap(([, target]) => target.build());
  if (additions.length) await OBR.scene.local.addItems(additions);
}

// Tutte le schede della stanza, lette dal server: la cache del giocatore ha solo quelle che può vedere.
let roomSheets: CloudSheet[] = [];
async function loadRoomSheets(): Promise<void> {
  const response = await fetch(`/api/sheets?room=${encodeURIComponent(OBR.room.id)}`);
  if (!response.ok) return;
  const { sheets } = await response.json() as { sheets: CloudSheet[] };
  // A parità di rev resta la copia che c'è: può avere una modifica di questo browser non ancora salvata.
  const known = new Map(roomSheets.map((entry) => [entry.sheet.id, entry]));
  roomSheets = sheets.filter((entry) => !entry.deletedAt).map((entry) => { const current = known.get(entry.sheet.id); return current && current.rev >= entry.rev ? current : entry; });
}

// L'app scrive subito in cache le schede modificate, prima di salvarle: i token di questo browser non aspettano il server.
function mergeCachedSheets(): void {
  const cached = new Map(storage.cloudCache.get(OBR.room.id).map((entry) => [entry.sheet.id, entry]));
  roomSheets = roomSheets.map((entry) => { const local = cached.get(entry.sheet.id); return local && (local.rev > entry.rev || (local.pending && local.rev === entry.rev)) ? local : entry; });
}

type BoundsOf = (tokenId: string) => ReturnType<typeof OBR.scene.items.getItemBounds>;
// getItemBounds su più token dà un solo rettangolo, quindi serve una lettura per token: almeno una sola per giro, per CA/PF e icone.
function cachedBounds(): BoundsOf {
  const cache = new Map<string, ReturnType<BoundsOf>>();
  return (tokenId) => {
    const known = cache.get(tokenId) ?? OBR.scene.items.getItemBounds([tokenId]);
    cache.set(tokenId, known);
    return known;
  };
}

// NPC e mostri condivisi: PF e CA anche ai giocatori che possono vederli o modificarli.
async function syncTokenStats(tokens: Item[], role: "GM" | "PLAYER", name: string, turns: TurnState, boundsOf: BoundsOf, cell: number): Promise<void> {
  const entries = new Map(roomSheets.filter((entry) => entry.kind === "pc" || canViewCloudSheet(entry, { name, role })).map((entry) => [entry.sheet.id, entry]));
  const monsters = role === "GM" ? new Map(storage.monsters.get().map((monster) => [monster.id, monster])) : new Map<string, MonsterSheet>();
  // Il GM carica nel turn order PF e CA dei token collegati a mostri e NPC; la scrittura riavvia la sincronizzazione.
  if (role === "GM") {
    const statblocks = new Map<string, MonsterSheet>([...monsters, ...roomSheets.flatMap((entry) => entry.kind === "npc" ? [[entry.sheet.id, entry.sheet] as const] : [])]);
    const filled = fillTurnStats(turns, tokens, statblocks);
    if (filled) { await setTurnState(filled); return; }
  }
  const turnsByToken = new Map(turns.entries.filter((entry) => entry.tokenId).map((entry) => [entry.tokenId, entry]));
  const wanted = turns.hideTokenStats ? [] : tokens.flatMap((token) => {
    const characterId = linkedCharacterId(token);
    const stats = characterId ? tokenStats(entries.get(characterId), monsters.get(characterId), turnsByToken.get(token.id)) : null;
    return stats && (role === "GM" || token.visible) ? [{ token, stats }] : [];
  });
  const desired = new Map(await Promise.all(wanted.map(async ({ token, stats }) => {
    const bounds = await boundsOf(token.id);
    const sig = JSON.stringify([stats, Math.round(bounds.width), Math.round(bounds.height), cell]);
    return [token.id, { sig, build: () => statsItems(token.id, bounds, stats, sig, cell) }] as const;
  })));
  await syncAttached(TOKEN_STATS_META_KEY, desired);
}

async function syncTokenStatus(): Promise<void> {
  if (!(await OBR.scene.isReady())) return;
  const [tokens, turns, role, name] = await Promise.all([
    OBR.scene.items.getItems((item) => item.layer === "CHARACTER"),
    getTurnState(), OBR.player.getRole(), OBR.player.getName(),
  ]);
  const boundsOf = cachedBounds();
  const cell = await OBR.scene.grid.getDpi();
  await syncTokenStats(tokens, role, name, turns, boundsOf, cell);
  const turnsByToken = new Map(turns.entries.filter((entry) => entry.tokenId).map((entry) => [entry.tokenId, entry]));
  const wanted = tokens.flatMap((token) => {
    if (role !== "GM" && !token.visible) return [];
    const sheet = roomSheets.find((entry) => entry.kind === "pc" && entry.sheet.id === linkedCharacterId(token))?.sheet as CharacterSheet | undefined;
    const npc = roomSheets.find((entry) => entry.kind === "npc" && entry.sheet.id === linkedCharacterId(token));
    const icons = tokenConditionIcons(turnsByToken.get(token.id), role, sheet?.effects, sheet?.combat.hp.current === 0 ? sheet.combat.deathSaves : undefined, role === "GM" || (!!npc && canViewCloudSheet(npc, { name, role })));
    return icons.length ? [{ token, icons }] : [];
  });
  const desired = new Map(await Promise.all(wanted.map(async ({ token, icons }) => {
    const bounds = await boundsOf(token.id);
    const sig = JSON.stringify([icons, Math.round(bounds.width), Math.round(bounds.height), cell]);
    return [token.id, { sig, build: () => conditionItems(token.id, bounds, icons, sig, cell) }] as const;
  })));
  await syncAttached(TOKEN_STATUS_META_KEY, desired);
  const bleeding = turns.hideTokenStats ? [] : tokens.flatMap((token) => {
    const turn = turnsByToken.get(token.id);
    // PG: i PF della scheda, come la barra (le voci del turn order dei PG non hanno PF).
    const pc = roomSheets.find((entry) => entry.kind === "pc" && entry.sheet.id === linkedCharacterId(token))?.sheet as CharacterSheet | undefined;
    const hpStage = bloodStage(turn?.hp ?? (pc && effectiveSheet(pc).combat.hp));
    // A 0 PF un PG non è ancora morto: la X arriva solo col terzo fallimento nei TS contro la morte.
    const stage = pc && hpStage === 3 && pc.combat.deathSaves.failures < 3 ? 2 : hpStage;
    return stage && (role === "GM" || (token.visible && !turn?.hidden)) ? [{ token, stage }] : [];
  });
  await syncAttached(TOKEN_BLOOD_META_KEY, new Map(await Promise.all(bleeding.map(async ({ token, stage }) => {
    const bounds = await boundsOf(token.id);
    const sig = JSON.stringify([stage, Math.round(bounds.width), Math.round(bounds.height)]);
    return [token.id, { sig, build: () => bloodItems(token.id, bounds, stage, sig) }] as const;
  }))));
  const { multiplier, unit } = (await OBR.scene.grid.getScale()).parsed;
  // Una casella vale 5 ft, salvo una scala in piedi diversa impostata nella scena.
  const foot = cell / (/^f/i.test(unit) && multiplier > 0 ? multiplier : 5);
  const surrounded = tokens.flatMap((token) => {
    const turn = turnsByToken.get(token.id);
    const auras = (turn?.auras ?? []).filter((aura) => aura.active !== false);
    return auras.length && (role === "GM" || (token.visible && !turn?.hidden)) ? [{ token, auras }] : [];
  });
  await syncAttached(TOKEN_AURA_META_KEY, new Map(await Promise.all(surrounded.map(async ({ token, auras }) => {
    const bounds = await boundsOf(token.id);
    const sig = JSON.stringify([auras.map(({ radius, color }) => [radius, color]), Math.round(bounds.width), Math.round(bounds.height), foot]);
    return [token.id, { sig, build: () => auraItems(token.id, bounds, auras, sig, foot) }] as const;
  }))));
}

export function setupTokenStatus(): void {
  let running = false;
  let pending = false;
  const schedule = () => {
    pending = true;
    if (running) return;
    running = true;
    void (async () => {
      while (pending) {
        pending = false;
        try { await syncTokenStatus(); } catch { /* La scena può chiudersi durante un aggiornamento. */ }
      }
      running = false;
    })();
  };
  OBR.room.onMetadataChange(schedule);
  // L'app aggiorna la cache delle schede e il bestiario: ogni aggiornamento è un evento storage.
  window.addEventListener("storage", (event) => { if (event.key?.startsWith(STORAGE_CLOUD_CACHE)) mergeCachedSheets(); schedule(); });
  OBR.scene.items.onChange(schedule);
  OBR.scene.onReadyChange(schedule);
  // Ogni salvataggio di una scheda avvisa tutti: si rileggono PF e CA.
  const reload = () => { void loadRoomSheets().then(schedule, () => undefined); };
  onSheetsChanged(reload);
  reload();
  schedule();
}
