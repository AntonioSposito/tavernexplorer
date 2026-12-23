import OBR from "@owlbear-rodeo/sdk";
import { pickOwlbearImage } from "./obr";
import { Button } from "./ui";

// Immagine token di PG e mostri, scelta dalle immagini Owlbear.
export function TokenImagePicker({ name, image, onChange }: { name: string; image?: string; onChange: (image: string | undefined) => void }) {
  return <div className="avatar-picker">{image && <img src={image} alt="" referrerPolicy="no-referrer"/>}<Button type="button" variant="outline" onClick={() => { void pickOwlbearImage(name).then((url) => { if (url) onChange(url); }).catch((error: unknown) => { const message = error instanceof Error ? error.message : "Immagine non scelta"; if (OBR.isAvailable) void OBR.notification.show(message, "ERROR"); else window.alert(message); }); }}>{image ? "Cambia immagine token" : "Scegli immagine token"}</Button>{image && <Button type="button" variant="ghost" onClick={() => onChange(undefined)}>Rimuovi immagine</Button>}</div>;
}
