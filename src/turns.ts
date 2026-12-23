import { effectiveSheet, effectsTotal, modifierTotal } from "./effects";
import type { CharacterEffect, CharacterSheet, TurnEntry, TurnState } from "./types";

export function replaceTurnEntries(state: TurnState, entries: TurnEntry[]): TurnState {
  const activeId = state.entries[state.activeIndex]?.id;
  const sorted = entries.map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.initiative - a.entry.initiative || a.index - b.index)
    .map(({ entry }) => entry);
  const activeIndex = sorted.findIndex((entry) => entry.id === activeId);
  return { ...state, entries: sorted, activeIndex: activeIndex >= 0 ? activeIndex : Math.min(state.activeIndex, Math.max(0, sorted.length - 1)) };
}

// Voci che questo partecipante può vedere: quelle dei token nascosti solo il GM.
export const visibleTurns = (state: TurnState, gm: boolean): TurnEntry[] => gm ? state.entries : state.entries.filter((entry) => !entry.hidden);

export function setTurnInitiative(state: TurnState, entryId: string, initiative: number): TurnState {
  return replaceTurnEntries(state, state.entries.map((entry) => entry.id === entryId ? { ...entry, initiative } : entry));
}

export function stepTurn(state: TurnState, direction: 1 | -1): TurnState {
  if (!state.entries.length) return state;
  if (direction === -1 && state.round <= 1 && state.activeIndex <= 0) return state;
  const count = state.entries.length;
  const activeIndex = (state.activeIndex + direction + count) % count;
  const round = state.round + (direction === 1 && activeIndex === 0 ? 1 : direction === -1 && state.activeIndex === 0 ? -1 : 0);
  if (direction === -1) return { ...state, round, activeIndex };
  return {
    ...state, round, activeIndex,
    entries: state.entries.map((entry, index) => {
      if (index !== activeIndex) return entry;
      const started = { ...entry, lastTurnRound: round };
      if (!entry.conditions?.length) return started;
      // Prima la cura, poi la durata: un effetto da 3 round cura 3 volte.
      const healed = entry.hp && entry.lastTurnRound !== round ? { hp: { ...entry.hp, current: regenerated(entry.hp, effectsTotal(entry.conditions, "regeneration")) } } : {};
      const conditions = entry.conditions.flatMap((condition) => tickEffect(condition, round) ?? []);
      return { ...started, ...healed, conditions };
    }),
  };
}

// PF attuali dopo la Rigenerazione di inizio turno: mai oltre il massimo, e a 0 PF non cura.
function regenerated(hp: { current: number; max: number }, amount: number): number {
  return hp.current > 0 && amount > 0 ? Math.max(hp.current, Math.min(hp.max, hp.current + Math.trunc(amount))) : hp.current;
}

// Rigenerazione di un PG (effetti, oggetti e tratti); la stessa scheda se non cambia nulla.
export function regenerateSheet(sheet: CharacterSheet): CharacterSheet {
  const { current } = sheet.combat.hp;
  const next = regenerated({ current, max: effectiveSheet(sheet).combat.hp.max }, modifierTotal(sheet, "regeneration"));
  return next === current ? sheet : { ...sheet, combat: { ...sheet.combat, hp: { ...sheet.combat.hp, current: next } } };
}

// Turno non salvato: toglie dalla scheda solo la cura e le durate applicate a inizio turno (da before ad after).
// Ciò che è cambiato nel frattempo resta.
export function undoTurnStart(sheet: CharacterSheet, before: CharacterSheet, after: CharacterSheet): CharacterSheet {
  const timing = ({ active, remainingRounds, lastTickRound }: CharacterEffect) => ({ active, remainingRounds, lastTickRound });
  const find = (from: CharacterSheet, id: string) => from.effects?.find((effect) => effect.id === id);
  const healed = after.combat.hp.current - before.combat.hp.current;
  return {
    ...sheet,
    combat: { ...sheet.combat, hp: { ...sheet.combat.hp, current: Math.max(0, sheet.combat.hp.current - healed) } },
    effects: sheet.effects?.map((effect) => {
      const old = find(before, effect.id);
      const ticked = find(after, effect.id);
      return old && ticked && JSON.stringify(timing(effect)) === JSON.stringify(timing(ticked)) ? { ...effect, ...timing(old) } : effect;
    }),
  };
}

// Durata: scende di 1 al turno della creatura, una volta per round; null = scaduto. Gli effetti spenti non scendono.
export function tickEffect<T extends { active?: boolean; remainingRounds?: number; lastTickRound?: number }>(effect: T, round: number): T | null {
  if (effect.active === false || effect.remainingRounds == null || effect.lastTickRound === round) return effect;
  const remainingRounds = effect.remainingRounds - 1;
  return remainingRounds > 0 ? { ...effect, remainingRounds, lastTickRound: round } : null;
}

// Turno di un PG: le durate dei suoi effetti scendono. Uno scaduto resta sulla scheda spento, pronto da riattivare.
// null se non cambia nulla, così non si scrive la scheda a ogni turno.
export function tickSheetEffects(sheet: CharacterSheet, round: number): CharacterSheet | null {
  const effects = (sheet.effects ?? []).map((effect) => tickEffect(effect, round) ?? { ...effect, active: false, remainingRounds: undefined, lastTickRound: round });
  return effects.some((effect, index) => effect !== sheet.effects?.[index]) ? { ...sheet, effects } : null;
}
