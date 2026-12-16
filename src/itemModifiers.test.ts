import { expect, it } from "vitest";
import { conditionRoll, rollSources } from "./conditions";
import { armorClass, effectiveSheet, explainValue, modifierSources, modifierTags, setManualArmorClass } from "./effects";
import { importRoll20 } from "./importer";
import { createBlankSheet } from "./blankSheet";
import { actionFromItem, parseItemModifiers } from "./itemModifiers";

it("legge il campo Modifiers degli oggetti Roll20", () => {
  const { modifiers, unknown } = parseItemModifiers("Item Type: Light Armor, AC 11, AC +1, Strength +2, Wisdom Save -1, Saving Throws +1, Sleight of Hand +3, Volare +5");
  expect(modifiers.map(({ target, amount }) => `${target} ${amount}`)).toEqual([
    "armor:light 11", "ac 1", "ability:strength 2", "save:wisdom -1",
    "save:strength 1", "save:dexterity 1", "save:constitution 1", "save:intelligence 1", "save:wisdom 1", "save:charisma 1",
    "skill:sleight_of_hand 3",
  ]);
  expect(unknown).toEqual(["Volare +5"]);
});

it("non conta due volte i modificatori già sommati da Roll20 e segue lo stato attuale degli oggetti", () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: {
    identity: { character_name: "Eroe" }, combat: { ac: 15 },
    inventory: [
      { name: "Anello di protezione", equipped: true, modifiers: "AC +1", _rowid: "ring" },
      { name: "Scudo", equipped: false, modifiers: "AC +2", _rowid: "shield" },
    ],
  } });
  expect(effectiveSheet(sheet).combat.ac).toBe(15);
  sheet.inventory[1].equipped = true;
  expect(effectiveSheet(sheet).combat.ac).toBe(17);
  expect(modifierSources(sheet, "ac")).toEqual([{ name: "Anello di protezione", amount: 1 }, { name: "Scudo", amount: 2 }]);
  sheet.inventory = sheet.inventory.filter((item) => item.id !== "ring");
  expect(effectiveSheet(sheet).combat.ac).toBe(16);
});

it("CA automatica come Roll20: armatura + DES con limiti, scudo e base senza armatura", () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: {
    identity: { character_name: "Eroe" }, combat: { ac: 99 }, abilities: { dexterity: { score: 18, mod: 4 } },
    inventory: [
      { name: "Cuoio", equipped: true, modifiers: "Item Type: Light Armor, AC 11", _rowid: "leather" },
      { name: "Mezza armatura", equipped: false, modifiers: "Item Type: Medium Armor, AC 15", _rowid: "half" },
      { name: "Scudo", equipped: true, modifiers: "Item Type: Shield, AC 2", _rowid: "shield" },
    ],
  } });
  sheet.combat.acMode = "auto";
  expect(armorClass(sheet).parts).toEqual([{ name: "Cuoio", amount: 11 }, { name: "DES", amount: 4 }, { name: "Scudo", amount: 2 }]);
  expect(effectiveSheet(sheet).combat.ac).toBe(17);
  sheet.inventory[1].equipped = true;
  expect(effectiveSheet(sheet).combat.ac).toBe(19);
  sheet.inventory.forEach((item) => { item.equipped = false; });
  sheet.combat.acBase = 13;
  expect(effectiveSheet(sheet).combat.ac).toBe(17);
});

it("armatura equipaggiata su una scheda senza scelta di CA (import Roll20): vale la formula dell'armatura", () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: {
    identity: { character_name: "Eroe" }, combat: { ac: 14 }, abilities: { dexterity: { score: 18, mod: 4 } },
    inventory: [{ name: "Cuoio", equipped: false, modifiers: "Item Type: Light Armor, AC 11", _rowid: "leather" }],
  } });
  expect(effectiveSheet(sheet).combat.ac).toBe(14);
  sheet.inventory[0].equipped = true;
  expect(armorClass(sheet).parts).toEqual([{ name: "Cuoio", amount: 11 }, { name: "DES", amount: 4 }]);
  expect(armorClass(sheet)).toMatchObject({ total: 15, auto: true });
  sheet.combat.acMode = "manual";
  expect(armorClass(sheet)).toMatchObject({ total: 14, auto: false });
});

it("un modificatore può sommare caratteristica e competenza, ovunque sia usato", () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: {
    identity: { character_name: "Eroe", level: 5 }, combat: { ac: 10, proficiency_bonus: 3 }, abilities: { wisdom: { score: 16, mod: 3 } },
    skills: { stealth: { ability: "dexterity", bonus: 1, proficient: false } },
  } });
  const ac = { id: "m1", target: "ac", amount: 1, ability: "wisdom" };
  const stealth = { id: "m2", target: "skill:stealth", amount: 0, ability: "wisdom", proficient: true };
  sheet.inventory = [{ id: "robe", name: "Veste", count: 1, equipped: true, modifiers: [ac, stealth] }];
  expect(effectiveSheet(sheet).combat.ac).toBe(14);
  expect(effectiveSheet(sheet).skills.stealth.bonus).toBe(7);
  expect(modifierSources(sheet, "ac")).toEqual([{ name: "Veste", amount: 4 }]);
  expect(modifierTags([ac, stealth])).toEqual(["Classe armatura +1 +Saggezza", "Furtività +Saggezza +Competenza"]);
  setManualArmorClass(sheet, 20);
  expect(effectiveSheet(sheet).combat.ac).toBe(20);
  sheet.inventory[0].equipped = false;
  expect(effectiveSheet(sheet).combat.ac).toBe(16);
});

it("CA manuale scritta: gli oggetti equipaggiati ora sono compresi, i cambi successivi si sommano", () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, combat: { ac: 15 }, inventory: [{ name: "Anello", equipped: false, modifiers: "AC +1", _rowid: "ring" }] } });
  sheet.inventory[0].equipped = true;
  setManualArmorClass(sheet, 18);
  expect(effectiveSheet(sheet).combat.ac).toBe(18);
  sheet.inventory[0].equipped = false;
  expect(effectiveSheet(sheet).combat.ac).toBe(17);
});

it("precompila l'azione di un'arma dalle proprietà importate da 5e.tools", () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: { identity: { character_name: "Eroe" }, abilities: { strength: { score: 10, mod: 0 }, dexterity: { score: 16, mod: 3 } } } });
  const dagger = actionFromItem({ id: "d", name: "Dagger", count: 1, equipped: true, properties: "1d4 Perforante, Finesse, Light, Thrown, Gittata 20/60, Mastery: Nick" }, sheet);
  expect(dagger).toMatchObject({ name: "Dagger", range: "20/60", attack: { ability: "dexterity", bonus: 0, proficient: true }, damages: [{ dice: "1d4", ability: "dexterity", type: "Perforante", critDice: "1d4" }], weapon: "Dagger" });
  const sword = actionFromItem({ id: "s", name: "Longsword", count: 1, equipped: true, properties: "1d8 Tagliente (1d10 a due mani), Versatile" }, sheet);
  expect(sword).toMatchObject({ attack: { ability: "strength" }, damages: [{ dice: "1d8", ability: "strength", type: "Tagliente" }] });
  expect(sword.weapon).toBe("Longsword");
  expect(actionFromItem({ id: "f", name: "Flame Tongue Shortsword", count: 1, equipped: true }, sheet).weapon).toBe("Shortsword");
  expect(actionFromItem({ id: "h", name: "Hand Crossbow +1", count: 1, equipped: true }, sheet).weapon).toBe("Hand Crossbow");
  expect(actionFromItem({ id: "x", name: "Bastone da passeggio", count: 1, equipped: true }, sheet).weapon).toBeUndefined();
  expect(actionFromItem({ id: "r", name: "Corda", count: 1, equipped: false }, sheet).damages).toEqual([]);
});

it("il tooltip di un valore mostra base, effetti/oggetti e il modificatore di caratteristica cambiato", () => {
  const sheet = importRoll20({ character: { name: "Eroe" }, normalized: {
    identity: { character_name: "Eroe" }, combat: { proficiency_bonus: 2 },
    abilities: { strength: { score: 14, mod: 2, save: 2 } },
    skills: { athletics: { ability: "strength", bonus: 4, proficient: true } },
  } });
  sheet.inventory = [{ id: "belt", name: "Cintura", count: 1, equipped: true, modifiers: [{ id: "m1", target: "ability:strength", amount: 2 }, { id: "m2", target: "skill:athletics", amount: 1 }] }];
  const view = effectiveSheet(sheet);
  expect(explainValue(sheet, view, "skill:athletics", "Atletica", view.skills.athletics.bonus)).toBe("Atletica +6\nBase +4\nMod. Forza +1\nCintura +1");
  expect(explainValue(sheet, view, "ability:strength", "Forza", view.abilities.strength.score, false)).toBe("Forza 16\nBase 14\nCintura +2");
  expect(explainValue(sheet, view, "initiative", "Iniziativa", view.combat.initiative)).toBeUndefined();
});

it("gli oggetti equipaggiati cambiano la velocità in metri", () => {
  const sheet = createBlankSheet("Eroe");
  sheet.combat.speed = "9 m";
  sheet.inventory = [{ id: "boots", name: "Stivali", count: 1, equipped: true, modifiers: [{ id: "m1", target: "speed", amount: 3 }] }];
  expect(effectiveSheet(sheet).combat.speed).toBe("12 m");
  expect(modifierSources(sheet, "speed")).toEqual([{ name: "Stivali", amount: 3 }]);
  sheet.inventory[0].equipped = false;
  expect(effectiveSheet(sheet).combat.speed).toBe("9 m");
});

it("l'Indebolimento toglie 1,5 m di velocità per livello; nel 2014 nessuna penalità numerica", () => {
  const sheet = createBlankSheet("Eroe");
  sheet.effects = [{ id: "e", name: "Indebolimento 2", active: true, modifiers: [] }];
  expect(effectiveSheet(sheet).combat.speed).toBe("6 m");
  expect(modifierSources(sheet, "speed")).toEqual([{ name: "Indebolimento 2", amount: -3 }]);
  expect(conditionRoll(rollSources(sheet), "check:dexterity:stealth", "Furtività", "1d20+5").formula).toBe("1d20+5-4[EXH]");
  sheet.effects[0].active = false;
  expect(effectiveSheet(sheet).combat.speed).toBe("9 m");
  sheet.effects[0].active = true;
  sheet.ruleset.id = "dnd-5e-2014";
  expect(effectiveSheet(sheet).combat.speed).toBe("9 m");
  expect(conditionRoll(rollSources(sheet), "check:dexterity:stealth", "Furtività", "1d20+5")).toEqual({ title: "Furtività", formula: "1d20+5", mode: [] });
});
