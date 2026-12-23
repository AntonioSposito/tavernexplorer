import { useState } from "react";
import { AuraList } from "./AuraList";
import { asEffect, effectLabel, effectsTotal, isEffectOn } from "./effects";
import { EffectList } from "./EffectsEditor";
import { EditIcon } from "./icons";
import { replaceTurnEntries, setTurnInitiative, visibleTurns } from "./turns";
import type { ActionEntry, CharacterEffect, CharacterSheet, RollCard, TurnEntry, TurnState } from "./types";
import { Button, Dialog, Input } from "./ui";


// Effetti e auree della voce. Effetti: per un PG quelli della sua scheda, per mostri e NPC quelli del singolo token.
// Li gestisce il GM e chi può modificare la scheda del PG o del mostro.
function ConditionEditor({ entry, state, gm, onChange, pcEffects, onPcEffects, onShareEffect, canEditSheet }: { entry: TurnEntry; state: TurnState; gm: boolean; onChange: (state: TurnState) => void } & EffectProps) {
  const sheetEffects = entry.characterId ? pcEffects?.[entry.characterId] : undefined;
  const effects = sheetEffects ?? (entry.conditions ?? []).map(asEffect);
  const update = (change: (effects: CharacterEffect[]) => CharacterEffect[]) => {
    if (sheetEffects && entry.characterId) onPcEffects?.(entry.characterId, change);
    else onChange({ ...state, entries: state.entries.map((item) => item.id === entry.id ? { ...item, conditions: change((item.conditions ?? []).map(asEffect)) } : item) });
  };
  const editable = gm || (!!entry.characterId && !!canEditSheet?.(entry.characterId));
  const share = (item: ActionEntry, card: RollCard) => onShareEffect?.(entry, item, card);
  return <>
    <div className="turn-effects"><EffectList effects={effects} editable={editable} round={state.round} onChange={update} onShare={share}/></div>
    {/* Le auree stanno nella voce anche per i PG: senza token non c'è dove disegnarle. */}
    {entry.tokenId && <div className="turn-effects"><h3>Auree</h3><AuraList auras={entry.auras ?? []} editable={editable} onShare={share} onChange={(auras) => onChange({ ...state, entries: state.entries.map((item) => item.id === entry.id ? { ...item, auras } : item) })}/></div>}
  </>;
}

interface EffectProps {
  // Effetti delle schede dei PG (per id scheda) e loro modifica; i mostri li hanno nella voce dei turni.
  pcEffects?: Record<string, CharacterEffect[]>;
  onPcEffects?: (characterId: string, update: (effects: CharacterEffect[]) => CharacterEffect[]) => void;
  onShareEffect?: (entry: TurnEntry, item: ActionEntry, card: RollCard) => void;
  // Gli effetti di PG e mostri li gestisce chi può modificarne la scheda, anche senza il permesso sui turni.
  canEditSheet?: (characterId: string) => boolean;
  // Salva gli effetti di mostri e NPC, e le auree, senza il controllo del permesso sui turni (di base onChange).
  onMonsterEffects?: (state: TurnState) => void;
}

interface TurnOrderProps extends EffectProps {
  state: TurnState;
  canManage: boolean;
  // Voci dei token nascosti sulla mappa: solo il GM.
  showHidden?: boolean;
  images: Record<string, string>;
  onChange: (state: TurnState) => void;
  onNext: () => void;
  onPrevious: () => void;
  onFocusToken?: (tokenId: string) => void;
  active: CharacterSheet | null;
  // Assente fuori da Owlbear: non c'è un token selezionato.
  onAttach?: () => void;
  onOpenForPlayers?: () => void;
  // PF e CA nel turn order: solo il GM. Mostri e NPC li hanno nella voce, i PG nella scheda (pcStats per id scheda).
  showStats?: boolean;
  pcStats?: Record<string, { current: number; max: number; temp: number; ac: number }>;
  // Effetti e PF di mostri e NPC: il GM li vede tutti, i giocatori solo dei mostri che possono vedere o modificare.
  showMonsterEffects?: boolean;
  canSeeMonster?: (characterId: string) => boolean;
  onPcHp?: (characterId: string, current: number) => void;
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("");
}

export function TurnOrder({ state, canManage, showHidden = false, images, onChange, onNext, onPrevious, onFocusToken, active, onAttach, onOpenForPlayers, showStats = false, pcStats = {}, onPcHp, showMonsterEffects = false, canSeeMonster, onMonsterEffects, pcEffects, onPcEffects, onShareEffect, canEditSheet }: TurnOrderProps) {
  const [editing, setEditing] = useState(false);
  const [effectsId, setEffectsId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const shownEntries = visibleTurns(state, showHidden);
  const activeId = state.entries[state.activeIndex]?.id;
  const effectsEntry = shownEntries.find((entry) => entry.id === effectsId);
  const setHp = (entry: TurnEntry, current: number) => onChange({ ...state, entries: state.entries.map((item) => item.id === entry.id && item.hp ? { ...item, hp: { ...item.hp, current: Math.max(0, current) } } : item) });
  const remove = (entry: TurnEntry) => onChange(replaceTurnEntries(state, state.entries.filter((item) => item.id !== entry.id)));
  return <div className="turn-tracker">
    <header className="turn-tracker-head"><span>Round {state.round}</span><span>Partecipanti: {shownEntries.length}</span></header>
    <section className="turn-rows">
      {shownEntries.length === 0 && <p className="turn-empty">Nessun partecipante. Seleziona un token sulla mappa e collegalo a una scheda.</p>}
      {shownEntries.map((entry) => { const current = entry.id === activeId; const seesMonster = showMonsterEffects || !!(entry.characterId && canSeeMonster?.(entry.characterId)); const effectsShown = seesMonster || !!(entry.characterId && pcEffects?.[entry.characterId]); const stats = entry.hp ? { ...entry.hp, temp: 0, ac: entry.ac == null ? undefined : entry.ac + effectsTotal(entry.conditions, "ac") } : entry.characterId ? pcStats[entry.characterId] : undefined; return <article className={`turn-row ${current ? "current" : ""}`} key={entry.id} aria-current={current ? "true" : undefined}>
        <div className="turn-row-main">
          <span className="turn-avatar">
            {images[entry.id] ? <img src={images[entry.id]} alt="" loading="lazy"/> : <span>{initials(entry.name)}</span>}
            {canManage && <button className="turn-remove" aria-label={`Rimuovi ${entry.name}`} title="Rimuovi dal turn order" onClick={() => remove(entry)}><span/></button>}
          </span>
          <div className="turn-name">
            <div className="turn-name-line">{entry.tokenId && onFocusToken ? <button title="Evidenzia sulla mappa" onClick={() => { if (entry.tokenId) onFocusToken(entry.tokenId); }}>{entry.name}</button> : <strong>{entry.name}</strong>}{canManage && <button className="turn-rename" aria-label={`Modifica ${entry.name}`} title="Modifica" onClick={() => setRenaming({ id: entry.id, name: entry.name })}><EditIcon/></button>}</div>
            {/* Il GM cambia i PF dalla riga, senza aprire ⚙: per i PG si aggiorna la scheda. Il numero comprende i
                PF temporanei; scrivendo un totale più basso si consumano prima quelli. */}
            {(showStats || (seesMonster && entry.hp)) && stats && <small className="turn-stats">PF {showStats && canManage ? <input aria-label={`PF di ${entry.name}`} title="PF attuali + temporanei" type="number" min="0" value={stats.current + stats.temp} onChange={(event) => { const value = Math.max(0, Math.trunc(Number(event.target.value)) || 0); if (entry.hp) setHp(entry, value); else if (entry.characterId) onPcHp?.(entry.characterId, value); }}/> : stats.current + stats.temp}/{stats.max}{stats.temp > 0 && ` (${stats.temp} temp.)`}{stats.ac != null && ` · CA ${stats.ac}`}</small>}
            {effectsShown && (() => { const shown = ((entry.characterId && pcEffects?.[entry.characterId]) || entry.conditions || []).filter(isEffectOn); return shown.length > 0 && <small>{shown.map(effectLabel).join(" · ")}</small>; })()}
          </div>
          {canManage ? <input className="turn-initiative-input" aria-label={`Iniziativa di ${entry.name}`} type="number" value={entry.initiative} onChange={(event) => onChange(setTurnInitiative(state, entry.id, Number(event.target.value) || 0))}/> : <strong className="turn-initiative">{entry.initiative}</strong>}
          {effectsShown && <button className="turn-effects-open" aria-label={`Effetti di ${entry.name}`} title="Effetti, condizioni e auree" onClick={() => setEffectsId(entry.id)}>Effetti</button>}
        </div>
      </article>; })}
    </section>
    <Dialog open={!!effectsEntry} title={effectsEntry?.name ?? ""} description="Effetti, condizioni e auree" onClose={() => setEffectsId(null)}>{effectsEntry && <div className="action-form"><ConditionEditor entry={effectsEntry} state={state} gm={showMonsterEffects} onChange={onMonsterEffects ?? onChange} pcEffects={pcEffects} onPcEffects={onPcEffects} onShareEffect={onShareEffect} canEditSheet={canEditSheet}/></div>}</Dialog>
    <Dialog confirmClose open={renaming !== null} title="Modifica nome" description="Cambia solo nel turn order: scheda e token restano come sono." onClose={() => setRenaming(null)}>{renaming && <form className="action-form" onSubmit={(event) => { event.preventDefault(); onChange({ ...state, entries: state.entries.map((item) => item.id === renaming.id ? { ...item, name: renaming.name.trim() } : item) }); setRenaming(null); }}>
      <label><span>Nome</span><Input aria-label="Nome nel turn order" value={renaming.name} maxLength={80} autoFocus onChange={(event) => setRenaming({ ...renaming, name: event.target.value })}/></label>
      <div className="action-form-buttons"><Button type="button" variant="secondary" onClick={() => setRenaming(null)}>Annulla</Button><Button type="submit" data-save disabled={!renaming.name.trim()}>Salva</Button></div>
    </form>}</Dialog>
    {editing && canManage && <div className="turn-tools">
      {onOpenForPlayers && <button onClick={onOpenForPlayers}>Apri il turn order ai giocatori ↗</button>}
      {onAttach && <button onClick={onAttach} disabled={!active}>Collega scheda e token selezionato</button>}
      <button aria-pressed={!state.hideTokenStats} onClick={() => onChange({ ...state, hideTokenStats: !state.hideTokenStats })}>{state.hideTokenStats ? "Mostra barre vita e CA" : "Nascondi barre vita e CA"}</button>
      {state.entries.length > 0 && <button className="turn-clear" onClick={() => onChange({ ...state, round: 1, activeIndex: 0, entries: [] })}>Svuota ordine</button>}
    </div>}
    <footer className="turn-footer">
      <button className="turn-step" onClick={onPrevious} disabled={!canManage || !state.entries.length || (state.round === 1 && state.activeIndex === 0)} aria-label="Turno precedente">←</button>
      <button className={`turn-settings ${editing ? "active" : ""}`} onClick={() => setEditing((value) => !value)} aria-pressed={editing} aria-label="Opzioni turn order" title="Opzioni turn order">⚙</button>
      <button className="turn-step primary-step" onClick={onNext} disabled={!canManage || !state.entries.length} aria-label="Turno successivo">→</button>
    </footer>
  </div>;
}
