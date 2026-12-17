import { CONDITIONS, exhaustionLevel, isEffectOn } from "./conditions";
import { ABILITY_LABELS, SKILL_LABELS } from "./constants";
import { itemModifierList } from "./itemModifiers";
import { getRuleset } from "./rulesets";
import type { CharacterEffect, CharacterSheet, ModifierCondition, StatModifier, TurnCondition } from "./types";
import { metersText, speedMeters, SQUARE_METERS } from "./speed";

const ABILITY_KEYS = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const SKILL_KEYS = ["acrobatics", "animal_handling", "arcana", "athletics", "deception", "history", "insight", "intimidation", "investigation", "medicine", "nature", "perception", "performance", "persuasion", "religion", "sleight_of_hand", "stealth", "survival"];

type Target = [value: string, label: string];
// Voci del menu dei modificatori per gruppo: il popup le mostra divise, le etichette usano la lista piatta.
export const MODIFIER_GROUPS: Array<[label: string, targets: Target[]]> = [
  ["Difesa e movimento", [
    ["ac", "Classe armatura"],
    // CA base dell'armatura indossata: la usa solo il calcolo automatico della CA.
    ["armor:light", "Armatura leggera (CA base)"], ["armor:medium", "Armatura media (CA base)"], ["armor:heavy", "Armatura pesante (CA base)"],
    ["hpMax", "PF massimi"], ["speed", "Velocità (m)"], ["initiative", "Iniziativa"],
    // Non cambia un valore della scheda: lo applica il turn order quando inizia il turno della creatura.
    ["regeneration", "PF a inizio turno"],
  ]],
  ["Attacchi e magia", [["attack", "Tiri per colpire"], ["damage", "Danni"], ["spellAttack", "Attacco incantesimi"], ["spellSaveDc", "CD incantesimi"]]],
  ["Caratteristiche", ABILITY_KEYS.map((ability) => [`ability:${ability}`, ABILITY_LABELS[ability]])],
  ["Tiri salvezza", ABILITY_KEYS.map((ability) => [`save:${ability}`, `TS ${ABILITY_LABELS[ability]}`])],
  ["Abilità", [["passivePerception", "Percezione passiva"], ...SKILL_KEYS.map((skill): Target => [`skill:${skill}`, SKILL_LABELS[skill]])]],
];
export const MODIFIER_TARGETS = MODIFIER_GROUPS.flatMap(([, targets]) => targets);

// Vantaggio/svantaggio degli effetti: "adv:" o "dis:" + i tiri d20 su cui vale. Li applica conditionRoll, l'ammontare non conta.
const ROLL_SUBJECTS: Array<[label: string, targets: Target[]]> = [
  ["generale", [["attack", "tiri per colpire"], ["initiative", "iniziativa"], ["check", "tutte le prove"], ["save", "tutti i TS"]]],
  ["prove", ABILITY_KEYS.map((ability) => [`check:${ability}`, `prove di ${ABILITY_LABELS[ability]}`])],
  ["tiri salvezza", [...ABILITY_KEYS.map((ability): Target => [`save:${ability}`, `TS ${ABILITY_LABELS[ability]}`]), ["save:death", "TS contro la morte"], ["save:concentration", "TS di concentrazione"]]],
  // Solo un promemoria nel titolo dei TS: il tiro non sa contro quale condizione è.
  ["TS contro una condizione", CONDITIONS.filter((condition) => condition.en !== "Exhaustion").map((condition): Target => [`against:${condition.en.toLowerCase()}`, `TS contro ${condition.name}`])],
  ["abilità", SKILL_KEYS.map((skill) => [`skill:${skill}`, SKILL_LABELS[skill]])],
];
export const ROLL_MODE_GROUPS = [["adv", "Vantaggio"], ["dis", "Svantaggio"]].flatMap(([prefix, mode]) => ROLL_SUBJECTS.map(([group, targets]): [string, Target[]] =>
  [`${mode} · ${group}`, targets.map(([target, subject]) => [`${prefix}:${target}`, `${mode}: ${subject}`])]));
export const ROLL_MODE_TARGETS = ROLL_MODE_GROUPS.flatMap(([, targets]) => targets);
export const isRollModeTarget = (target: string) => target.startsWith("adv:") || target.startsWith("dis:");

export const proficiencyByLevel = (level: number) => 2 + Math.floor((Math.max(1, level) - 1) / 4);
// Fissa la scelta "per livello / valore importato" prima che il livello cambi (import, tab Modifica):
// altrimenti dopo un passaggio di livello il bonus non coinciderebbe più e tornerebbe quello importato.
export function fixProficiencyChoice(sheet: CharacterSheet) {
  if (sheet.options?.proficiency !== undefined) return;
  const imported = sheet.combat.proficiencyBonus;
  // Bonus mancante nell'export (0): per livello.
  sheet.options = { ...sheet.options, proficiency: imported <= 0 || proficiencyByLevel(sheet.identity.level) === imported ? "level" : imported };
}

// Bonus di competenza in uso: le differenze col bonus importato si propagano ai valori con competenza.
export function effectiveProficiency(sheet: CharacterSheet): number {
  const imported = sheet.combat.proficiencyBonus;
  const byLevel = proficiencyByLevel(sheet.identity.level);
  const option = sheet.options?.proficiency ?? (byLevel === imported ? "level" : imported);
  return option === "level" ? byLevel : option;
}

// Opzioni della tab Modifica come gruppi di modificatori con un nome (per i tooltip).
function optionSources(sheet: CharacterSheet): Array<{ name: string; modifiers: StatModifier[] }> {
  const options = sheet.options;
  if (!options) return [];
  const pb = effectiveProficiency(sheet);
  const bonuses = Object.entries(options.bonuses ?? {}).filter(([, amount]) => amount).flatMap(([target, amount]) =>
    (target === "saveAll" ? ABILITY_KEYS.map((ability) => `save:${ability}`) : [target]).map((item) => ({ id: `option:${item}`, target: item, amount })));
  const expertise = (options.expertise ?? []).filter((skill) => sheet.skills[skill]?.proficient).map((skill) => ({ id: `expertise:${skill}`, target: `skill:${skill}`, amount: pb }));
  // Jack of all trades (2024): metà competenza, per difetto, alle prove senza competenza, iniziativa compresa.
  const jack = options.jackOfAllTrades ? [...Object.entries(sheet.skills).filter(([, skill]) => !skill.proficient).map(([key]) => `skill:${key}`), "initiative"].map((target) => ({ id: `jack:${target}`, target, amount: Math.floor(pb / 2) })) : [];
  return [{ name: "Opzioni", modifiers: bonuses }, { name: "Maestria", modifiers: expertise }, { name: "Jack of all trades", modifiers: jack }];
}

// Valori numerici dei modificatori con caratteristica e competenza. mods: modificatori delle caratteristiche da usare,
// di solito quelli con i bonus ai punteggi (abilityMods).
function resolveModifiers(sheet: CharacterSheet, modifiers: StatModifier[], mods = abilityMods(sheet)): StatModifier[] {
  return modifiers.filter((modifier) => conditionMet(sheet, modifier.when)).map(({ id, target, amount, ability, proficient, scale, min, max }) => {
    const value = amount * (scale === "level" ? sheet.identity.level : 1) + (ability ? mods[ability] ?? 0 : 0) + (proficient ? effectiveProficiency(sheet) : 0) + (scale === "rage" ? rageDamage(sheet) : 0);
    return { id, target, amount: min != null ? Math.max(min, value) : value, ...max != null ? { max } : {} };
  });
}

// Tetto dei punteggi: un bonus con max porta il punteggio al massimo fino a max, senza abbassarlo. Prima i malus
// (correzione dell'import Roll20), poi i tetti più bassi (ASI 20 prima di Primal Champion 25), infine i bonus senza tetto.
function capScores(sheet: CharacterSheet, modifiers: StatModifier[]): StatModifier[] {
  const scores: Record<string, number> = Object.fromEntries(Object.entries(sheet.abilities).map(([key, stat]) => [key, stat.score]));
  const rank = (mod: StatModifier) => mod.amount < 0 ? -1 : mod.max ?? Infinity;
  const result = [...modifiers];
  const order = modifiers.map((mod, index) => ({ mod, index })).filter(({ mod }) => mod.target.startsWith("ability:")).sort((a, b) => rank(a.mod) - rank(b.mod));
  for (const { mod, index } of order) {
    const key = mod.target.slice(8);
    const before = scores[key] ?? 10;
    const after = mod.max != null && mod.amount > 0 ? Math.max(before, Math.min(before + mod.amount, mod.max)) : before + mod.amount;
    scores[key] = after;
    result[index] = { ...mod, amount: after - before };
  }
  return result;
}

export const MODIFIER_CONDITIONS: Array<[value: ModifierCondition, label: string]> = [
  ["armor", "con armatura"], ["noArmor", "senza armatura"], ["noHeavyArmor", "senza armatura pesante"], ["noArmorNoShield", "senza armatura né scudo"],
];

// Armatura e scudo indossati, per le condizioni dei modificatori.
// shortcut: lo scudo si riconosce dal nome (Shield / Scudo), perché il form oggetto non ne salva il tipo; se serve, aggiungere il tipo all'oggetto.
function conditionMet(sheet: CharacterSheet, when: ModifierCondition | undefined): boolean {
  if (!when) return true;
  const items = equippedItems(sheet);
  const armor = items.flatMap((item) => itemModifierList(item)).filter((mod) => mod.target.startsWith("armor:")).map((mod) => mod.target.slice(6));
  const shield = items.some((item) => /\b(shield|scudo)\b/i.test(item.name));
  if (when === "armor") return armor.length > 0;
  if (when === "noHeavyArmor") return !armor.includes("heavy");
  return armor.length === 0 && (when === "noArmor" || !shield);
}

// Danni dell'Ira (2024): +2, +3 dal 9° livello da barbaro, +4 dal 16°. Senza classi salvate vale il livello del personaggio.
export function rageDamage(sheet: CharacterSheet): number {
  const level = sheet.classes?.find((item) => /barbar/i.test(item.name))?.level ?? sheet.identity.level;
  return level >= 16 ? 4 : level >= 9 ? 3 : 2;
}

// Modificatori di un effetto; l'Indebolimento toglie anche un quadretto di velocità per livello, se il ruleset lo prevede.
function effectModifiers(sheet: CharacterSheet, effect: CharacterEffect): StatModifier[] {
  const level = getRuleset(sheet.ruleset.id).exhaustionPenalties ? exhaustionLevel(effect.name) : 0;
  return level ? [...effect.modifiers, { id: `exhaustion:${effect.id}`, target: "speed", amount: -SQUARE_METERS * level }] : effect.modifiers;
}

const modifierList = (sheet: CharacterSheet): StatModifier[] => [
  ...optionSources(sheet).flatMap((source) => source.modifiers),
  ...(sheet.effects ?? []).filter((effect) => effect.active && (effect.remainingRounds === undefined || effect.remainingRounds > 0)).flatMap((effect) => effectModifiers(sheet, effect)),
  ...sheet.inventory.filter((item) => item.equipped && (item.count === null || item.count > 0)).flatMap((item) => itemModifierList(item)),
  ...sheet.traits.flatMap((trait) => trait.modifiers ?? []),
  // Già inclusi nei valori importati da Roll20: si tolgono, così conta solo lo stato attuale degli oggetti.
  ...(sheet.importedItemModifiers ?? []).map((modifier) => ({ ...modifier, amount: -modifier.amount })),
];

// Modificatori delle caratteristiche dopo i bonus ai punteggi (ASI, oggetti, Primal Champion), per i modificatori
// "+ caratteristica" (Unarmored Defense +COS). Prima passata coi modificatori base, solo sui bersagli "ability:".
function abilityMods(sheet: CharacterSheet): Record<string, number> {
  const base = Object.fromEntries(Object.entries(sheet.abilities).map(([key, stat]) => [key, stat.mod]));
  const bonuses = capScores(sheet, resolveModifiers(sheet, modifierList(sheet).filter((mod) => mod.target.startsWith("ability:")), base));
  return Object.fromEntries(Object.entries(sheet.abilities).map(([key, stat]) => {
    const bonus = bonuses.filter((mod) => mod.target === `ability:${key}` && Number.isFinite(mod.amount)).reduce((sum, mod) => sum + mod.amount, 0);
    return [key, stat.mod + Math.floor((stat.score + bonus - 10) / 2) - Math.floor((stat.score - 10) / 2)];
  }));
}

export function activeModifiers(sheet: CharacterSheet): StatModifier[] {
  return capScores(sheet, resolveModifiers(sheet, modifierList(sheet)).filter((modifier) => Number.isFinite(modifier.amount)));
}

// Da dove arriva un modificatore: effetti attivi e oggetti equipaggiati, per nome (senza la correzione dell'import Roll20).
export function modifierSources(sheet: CharacterSheet, target: string): Array<{ name: string; amount: number }> {
  const abilities = abilityMods(sheet);
  const sum = (mods: StatModifier[]) => resolveModifiers(sheet, mods, abilities).filter((mod) => mod.target === target && Number.isFinite(mod.amount)).reduce((total, mod) => total + mod.amount, 0);
  return [
    ...(sheet.effects ?? []).filter((effect) => effect.active && (effect.remainingRounds === undefined || effect.remainingRounds > 0)).map((effect) => ({ name: effect.name, amount: sum(effectModifiers(sheet, effect)) })),
    ...sheet.inventory.filter((item) => item.equipped && (item.count === null || item.count > 0)).map((item) => ({ name: item.name, amount: sum(itemModifierList(item)) })),
    ...sheet.traits.map((trait) => ({ name: trait.name, amount: sum(trait.modifiers ?? []) })),
    ...optionSources(sheet).map((source) => ({ name: source.name, amount: sum(source.modifiers) })),
  ].filter((source) => source.amount !== 0);
}

const equippedItems = (sheet: CharacterSheet) => sheet.inventory.filter((item) => item.equipped && (item.count === null || item.count > 0));

// CA con le parti che la compongono (per il tooltip). dexMod è il modificatore di DES già con gli effetti.
export function armorClass(sheet: CharacterSheet, dexMod = sheet.abilities.dexterity?.mod ?? 0): { total: number; parts: Array<{ name: string; amount: number }>; auto: boolean } {
  const sources = modifierSources(sheet, "ac");
  let base: Array<{ name: string; amount: number }>;
  const armor = equippedItems(sheet).flatMap((item) => resolveModifiers(sheet, itemModifierList(item)).filter((mod) => mod.target.startsWith("armor:")).map((mod) => ({ item, type: mod.target.slice(6), ac: mod.amount }))).sort((a, b) => b.ac - a.ac)[0];
  // Schede importate, senza una scelta nel popup CA: l'armatura indossata vale comunque con la sua formula.
  const auto = sheet.combat.acMode === "auto" || (!sheet.combat.acMode && !!armor);
  if (auto) {
    const dex = !armor || armor.type === "light" ? dexMod : armor.type === "medium" ? Math.min(dexMod, 2) : 0;
    base = [{ name: armor ? armor.item.name : "Senza armatura", amount: armor ? armor.ac : sheet.combat.acBase ?? 10 }, ...dex ? [{ name: "DES", amount: dex }] : []];
  } else {
    // Manuale: ac comprende già gli oggetti equipaggiati all'import (o quando è stata scritta), che vanno tolti.
    const included = (sheet.importedItemModifiers ?? []).filter((mod) => mod.target === "ac").reduce((sum, mod) => sum + mod.amount, 0);
    base = [{ name: "Base", amount: sheet.combat.ac - included }];
  }
  const parts = [...base, ...sources];
  return { total: parts.reduce((sum, part) => sum + part.amount, 0), parts, auto };
}

// CA scritta a mano: è la CA attuale, quindi gli oggetti ora equipaggiati sono già compresi.
export function setManualArmorClass(sheet: CharacterSheet, value: number) {
  sheet.combat.ac = value;
  sheet.importedItemModifiers = [...(sheet.importedItemModifiers ?? []).filter((mod) => mod.target !== "ac"), ...resolveModifiers(sheet, equippedItems(sheet).flatMap((item) => itemModifierList(item))).filter((mod) => mod.target === "ac")];
}

// Punteggio base cambiato nella tab Modifica: TS, abilità, iniziativa, Percezione passiva e magia seguono la
// differenza di modificatore, così i bonus già compresi nei valori importati restano.
export function setAbilityScore(sheet: CharacterSheet, ability: string, score: number) {
  const stat = sheet.abilities[ability];
  const delta = Math.floor((score - 10) / 2) - stat.mod;
  stat.score = score;
  stat.mod += delta;
  stat.save += delta;
  for (const skill of Object.values(sheet.skills)) if (skill.ability === ability) skill.bonus += delta;
  if (ability === "dexterity") sheet.combat.initiative += delta;
  if ((sheet.skills.perception?.ability ?? "wisdom") === ability) sheet.combat.passivePerception += delta;
  if (sheet.spellcasting.ability === ability) { sheet.spellcasting.saveDc += delta; sheet.spellcasting.attackBonus += delta; }
}

// Caratteristica da cui un valore deriva: se un modificatore ne cambia il punteggio, cambia anche il valore.
function derivedAbility(sheet: CharacterSheet, target: string): string | undefined {
  if (target.startsWith("save:")) return target.slice(5);
  if (target.startsWith("skill:")) return sheet.skills[target.slice(6)]?.ability;
  if (target === "initiative") return "dexterity";
  if (target === "passivePerception") return sheet.skills.perception?.ability ?? "wisdom";
  if (target === "spellSaveDc" || target === "spellAttack") return sheet.spellcasting.ability;
  return undefined;
}

// Tooltip di iniziativa, tiri salvezza e abilità scomposti come in Roll20: modificatore di caratteristica,
// competenza se si applica, poi effetti/oggetti/tratti/opzioni. "Altro" è quanto il valore importato
// contiene oltre a questo (es. Maestria o bonus impostati su Roll20).
export function explainCheck(sheet: CharacterSheet, view: CharacterSheet, target: string, label: string, total: number): string {
  const ability = derivedAbility(sheet, target);
  const passive = target === "passivePerception";
  const proficient = target.startsWith("save:") ? !!sheet.abilities[target.slice(5)]?.saveProficient : target.startsWith("skill:") ? !!sheet.skills[target.slice(6)]?.proficient : passive && !!sheet.skills.perception?.proficient;
  // Percezione passiva = 10 + Percezione: valgono anche i modificatori di Percezione.
  const sources = passive ? [...modifierSources(sheet, "passivePerception"), ...modifierSources(sheet, "skill:perception")] : modifierSources(sheet, target);
  const parts = [
    ...passive ? [{ name: "Base", amount: 10 }] : [],
    ...ability ? [{ name: ABILITY_LABELS[ability] ?? ability, amount: view.abilities[ability]?.mod ?? 0 }] : [],
    ...proficient ? [{ name: "Competenza", amount: view.combat.proficiencyBonus }] : [],
    ...sources,
  ];
  const other = total - parts.reduce((sum, part) => sum + part.amount, 0);
  if (other) parts.push({ name: "Altro", amount: other });
  const format = (value: number) => `${value >= 0 ? "+" : ""}${value}`;
  return [`${label} ${passive ? total : format(total)}`, ...parts.map((part, index) => `${part.name} ${passive && index === 0 ? part.amount : format(part.amount)}`)].join("\n");
}

// Tooltip "da cosa è dato" come quello della CA: totale, base e ogni effetto/oggetto che lo cambia.
// sheet è la scheda salvata, view quella con gli effetti; undefined se nulla modifica il valore.
export function explainValue(sheet: CharacterSheet, view: CharacterSheet, target: string, label: string, total: number, withSign = true): string | undefined {
  const targets = target === "passivePerception" ? ["passivePerception", "skill:perception"] : [target];
  const parts = targets.flatMap((item) => modifierSources(sheet, item));
  const ability = derivedAbility(sheet, target);
  const delta = ability ? (view.abilities[ability]?.mod ?? 0) - (sheet.abilities[ability]?.mod ?? 0) : 0;
  if (delta) parts.unshift({ name: `Mod. ${ABILITY_LABELS[ability!] ?? ability}`, amount: delta });
  const usesProficiency = target === "spellSaveDc" || target === "spellAttack"
    || (target.startsWith("save:") && sheet.abilities[target.slice(5)]?.saveProficient)
    || (target.startsWith("skill:") && sheet.skills[target.slice(6)]?.proficient)
    || (target === "passivePerception" && sheet.skills.perception?.proficient);
  const pbDelta = view.combat.proficiencyBonus - sheet.combat.proficiencyBonus;
  if (usesProficiency && pbDelta) parts.unshift({ name: "Competenza", amount: pbDelta });
  if (!parts.length) return undefined;
  const format = (value: number) => withSign ? `${value >= 0 ? "+" : ""}${value}` : String(value);
  const base = total - parts.reduce((sum, part) => sum + part.amount, 0);
  return [`${label} ${format(total)}`, `Base ${format(base)}`, ...parts.map((part) => `${part.name} ${part.amount >= 0 ? "+" : ""}${part.amount}`)].join("\n");
}

const TARGET_LABELS: Record<string, string> = Object.fromEntries([...MODIFIER_TARGETS, ...ROLL_MODE_TARGETS]);
// Etichette dei modificatori mostrate sotto il nome di oggetti e tratti. La CA base di un'armatura non è un bonus: niente segno.
export function modifierTags(modifiers: StatModifier[]): string[] {
  return modifiers.filter((mod) => mod.target).map((mod) => {
    if (isRollModeTarget(mod.target)) return TARGET_LABELS[mod.target] ?? mod.target;
    const extras = [mod.ability && `+${ABILITY_LABELS[mod.ability]}`, mod.proficient && "+Competenza", mod.scale === "rage" && "+Ira", mod.scale === "level" && "× livello", mod.min != null && `(minimo ${mod.min >= 0 ? "+" : ""}${mod.min})`, mod.max != null && `(fino a ${mod.max})`].filter(Boolean);
    const value = mod.target.startsWith("armor:") || mod.amount < 0 ? mod.amount : `+${mod.amount}`;
    const when = MODIFIER_CONDITIONS.find(([key]) => key === mod.when)?.[1];
    return [TARGET_LABELS[mod.target] ?? mod.target, ...mod.amount || !extras.length ? [value] : [], ...extras, ...when ? [`(${when})`] : []].join(" ");
  });
}

export function modifierTotal(sheet: CharacterSheet, target: string): number {
  return activeModifiers(sheet).filter((modifier) => modifier.target === target).reduce((sum, modifier) => sum + modifier.amount, 0);
}

export function effectiveSheet(sheet: CharacterSheet): CharacterSheet {
  const result = structuredClone(sheet);
  const mods = activeModifiers(sheet);
  // Competenza cambiata (per livello o personalizzata): si aggiorna dove i valori importati la includono.
  const pbDelta = effectiveProficiency(sheet) - sheet.combat.proficiencyBonus;
  if (pbDelta) {
    result.combat.proficiencyBonus += pbDelta;
    for (const ability of Object.values(result.abilities)) if (ability.saveProficient) ability.save += pbDelta;
    for (const skill of Object.values(result.skills)) if (skill.proficient) skill.bonus += pbDelta;
    if (result.skills.perception?.proficient) result.combat.passivePerception += pbDelta;
    result.spellcasting.saveDc += pbDelta;
    result.spellcasting.attackBonus += pbDelta;
  }
  const total = (target: string) => mods.filter((mod) => mod.target === target).reduce((sum, mod) => sum + mod.amount, 0);
  for (const [key, ability] of Object.entries(result.abilities)) {
    const previousMod = ability.mod;
    ability.score += total(`ability:${key}`);
    ability.mod = Math.floor((ability.score - 10) / 2);
    ability.save += ability.mod - previousMod + total(`save:${key}`);
    for (const skill of Object.values(result.skills)) if (skill.ability === key) skill.bonus += ability.mod - previousMod;
    if (key === "dexterity") result.combat.initiative += ability.mod - previousMod;
    if (result.skills.perception?.ability === key) result.combat.passivePerception += ability.mod - previousMod;
    if (result.spellcasting.ability === key) { result.spellcasting.saveDc += ability.mod - previousMod; result.spellcasting.attackBonus += ability.mod - previousMod; }
  }
  for (const [key, skill] of Object.entries(result.skills)) skill.bonus += total(`skill:${key}`);
  result.combat.ac = armorClass(sheet, result.abilities.dexterity?.mod).total;
  result.combat.initiative += total("initiative");
  result.combat.hp.max += total("hpMax");
  // Velocità salvata come testo: si somma solo se se ne leggono i metri.
  const speed = speedMeters(sheet.combat.speed);
  if (speed != null && total("speed")) result.combat.speed = metersText(Math.max(0, speed + total("speed")));
  result.combat.passivePerception += total("passivePerception") + total("skill:perception");
  result.spellcasting.saveDc += total("spellSaveDc");
  result.spellcasting.attackBonus += total("spellAttack");
  return result;
}

// Condizione salvata prima dell'effetto unico (solo nome e durata): attiva e senza modificatori.
export const asEffect = (condition: TurnCondition): CharacterEffect => ({ active: true, modifiers: [], ...condition });
// In conditions.ts, che effects importa (elenco delle condizioni): così non c'è un import circolare.
export { isEffectOn } from "./conditions";
export const effectLabel = (effect: TurnCondition) => effect.remainingRounds != null ? `${effect.name} (${effect.remainingRounds})` : effect.name;
// Somma dei modificatori degli effetti accesi di un token di mostro o NPC, che non ha una scheda PG (es. la CA).
export const effectsTotal = (effects: TurnCondition[] | undefined, target: string) => (effects ?? []).filter(isEffectOn).flatMap((effect) => effect.modifiers ?? []).filter((modifier) => modifier.target === target).reduce((sum, modifier) => sum + modifier.amount, 0);
