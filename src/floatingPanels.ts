import OBR from "@owlbear-rodeo/sdk";
import { EXTENSION_ID } from "./constants";
import type { AppTab, SheetTab } from "./types";

const OPEN_PANEL_CHANNEL = `${EXTENSION_ID}/open-panel`;
const RAISE_PANEL_CHANNEL = `${EXTENSION_ID}/raise-panel`;

export function getFloatingPanelPosition(view: AppTab): { left: number; top: number } {
  try { const saved = localStorage.getItem(`${EXTENSION_ID}/${view}-position`); if (saved) return JSON.parse(saved) as { left: number; top: number }; } catch { /* posizione di default */ }
  return { left: 24, top: 100 };
}

export type PanelSize = { width: number; height: number };

export function getFloatingPanelSize(view: AppTab): PanelSize {
  try { const saved = localStorage.getItem(`${EXTENSION_ID}/${view}-size`); if (saved) return JSON.parse(saved) as PanelSize; } catch { /* dimensioni di default */ }
  return view === "messages" ? { width: 400, height: 620 } : view === "turns" ? { width: 340, height: 500 } : { width: 480, height: 640 };
}

export async function resizeFloatingPanel(view: AppTab, size: PanelSize, persist = false): Promise<void> {
  if (!OBR.isAvailable) return;
  if (persist) try { localStorage.setItem(`${EXTENSION_ID}/${view}-size`, JSON.stringify(size)); } catch { /* storage non disponibile */ }
  await Promise.all([OBR.popover.setWidth(`${EXTENSION_ID}/${view}-panel`, size.width), OBR.popover.setHeight(`${EXTENSION_ID}/${view}-panel`, size.height)]);
}

export async function getScreenSize(): Promise<[number, number]> {
  return OBR.isAvailable ? Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]) : [window.innerWidth, window.innerHeight];
}

// L'URL resta fisso: riaprire con la stessa pagina sposta il popover senza ricaricarlo.
// token: aperto da "Apri scheda" sul token, la finestra mostra la scheda collegata (chi la sposta lo ripassa).
// size: dimensioni attuali (es. finestra ridotta), altrimenti quelle salvate.
// screen: chi trascina lo legge una volta sola, chiederlo a ogni movimento fa restare la finestra indietro rispetto al mouse.
export async function openFloatingPanel(view: AppTab, position?: { left: number; top: number }, token?: string, size?: PanelSize, screen = getScreenSize()): Promise<void> {
  if (!OBR.isAvailable) return;
  const panelSize = size ?? getFloatingPanelSize(view);
  // Owlbear tiene il popover dentro lo schermo: se la posizione salvata lo fa uscire, la finestra si vede più in alto
  // ma il trascinamento riparte da quella salvata e sembra ancorata al bordo. Si salva quindi quella visibile.
  const [screenWidth, screenHeight] = await screen;
  const wanted = position ?? getFloatingPanelPosition(view);
  const anchorPosition = { left: Math.max(0, Math.min(wanted.left, screenWidth - panelSize.width)), top: Math.max(0, Math.min(wanted.top, screenHeight - panelSize.height)) };
  try { localStorage.setItem(`${EXTENSION_ID}/${view}-position`, JSON.stringify(anchorPosition)); } catch { /* storage non disponibile */ }
  await OBR.popover.open({ id: `${EXTENSION_ID}/${view}-panel`, url: `/?view=${view}${token ? `&token=${encodeURIComponent(token)}` : ""}`, ...panelSize, anchorReference: "POSITION", anchorPosition, anchorOrigin: { horizontal: "LEFT", vertical: "TOP" }, transformOrigin: { horizontal: "LEFT", vertical: "TOP" }, disableClickAway: true, marginThreshold: 0 });
}

// Owlbear impila le finestre in ordine di apertura: per portarne una davanti va chiusa e riaperta. Lo fa il background,
// perché la finestra chiudendosi si spegne. Quello che mostrava passa da sessionStorage e lo riprende con getRaisedState.
export type RaisedState = { tab: AppTab; activeId: string | null; sheetTab: SheetTab; selectedMonsterId: string | null; draft: string };
const raisedKey = (view: AppTab) => `${EXTENSION_ID}/${view}-raised`;

export async function raiseFloatingPanel(view: AppTab, token: string | undefined, size: PanelSize, state: RaisedState): Promise<void> {
  sessionStorage.setItem(raisedKey(view), JSON.stringify(state));
  await OBR.broadcast.sendMessage(RAISE_PANEL_CHANNEL, { view, token, size }, { destination: "LOCAL" });
}

export function getRaisedState(view: AppTab): RaisedState | null {
  try { return JSON.parse(sessionStorage.getItem(raisedKey(view)) ?? "null") as RaisedState | null; } catch { return null; }
}

export function clearRaisedState(view: AppTab): void {
  try { sessionStorage.removeItem(raisedKey(view)); } catch { /* storage non disponibile */ }
}

// Nel background.
export function setupPanelRaising(): () => void {
  return OBR.broadcast.onMessage(RAISE_PANEL_CHANNEL, (event) => {
    const { view, token, size } = event.data as { view: AppTab; token?: string; size: PanelSize };
    void OBR.popover.close(`${EXTENSION_ID}/${view}-panel`).then(() => openFloatingPanel(view, undefined, token, size)).catch(() => undefined);
  });
}

// Il GM chiede a tutti gli altri partecipanti di aprire un pannello (es. il turn order a inizio combattimento).
export async function openPanelForPlayers(view: AppTab): Promise<void> {
  if (!OBR.isAvailable) return;
  if (await OBR.player.getRole() !== "GM") throw new Error("Solo il GM può aprire i pannelli dei giocatori");
  await OBR.broadcast.sendMessage(OPEN_PANEL_CHANNEL, { view }, { destination: "REMOTE" });
}

// Nel background: apre il pannello richiesto solo se il mittente è davvero il GM.
export function setupRemotePanelOpening(): () => void {
  return OBR.broadcast.onMessage(OPEN_PANEL_CHANNEL, (event) => {
    const view = (event.data as { view?: AppTab } | undefined)?.view;
    if (!view) return;
    void OBR.party.getPlayers().then((players) => {
      if (players.find((player) => player.connectionId === event.connectionId)?.role === "GM") return openFloatingPanel(view);
    }).catch(() => undefined);
  });
}
