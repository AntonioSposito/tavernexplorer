import { describe, expect, it } from "vitest";
import { regenerateSheet, replaceTurnEntries, setTurnInitiative, stepTurn, tickSheetEffects, undoTurnStart } from "./turns";
import { createBlankSheet } from "./blankSheet";
import type { TurnEntry, TurnState } from "./types";

const first: TurnEntry = { id: "a", name: "Ada", initiative: 18 };
const second: TurnEntry = { id: "b", name: "Berto", initiative: 12 };
const state = (): TurnState => ({ round: 1, activeIndex: 1, entries: [first, second] });

describe("turn order", () => {
  it("mantiene il combattente attivo quando cambia l'iniziativa", () => {
    const next = setTurnInitiative(state(), "b", 22);
    expect(next.entries.map((entry) => entry.id)).toEqual(["b", "a"]);
    expect(next.entries[next.activeIndex].id).toBe("b");
  });

  it("sceglie un indice valido quando si rimuove il combattente attivo", () => {
    const next = replaceTurnEntries(state(), [first]);
    expect(next.activeIndex).toBe(0);
    expect(next.entries[0].id).toBe("a");
  });

  it("avanza e torna indietro tra round, senza scendere sotto il primo", () => {
    const after = stepTurn(state(), 1);
    expect(after.round).toBe(2);
    expect(after.activeIndex).toBe(0);
    expect(stepTurn(after, -1)).toMatchObject({ round: 1, activeIndex: 1 });
    expect(stepTurn({ ...state(), activeIndex: 0 }, -1)).toMatchObject({ round: 1, activeIndex: 0 });
  });

  it("scala le condizioni temporanee all'inizio del turno del bersaglio", () => {
    const start = { ...state(), activeIndex: 0 };
    const withCondition = { ...start, entries: start.entries.map((entry) => entry.id === "b" ? { ...entry, conditions: [{ id: "poison", name: "Avvelenato", remainingRounds: 2, lastTickRound: start.round }] } : entry) };
    const firstArrival = stepTurn(withCondition, 1);
    expect(firstArrival.entries[1].conditions?.[0].remainingRounds).toBe(2);
    const secondArrival = stepTurn(stepTurn(firstArrival, 1), 1);
    expect(secondArrival.entries[1].conditions?.[0].remainingRounds).toBe(1);
    expect(stepTurn(stepTurn(secondArrival, 1), 1).entries[1].conditions).toEqual([]);
    expect(stepTurn(stepTurn(secondArrival, -1), 1).entries[1].conditions?.[0].remainingRounds).toBe(1);
  });

  it("al turno del PG scendono le durate sulla scheda; uno scaduto resta spento", () => {
    const sheet = createBlankSheet("Ada");
    sheet.effects = [
      { id: "bless", name: "Benedizione", active: true, modifiers: [], remainingRounds: 2 },
      { id: "rage", name: "Ira", active: true, modifiers: [], remainingRounds: 1 },
      { id: "ring", name: "Anello", active: true, modifiers: [] },
      { id: "off", name: "Spento", active: false, modifiers: [], remainingRounds: 3 },
    ];
    const ticked = tickSheetEffects(sheet, 2)!;
    expect(ticked.effects?.map((effect) => [effect.name, effect.active, effect.remainingRounds])).toEqual([
      ["Benedizione", true, 1], ["Ira", false, undefined], ["Anello", true, undefined], ["Spento", false, 3],
    ]);
    expect(tickSheetEffects(ticked, 2)).toBeNull();
  });

  const regeneration = (amount: number, remainingRounds?: number) => ({ id: "regen", name: "Rigenerazione", active: true, modifiers: [{ id: "m", target: "regeneration", amount }], remainingRounds });

  it("la Rigenerazione cura mostri e NPC a inizio turno, una volta per round e fino al massimo", () => {
    const troll = (current: number, remainingRounds?: number): TurnState => ({ round: 1, activeIndex: 0, entries: [first, { ...second, hp: { current, max: 84 }, conditions: [regeneration(10, remainingRounds)] }] });
    const healed = stepTurn(troll(50), 1);
    expect(healed.entries[1].hp).toEqual({ current: 60, max: 84 });
    expect(stepTurn(stepTurn(healed, -1), 1).entries[1].hp?.current).toBe(60);
    expect(stepTurn(stepTurn(healed, 1), 1).entries[1].hp?.current).toBe(70);
    expect(stepTurn(troll(80), 1).entries[1].hp?.current).toBe(84);
    expect(stepTurn(troll(0), 1).entries[1].hp?.current).toBe(0);
    // Ultimo round: cura e poi scade.
    expect(stepTurn(troll(50, 1), 1).entries[1]).toMatchObject({ hp: { current: 60 }, conditions: [] });
  });

  it("la Rigenerazione cura il PG fino al massimo con gli effetti, non a 0 PF né da spenta", () => {
    const sheet = createBlankSheet("Ada");
    const at = (current: number, active = true) => ({ ...sheet, combat: { ...sheet.combat, hp: { current, max: 20, temp: 3 } }, effects: [{ ...regeneration(5), active }, { id: "aid", name: "Aiuto", active: true, modifiers: [{ id: "a", target: "hpMax", amount: 5 }] }] });
    expect(regenerateSheet(at(10)).combat.hp).toEqual({ current: 15, max: 20, temp: 3 });
    expect(regenerateSheet(at(22)).combat.hp.current).toBe(25);
    for (const same of [at(0), at(25), at(10, false)]) expect(regenerateSheet(same)).toBe(same);
  });

  it("annullare l'inizio del turno toglie solo cura e durate, non le modifiche fatte nel frattempo", () => {
    const blank = createBlankSheet("Ada");
    const ira = { id: "ira", name: "Ira", active: true, modifiers: [], remainingRounds: 1 };
    const before = { ...blank, combat: { ...blank.combat, hp: { current: 5, max: 20, temp: 0 } }, effects: [regeneration(4), ira, { ...ira, id: "b", name: "Benedizione", remainingRounds: 3 }] };
    const after = tickSheetEffects(regenerateSheet(before), 2)!;
    expect(undoTurnStart(after, before, after)).toEqual(before);
    // Nel frattempo: 3 danni, nome cambiato, Benedizione riportata a 10 round, effetto nuovo.
    const added = { ...ira, id: "nuovo", name: "Scudo" };
    const edited = { ...after, name: "Ada II", combat: { ...after.combat, hp: { ...after.combat.hp, current: 6 } }, effects: [...after.effects!.map((effect) => effect.id === "b" ? { ...effect, remainingRounds: 10 } : effect), added] };
    const undone = undoTurnStart(edited, before, after);
    expect(undone.name).toBe("Ada II");
    expect(undone.combat.hp.current).toBe(2);
    expect(undone.effects?.map((effect) => [effect.id, effect.active, effect.remainingRounds])).toEqual([["regen", true, undefined], ["ira", true, 1], ["b", true, 10], ["nuovo", true, 1]]);
  });
});
