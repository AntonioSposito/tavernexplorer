import { useEffect, useState } from "react";
import { weaponFromName } from "./attackReach";

// Icone di game-icons.net in public/icons (CC BY 3.0, crediti in public/icons/CREDITS.md): incantesimi, zaino e card in chat.
// shortcut: solo nomi inglesi e icone parziali, task TE-51 in .boardown/.
type IconIndex = Record<string, Array<{ name: string; file: string }>>;
const norm = (name: string) => name.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim();
let icons: Promise<Map<string, string>> | null = null;
const loadIcons = () => icons ??= fetch("/icons/icons.json")
  .then((response) => response.json() as Promise<IconIndex>)
  .then((index) => new Map(Object.values(index).flat().map((icon) => [norm(icon.name), `/icons/${icon.file}`])))
  .catch(() => new Map<string, string>());

// Armature e munizioni di base → nome nell'indice, i nomi più lunghi prima ("Half Plate Armor" contiene "Plate Armor").
const GEAR: Record<string, string> = {
  "Studded Leather Armor": "Studded Leather Armor", "Half Plate Armor": "Half-Plate Armor", "Leather Armor": "Leather Armor", "Padded Armor": "Padded Armor",
  "Splint Armor": "Splint Armor", "Plate Armor": "Plate Armor", "Hide Armor": "Hide Armor", "Breastplate": "Breastplate", "Chain Shirt": "Chain Shirt",
  "Chain Mail": "Chain Mail", "Scale Mail": "Scale Mail", "Ring Mail": "Ring Mail",
  "Firearm Bullet": "Bullets, Firearm", "Sling Bullet": "Bullets, Sling", "Arrow": "Arrows", "Bolt": "Bolts", "Needle": "Needles",
};
// "Silvered Longsword", "Greataxe (silvered)", "Plate Armor of Fire Resistance": l'oggetto di base.
const baseName = (name: string) => weaponFromName(name) ?? GEAR[Object.keys(GEAR).find((gear) => new RegExp(`\\b${gear}\\b`, "i").test(name)) ?? ""] ?? "";

// Icona per nome inglese (come nel catalogo 5e.tools); senza, quella dell'arma o dell'armatura di base. Altrimenti non mostra niente.
export function EntryIcon({ name }: { name: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let alive = true;
    void loadIcons().then((map) => { if (alive) setSrc(map.get(norm(name)) ?? map.get(norm(name.replace(/^\+\d+\s+/, ""))) ?? map.get(norm(baseName(name)))); });
    return () => { alive = false; };
  }, [name]);
  return src ? <img className="entry-icon" src={src} alt="" width={28} height={28} loading="lazy"/> : null;
}
