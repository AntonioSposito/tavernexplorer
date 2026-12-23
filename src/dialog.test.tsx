// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Dialog } from "./ui";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => { document.body.innerHTML = ""; vi.restoreAllMocks(); });

const setup = async (confirmClose: boolean) => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const onClose = vi.fn();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const render = (open: boolean) => act(async () => root.render(<Dialog open={open} confirmClose={confirmClose} title="T" onClose={onClose}><input defaultValue=""/><button>Scegli immagine</button><button onClick={onClose}>Annulla</button></Dialog>));
  await render(true);
  const press = (selector: string) => act(async () => document.querySelector<HTMLElement>(selector)!.click());
  const type = () => act(async () => { const input = document.querySelector("input")!; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "x"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  return { onClose, confirm, render, press, type };
};
const CLOSE = '[aria-label="Chiudi"]';

it("senza modifiche × chiude subito, anche dopo aver riaperto il popup", async () => {
  const { onClose, confirm, render, press, type } = await setup(true);
  await press(CLOSE);
  expect(onClose).toHaveBeenCalledTimes(1);
  await type();
  await render(false);
  await render(true);
  await press(CLOSE);
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(confirm).not.toHaveBeenCalled();
});

it("dopo una modifica ×, Esc e clic fuori chiedono conferma; Annulla no", async () => {
  const { onClose, confirm, press, type } = await setup(true);
  await type();
  await press(CLOSE);
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  await act(async () => document.querySelector(".ui-dialog-backdrop")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  expect(confirm).toHaveBeenCalledTimes(3);
  expect(onClose).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await press(CLOSE);
  expect(onClose).toHaveBeenCalledTimes(1);
  await press(".ui-dialog > button:last-of-type");
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(confirm).toHaveBeenCalledTimes(4);
});

it("anche un pulsante del popup conta come modifica (es. l'immagine token)", async () => {
  const { onClose, confirm, press } = await setup(true);
  await press("input + button");
  await press(CLOSE);
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});

it("i popup che non salvano si chiudono senza domande", async () => {
  const { onClose, confirm, press, type } = await setup(false);
  await type();
  await press(CLOSE);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(confirm).not.toHaveBeenCalled();
});
