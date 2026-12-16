import { EXTENSION_ID } from "./constants";

// Con lo zoom del browser screenX/Y contano pixel di schermo, le finestre invece pixel della pagina. Il browser non dice
// il rapporto: si misura dal mouse che passa sulla finestra ferma. Resta salvato, così una finestra appena aperta lo trova già.
const KEY = `${EXTENSION_ID}/screen-scale`;
type ScreenScale = { ratio: number; distance: number; pixelRatio: number };

function saved(): ScreenScale | null {
  // Zoom cambiato: cambia anche devicePixelRatio e la misura non vale più.
  try { const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as ScreenScale | null; return value?.pixelRatio === window.devicePixelRatio ? value : null; } catch { return null; }
}

export const screenScale = (): number => saved()?.ratio ?? 1;

export function trackScreenScale(): () => void {
  let from: { screenX: number; screenY: number; clientX: number; clientY: number } | null = null;
  let pressedAt = -Infinity;
  const track = (event: PointerEvent) => {
    // Durante un trascinamento, e finché non si assesta, la finestra si muove e la misura sarebbe falsa.
    if (event.buttons) { from = null; pressedAt = event.timeStamp; return; }
    if (event.timeStamp - pressedAt < 300) return;
    from ??= { screenX: event.screenX, screenY: event.screenY, clientX: event.clientX, clientY: event.clientY };
    const distance = Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY);
    // I tratti corti risentono dell'arrotondamento: più è lungo, più è preciso. Da 200 px in poi basta e si rimisura sempre.
    if (distance < Math.max(40, Math.min(saved()?.distance ?? 0, 200))) return;
    const ratio = Math.hypot(event.screenX - from.screenX, event.screenY - from.screenY) / distance;
    try { localStorage.setItem(KEY, JSON.stringify({ ratio, distance, pixelRatio: window.devicePixelRatio } satisfies ScreenScale)); } catch { /* storage non disponibile */ }
    if (distance >= 200) from = null;
  };
  window.addEventListener("pointermove", track);
  return () => window.removeEventListener("pointermove", track);
}
