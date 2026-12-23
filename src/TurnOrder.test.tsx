// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { TurnOrder } from "./TurnOrder";
import type { TurnState } from "./types";

it("il GM vede e modifica PF e CA dei mostri nel turn order; i giocatori no", async () => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  const state: TurnState = { round: 1, activeIndex: 0, entries: [{ id: "e", name: "Goblin", initiative: 12, tokenId: "t", characterId: "goblin", hp: { current: 3, max: 7 }, ac: 15 }] };
  const onChange = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const render = (showStats: boolean) => act(async () => root.render(<TurnOrder state={state} canManage showStats={showStats} images={{}} onChange={onChange} onNext={() => undefined} onPrevious={() => undefined} active={null} onAttach={() => undefined}/>));

  await render(false);
  expect(host.querySelector(".turn-stats")).toBeNull();
  await render(true);
  expect(host.querySelector(".turn-stats")?.textContent).toBe("PF /7 · CA 15");

  // Modificabile dalla riga, senza aprire ⚙.
  const input = host.querySelector<HTMLInputElement>('input[aria-label="PF di Goblin"]')!;
  expect(input.value).toBe("3");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "5"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ entries: [expect.objectContaining({ hp: { current: 5, max: 7 } })] }));
  await act(async () => root.unmount());
});

it("il GM modifica dalla riga anche i PF dei PG, che vengono dalla scheda", async () => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  const state: TurnState = { round: 1, activeIndex: 0, entries: [{ id: "e", name: "Ada", initiative: 15, tokenId: "t", characterId: "ada" }] };
  const onPcHp = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<TurnOrder state={state} canManage showStats pcStats={{ ada: { current: 8, max: 20, temp: 3, ac: 14 } }} onPcHp={onPcHp} images={{}} onChange={() => undefined} onNext={() => undefined} onPrevious={() => undefined} active={null} onAttach={() => undefined}/>));
  // Il totale comprende i PF temporanei.
  expect(host.querySelector(".turn-stats")?.textContent).toBe("PF /20 (3 temp.) · CA 14");
  const input = host.querySelector<HTMLInputElement>('input[aria-label="PF di Ada"]')!;
  expect(input.value).toBe("11");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "3"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(onPcHp).toHaveBeenLastCalledWith("ada", 3);
  await act(async () => root.unmount());
});

it("effetti: del PG dalla scheda, del mostro dal suo token; le condizioni vecchie restano visibili", async () => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  const state: TurnState = { round: 2, activeIndex: 0, entries: [
    { id: "pc", name: "Ada", initiative: 15, characterId: "ada" },
    { id: "gob", name: "Goblin", initiative: 10, characterId: "goblin", conditions: [{ id: "old", name: "Prone" }] },
  ] };
  const onChange = vi.fn();
  const onPcEffects = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<TurnOrder state={state} canManage showMonsterEffects images={{}} onChange={onChange} onNext={() => undefined} onPrevious={() => undefined} active={null}
    pcEffects={{ ada: [{ id: "p", name: "Poisoned", active: true, modifiers: [], remainingRounds: 2 }, { id: "off", name: "Bless", active: false, modifiers: [] }] }} onPcEffects={onPcEffects} canEditSheet={() => true}/>));
  expect([...host.querySelectorAll(".turn-name small")].map((node) => node.textContent)).toEqual(["Poisoned (2)", "Prone"]);

  // L'iniziativa il GM la cambia direttamente nella riga.
  expect(host.querySelector<HTMLInputElement>('[aria-label="Iniziativa di Ada"]')!.value).toBe("15");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Effetti di Ada"]')!.click());
  await act(async () => document.querySelector<HTMLInputElement>('.ui-dialog .effect-row input[type="checkbox"]')!.click());
  expect(onPcEffects.mock.calls[0][0]).toBe("ada");
  expect(onPcEffects.mock.calls[0][1]([{ id: "p", name: "Poisoned", active: true, modifiers: [] }])).toEqual([{ id: "p", name: "Poisoned", active: false, modifiers: [] }]);

  // Nuovo effetto sul token del goblin: non scende già in questo round.
  await act(async () => document.querySelector<HTMLButtonElement>('.ui-dialog [aria-label="Chiudi"]')!.click());
  expect(document.querySelector(".ui-dialog")).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Effetti di Goblin"]')!.click());
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Aggiungi")!.click());
  // Esc chiude solo il popup dell'effetto, non quello del goblin sotto.
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(document.querySelectorAll(".ui-dialog")).toHaveLength(1);
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Aggiungi")!.click());
  const name = document.querySelector<HTMLInputElement>('input[aria-label="Nome effetto"]')!;
  // La concentrazione si sceglie a mano come una condizione e prende la sua regola.
  expect(document.querySelector('select[aria-label="Effetto pronto"] option[value="Concentrazione"]')).not.toBeNull();
  // Exhaustion si sceglie col livello, da 1 a 6.
  expect([...document.querySelectorAll<HTMLOptionElement>('select[aria-label="Effetto pronto"] option[value^="Indebolimento"]')].map((option) => option.value)).toEqual(["Indebolimento 1", "Indebolimento 2", "Indebolimento 3", "Indebolimento 4", "Indebolimento 5", "Indebolimento 6"]);
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Concentrazione"); name.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Descrizione effetto"]')!.value).toContain("TS di Costituzione");
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Frightened"); name.dispatchEvent(new Event("input", { bubbles: true })); });
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Salva")!.click());
  expect(onChange.mock.lastCall?.[0].entries[1].conditions).toEqual([
    { id: "old", name: "Prone", active: true, modifiers: [] },
    expect.objectContaining({ name: "Frightened", active: true, lastTickRound: 2, description: expect.stringContaining("fonte della paura") }),
  ]);
  await act(async () => root.unmount());
});

it("senza permesso sui turni, il giocatore gestisce gli effetti della sua scheda ma non quelli delle altre", async () => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  const state: TurnState = { round: 1, activeIndex: 0, entries: [
    { id: "pc", name: "Ada", initiative: 15, characterId: "ada" },
    { id: "other", name: "Bob", initiative: 12, characterId: "bob" },
  ] };
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<TurnOrder state={state} canManage={false} images={{}} onChange={() => undefined} onNext={() => undefined} onPrevious={() => undefined} active={null}
    pcEffects={{ ada: [], bob: [] }} onPcEffects={() => undefined} canEditSheet={(id) => id === "ada"}/>));
  const addButton = () => [...document.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Aggiungi");
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Effetti di Ada"]')!.click());
  expect(addButton()).toBeDefined();
  await act(async () => document.querySelector<HTMLButtonElement>('.ui-dialog [aria-label="Chiudi"]')!.click());
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Effetti di Bob"]')!.click());
  expect(addButton()).toBeUndefined();
  await act(async () => root.unmount());
});

it("i giocatori vedono effetti e PF solo dei mostri che possono vedere o modificare", async () => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  const onChange = vi.fn();
  const onMonsterEffects = vi.fn();
  const state: TurnState = { round: 1, activeIndex: 0, entries: [
    { id: "pc", name: "Ada", initiative: 15, characterId: "ada" },
    { id: "gob", name: "Goblin", initiative: 10, characterId: "goblin", conditions: [{ id: "p", name: "Prone" }], hp: { current: 5, max: 7 }, ac: 13 },
    { id: "wolf", name: "Lupo", initiative: 8, characterId: "wolf", conditions: [{ id: "q", name: "Blinded" }], hp: { current: 9, max: 11 }, ac: 12 },
  ] };
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<TurnOrder state={state} canManage={false} images={{}} onNext={() => undefined} onPrevious={() => undefined} active={null}
    pcEffects={{ ada: [{ id: "x", name: "Poisoned", active: true, modifiers: [] }] }} canSeeMonster={(id) => id === "wolf"} canEditSheet={(id) => id === "wolf"} onChange={onChange} onMonsterEffects={onMonsterEffects}/>));
  expect([...host.querySelectorAll(".turn-name small")].map((node) => node.textContent)).toEqual(["Poisoned", "PF 9/11 · CA 12", "Blinded"]);
  expect(host.querySelector('[aria-label="Effetti di Ada"]')).not.toBeNull();
  expect(host.querySelector('[aria-label="Effetti di Lupo"]')).not.toBeNull();
  expect(host.querySelector('[aria-label="Effetti di Goblin"]')).toBeNull();
  // I PF si leggono ma non si cambiano.
  expect(host.querySelector('[aria-label="PF di Lupo"]')).toBeNull();
  // Chi può modificare il lupo ne gestisce gli effetti, anche senza permesso sui turni.
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Effetti di Lupo"]')!.click());
  await act(async () => document.querySelector<HTMLInputElement>('.ui-dialog .effect-row input[type="checkbox"]')!.click());
  expect(onChange).not.toHaveBeenCalled();
  expect(onMonsterEffects.mock.lastCall?.[0].entries[2].conditions).toMatchObject([{ name: "Blinded", active: false }]);
  await act(async () => document.querySelector<HTMLButtonElement>('.ui-dialog [aria-label="Chiudi"]')!.click());
  await act(async () => root.unmount());
});

it("auree: si creano, modificano ed eliminano nel popup, solo da chi può modificare la scheda", async () => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  const aura = { id: "a", name: "Aura of Protection", radius: 10, color: "#8b5cf6" };
  const state: TurnState = { round: 1, activeIndex: 0, entries: [
    { id: "pc", name: "Ada", initiative: 15, characterId: "ada", tokenId: "t1", auras: [aura] },
    { id: "other", name: "Bob", initiative: 12, characterId: "bob", tokenId: "t2", auras: [aura] },
  ] };
  const onChange = vi.fn();
  const onMonsterEffects = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(<TurnOrder state={state} canManage={false} images={{}} onChange={onChange} onMonsterEffects={onMonsterEffects} onNext={() => undefined} onPrevious={() => undefined} active={null}
    pcEffects={{ ada: [], bob: [] }} onPcEffects={() => undefined} canEditSheet={(id) => id === "ada"}/>));
  const click = (selector: string, text?: string) => act(async () => [...document.querySelectorAll<HTMLButtonElement>(selector)].find((button) => !text || button.textContent === text)!.click());
  const type = (label: string, value: string) => act(async () => { const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
  const saved = () => onMonsterEffects.mock.lastCall?.[0].entries[0].auras;

  await click('[aria-label="Effetti di Ada"]');
  await click(".ui-dialog button", "Aggiungi aura");
  await type("Nome aura", "Spirit Guardians");
  await type("Raggio aura", "15");
  await click('.ui-dialog [aria-label="Rosso"]');
  expect(document.querySelector('.ui-dialog [aria-label="Rosso"]')!.getAttribute("aria-pressed")).toBe("true");
  await click(".ui-dialog button", "Salva");
  expect(saved()).toEqual([aura, expect.objectContaining({ name: "Spirit Guardians", radius: 15, color: "#ef4444" })]);
  await click('[aria-label="Modifica Aura of Protection"]');
  // Senza raggio non c'è niente da disegnare.
  await type("Raggio aura", "");
  expect([...document.querySelectorAll<HTMLButtonElement>(".ui-dialog button")].find((button) => button.textContent === "Salva")!.disabled).toBe(true);
  await type("Raggio aura", "30");
  await click(".ui-dialog button", "Salva");
  expect(saved()).toEqual([{ ...aura, radius: 30 }]);
  // La spunta accende e spegne l'aura come per gli effetti; senza il campo è accesa.
  const toggle = () => document.querySelector<HTMLInputElement>(".aura-name input")!;
  expect(toggle().checked).toBe(true);
  await act(async () => toggle().click());
  expect(saved()).toEqual([{ ...aura, active: false }]);
  await click('[aria-label="Modifica Aura of Protection"]');
  await click(".ui-dialog button", "Elimina");
  expect(saved()).toEqual([]);
  expect(onChange).not.toHaveBeenCalled();

  await click('.ui-dialog [aria-label="Chiudi"]');
  await click('[aria-label="Effetti di Bob"]');
  expect(document.querySelector('[aria-label="Mostra in chat Aura of Protection"]')).not.toBeNull();
  expect(document.querySelector('[aria-label="Modifica Aura of Protection"]')).toBeNull();
  expect(document.querySelector<HTMLInputElement>(".aura-name input")!.disabled).toBe(true);
  await act(async () => root.unmount());
});

it("i giocatori non vedono le voci dei token nascosti, e cambiando un nome non le cancellano", async () => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
  const state: TurnState = { round: 1, activeIndex: 1, entries: [
    { id: "pc", name: "Ada", initiative: 15, characterId: "ada" },
    { id: "ambush", name: "Assassino", initiative: 12, tokenId: "t", hidden: true },
    { id: "gob", name: "Goblin", initiative: 8 },
  ] };
  const onChange = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const render = (gm: boolean, canManage: boolean) => act(async () => root.render(<TurnOrder state={state} canManage={canManage} showHidden={gm} images={{}} onChange={onChange} onNext={() => undefined} onPrevious={() => undefined} active={null}/>));

  await render(true, true);
  expect(host.querySelectorAll(".turn-row")).toHaveLength(3);
  expect(host.querySelector(".turn-row.current")?.textContent).toContain("Assassino");

  await render(false, false);
  expect(host.textContent).not.toContain("Assassino");
  expect(host.textContent).toContain("Partecipanti: 2");
  expect(host.querySelector(".turn-row.current")).toBeNull();
  expect(host.querySelector('[aria-label="Modifica Goblin"]')).toBeNull();

  await render(false, true);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Modifica Goblin"]')!.click());
  const name = document.querySelector<HTMLInputElement>('input[aria-label="Nome nel turn order"]')!;
  const save = () => document.querySelector<HTMLButtonElement>(".ui-dialog [data-save]")!;
  const type = (value: string) => act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, value); name.dispatchEvent(new Event("input", { bubbles: true })); });
  await type("  ");
  expect(save().disabled).toBe(true);
  await type(" Goblin zoppo ");
  await act(async () => save().click());
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...state, entries: [state.entries[0], state.entries[1], { ...state.entries[2], name: "Goblin zoppo" }] });
  expect(document.querySelector(".ui-dialog")).toBeNull();
  await act(async () => root.unmount());
});
