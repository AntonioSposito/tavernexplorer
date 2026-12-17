import { useEffect, useState } from "react";
import { Dialog, Input, Skeleton } from "./ui";

// Righe disegnate: con migliaia di oggetti il popup rallenta. La ricerca vale su tutti.
const SHOWN = 100;

// Ricerca in un elenco lungo (manuali e oggetti 5e.tools).
export function CatalogDialog({ open, title, description, items, selectedId, onSelect, onClose, loading = false }: { loading?: boolean; open: boolean; title: string; description: string; items: Array<{ id: string; label: string; detail: string }>; selectedId: string; onSelect: (id: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  useEffect(() => { if (open) setQuery(""); }, [open]);
  const search = query.trim().toLocaleLowerCase();
  const found = items.filter((item) => `${item.label} ${item.detail}`.toLocaleLowerCase().includes(search));
  // Prima il nome cercato ("Longsword"), poi quelli che cominciano così, poi gli altri ("+1 Longsword").
  const rank = (label: string) => label === search ? 0 : label.startsWith(search) ? 1 : 2;
  const visible = (search ? found.sort((a, b) => rank(a.label.toLocaleLowerCase()) - rank(b.label.toLocaleLowerCase())) : found).slice(0, SHOWN);
  return <Dialog open={open} title={title} description={description} onClose={onClose}><div className="catalog-search"><Input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Digita per cercare…" aria-label="Cerca nel catalogo"/></div><div className="catalog-list">{visible.map((item) => <button className={`catalog-option ${item.id === selectedId ? "active" : ""}`} key={item.id} onClick={() => onSelect(item.id)}><strong>{item.label}</strong><small>{item.detail}</small></button>)}{loading ? <Skeleton rows={6}/> : visible.length === 0 && <div className="catalog-empty">Nessun risultato</div>}{found.length > SHOWN && <div className="catalog-empty">Primi {SHOWN} di {found.length}: scrivi per restringere.</div>}</div></Dialog>;
}
