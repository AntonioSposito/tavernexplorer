// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Dialog } from "./ui";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => { document.body.innerHTML = ""; });

const setup = async ({ confirmClose = true, save = true, disabled = false } = {}) => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const onClose = vi.fn();
  const onSave = vi.fn();
  const render = (open: boolean) => act(async () => root.render(<Dialog open={open} confirmClose={confirmClose} title="T" onClose={onClose}><form onSubmit={(event) => { event.preventDefault(); onSave(); }}>
    <input defaultValue=""/><button type="button">Scegli immagine</button><button type="button" onClick={onClose}>Annulla</button><button type="submit" data-save={save || undefined} disabled={disabled}>Salva</button>
  </form></Dialog>));
  await render(true);
  const button = (label: string) => [...document.querySelectorAll("button")].find((item) => (item.getAttribute("aria-label") ?? item.textContent) === label);
  const press = (label: string) => act(async () => button(label)!.click());
  const type = () => act(async () => { const input = document.querySelector("input")!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "x"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  const escape = () => act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  const asking = () => !!button("Chiudi senza salvare");
  return { onClose, onSave, render, button, press, type, escape, asking };
};

it("senza modifiche × chiude subito, anche dopo aver riaperto il popup", async () => {
  const { onClose, render, press, type, asking } = await setup();
  await press("Chiudi");
  expect(onClose).toHaveBeenCalledTimes(1);
  await type();
  await press("Chiudi");
  expect(asking()).toBe(true);
  // Chiuso da fuori con la domanda aperta: riaprendo non c'è più.
  await render(false);
  await render(true);
  expect(asking()).toBe(false);
  await press("Chiudi");
  expect(onClose).toHaveBeenCalledTimes(2);
});

it("dopo una modifica ×, Esc e clic fuori chiedono cosa fare; Annulla no", async () => {
  const { onClose, onSave, press, type, escape, asking } = await setup();
  await type();
  await press("Chiudi");
  expect(asking()).toBe(true);
  await press("Continua a modificare");
  expect(asking()).toBe(false);
  await act(async () => document.querySelector(".ui-dialog-backdrop")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  expect(asking()).toBe(true);
  // Esc sulla domanda torna al popup, senza chiuderlo.
  await escape();
  expect(asking()).toBe(false);
  await escape();
  expect(asking()).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
  await press("Chiudi senza salvare");
  expect(onClose).toHaveBeenCalledTimes(1);
  await press("Annulla");
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(asking()).toBe(false);
  expect(onSave).not.toHaveBeenCalled();
});

it("Salva e chiudi usa il salvataggio del popup, e non si preme se Salva è disattivato", async () => {
  const ok = await setup();
  await ok.press("Scegli immagine"); // Anche un pulsante conta come modifica.
  await ok.press("Chiudi");
  await ok.press("Salva e chiudi");
  expect(ok.onSave).toHaveBeenCalledTimes(1);
  expect(ok.onClose).not.toHaveBeenCalled(); // Chiude il salvataggio, come premendo Salva.
  document.body.innerHTML = "";
  const missing = await setup({ disabled: true });
  await missing.type();
  await missing.press("Chiudi");
  expect(missing.button("Salva e chiudi")!.disabled).toBe(true);
});

it("senza data-save la scelta Salva e chiudi non c'è; i popup che non salvano non chiedono", async () => {
  const action = await setup({ save: false });
  await action.type();
  await action.press("Chiudi");
  expect(action.asking()).toBe(true);
  expect(action.button("Salva e chiudi")).toBeUndefined();
  document.body.innerHTML = "";
  const search = await setup({ confirmClose: false });
  await search.type();
  await search.press("Chiudi");
  expect(search.onClose).toHaveBeenCalledTimes(1);
});
