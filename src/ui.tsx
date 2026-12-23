import { useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

export function Button({ variant = "default", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "secondary" | "outline" | "ghost" | "destructive" }) {
  return <button className={`ui-button ui-button--${variant} ${className}`.trim()} {...props}/>;
}

export function Card({ className = "", ...props }: HTMLAttributes<HTMLElement>) { return <section className={`ui-card ${className}`.trim()} {...props}/>; }
export function Input({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) { return <input className={`ui-input ${className}`.trim()} {...props}/>; }
export function Select({ className = "", ...props }: SelectHTMLAttributes<HTMLSelectElement>) { return <select className={`ui-select ${className}`.trim()} {...props}/>; }
export function Textarea({ className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) { return <textarea className={`ui-textarea ${className}`.trim()} {...props}/>; }
export function Badge({ className = "", ...props }: HTMLAttributes<HTMLSpanElement>) { return <span className={`ui-badge ${className}`.trim()} {...props}/>; }
export function Alert({ tone = "info", className = "", ...props }: HTMLAttributes<HTMLDivElement> & { tone?: "info" | "danger" | "success" }) { return <div role="status" className={`ui-alert ui-alert--${tone} ${className}`.trim()} {...props}/>; }
export function Spinner() { return <span className="ui-spinner" aria-label="Caricamento"/>; }
// Righe grigie al posto di elenchi e form che si stanno caricando.
export function Skeleton({ rows = 3 }: { rows?: number }) { return <div className="ui-skeleton" role="status" aria-label="Caricamento">{Array.from({ length: rows }, (_, index) => <span key={index}/>)}</div>; }

// confirmClose: per i popup che salvano. Dopo una modifica (campo cambiato o pulsante premuto) ×, Esc e clic fuori chiedono cosa fare; "Annulla" no.
// "Salva e chiudi" preme il pulsante del popup con data-save. Senza quel pulsante la scelta non compare.
export function Dialog({ open, title, description, children, confirmClose = false, onClose }: { open: boolean; title: string; description?: string; children: ReactNode; confirmClose?: boolean; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null);
  const touched = useRef(false);
  const titleId = useId();
  const [asking, setAsking] = useState<{ save: HTMLButtonElement | null } | null>(null);
  if (!open && asking) setAsking(null);
  useEffect(() => { touched.current = false; }, [open]);
  const dismiss = useCallback(() => { if (confirmClose && touched.current) setAsking({ save: ref.current!.querySelector<HTMLButtonElement>("button[data-save]") }); else onClose(); }, [confirmClose, onClose]);
  // Con due popup aperti uno dentro l'altro, Esc chiude solo quello in cima.
  useEffect(() => { if (!open) return; const close = (event: KeyboardEvent) => { if (event.key === "Escape" && ref.current === [...document.querySelectorAll(".ui-dialog")].at(-1)) dismiss(); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [open, dismiss]);
  if (!open) return null;
  return <><div className="ui-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) dismiss(); }}><section ref={ref} onChange={() => { touched.current = true; }} onClick={(event) => { if ((event.target as Element).closest("button")) touched.current = true; }} className="ui-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}><header><div><h2 id={titleId}>{title}</h2>{description && <p>{description}</p>}</div><Button variant="ghost" aria-label="Chiudi" onClick={dismiss}>×</Button></header>{children}</section></div>
    {asking && <Dialog open title="Modifiche non salvate" description={asking.save ? "Vuoi salvarle prima di chiudere?" : "Se chiudi ora andranno perse."} onClose={() => setAsking(null)}><div className="dialog-question">
      <Button type="button" variant="secondary" autoFocus onClick={() => setAsking(null)}>Continua a modificare</Button>
      <Button type="button" variant="destructive" onClick={() => { setAsking(null); onClose(); }}>Chiudi senza salvare</Button>
      {asking.save && <Button type="button" disabled={asking.save.disabled} title={asking.save.disabled ? "Mancano dati obbligatori" : undefined} onClick={() => { setAsking(null); asking.save!.click(); }}>Salva e chiudi</Button>}
    </div></Dialog>}
  </>;
}
