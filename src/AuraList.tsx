import { useState } from "react";
import { ChatIcon, EditIcon } from "./icons";
import type { ActionEntry, RollCard, TokenAura } from "./types";
import { Button, Dialog, Input } from "./ui";

// Colori pronti, distinguibili tra loro sulla mappa; il primo è quello delle auree nuove.
const AURA_COLORS: [string, string][] = [["#8b5cf6", "Viola"], ["#3b82f6", "Blu"], ["#22d3ee", "Azzurro"], ["#22c55e", "Verde"], ["#facc15", "Giallo"], ["#f97316", "Arancione"], ["#ef4444", "Rosso"], ["#ec4899", "Rosa"], ["#ffffff", "Bianco"], ["#111827", "Nero"]];

// Auree circolari di un token del turn order: le disegna tokenStatus sulla mappa di ogni partecipante.
export function AuraList({ auras, editable, onChange, onShare }: { auras: TokenAura[]; editable: boolean; onChange: (auras: TokenAura[]) => void; onShare: (entry: ActionEntry, card: RollCard) => void }) {
  // Copia modificata nel popup; isNew finché non viene salvata la prima volta.
  const [draft, setDraft] = useState<{ aura: TokenAura; isNew: boolean } | null>(null);
  const edit = (change: Partial<TokenAura>) => setDraft((current) => current && { ...current, aura: { ...current.aura, ...change } });
  const save = () => {
    if (!draft) return;
    const aura = { ...draft.aura, name: draft.aura.name.trim() || "Aura" };
    onChange(draft.isNew ? [...auras, aura] : auras.map((item) => item.id === aura.id ? aura : item));
    setDraft(null);
  };
  return <>
    {editable && <Button onClick={() => setDraft({ aura: { id: crypto.randomUUID(), name: "", radius: 10, color: AURA_COLORS[0][0] }, isNew: true })}>Aggiungi aura</Button>}
    {auras.length === 0 && <small className="effect-note">Nessuna aura.</small>}
    {auras.map((aura) => <div className="effect-card effect-row" key={aura.id}>
      <label className="aura-name"><input type="checkbox" checked={aura.active !== false} disabled={!editable} onChange={(event) => onChange(auras.map((item) => item.id === aura.id ? { ...item, active: event.target.checked } : item))}/> <i style={{ background: aura.color }}/><strong>{aura.name}</strong></label>
      <small>{aura.radius} ft</small>
      <span className="entry-icons">
        <button aria-label={`Mostra in chat ${aura.name}`} title="Mostra in chat" onClick={() => onShare({ id: aura.id, name: aura.name }, { name: aura.name, subtitle: "Aura", rolls: [], stats: [{ label: "Raggio", value: `${aura.radius} ft` }] })}><ChatIcon/></button>
        {editable && <button aria-label={`Modifica ${aura.name}`} title="Modifica" onClick={() => setDraft({ aura, isNew: false })}><EditIcon/></button>}
      </span>
    </div>)}
    <Dialog confirmClose open={draft !== null} title={draft?.isNew ? "Nuova aura" : "Modifica aura"} onClose={() => setDraft(null)}>{draft && <div className="action-form">
      <label><span>Nome</span><Input aria-label="Nome aura" value={draft.aura.name} autoFocus placeholder="Aura of Protection, Spirit Guardians…" onChange={(event) => edit({ name: event.target.value })}/></label>
      <label><span>Raggio in ft, dal bordo del token</span><Input aria-label="Raggio aura" type="number" min="1" step="5" value={draft.aura.radius || ""} onChange={(event) => edit({ radius: Math.max(0, Number(event.target.value) || 0) })}/></label>
      <div className="form-field"><span>Colore</span><div className="aura-colors">
        {AURA_COLORS.map(([color, name]) => <button key={color} type="button" aria-label={name} title={name} aria-pressed={draft.aura.color === color} style={{ background: color }} onClick={() => edit({ color })}/>)}
        <Input aria-label="Altro colore" title="Altro colore" className="aura-color" type="color" value={draft.aura.color} onChange={(event) => edit({ color: event.target.value })}/>
      </div></div>
      <div className="action-form-buttons">{!draft.isNew && <Button type="button" variant="destructive" onClick={() => { onChange(auras.filter((item) => item.id !== draft.aura.id)); setDraft(null); }}>Elimina</Button>}<Button type="button" variant="secondary" onClick={() => setDraft(null)}>Annulla</Button><Button type="button" data-save disabled={!draft.aura.radius} onClick={save}>Salva</Button></div>
    </div>}</Dialog>
  </>;
}
