import { haMetadati, togliMetadati } from '../nucleo/immagini.ts';
/** Ridisegna la foto: ridotta, dritta e senza metadati (posizione GPS compresa). */
export async function prepara(f: Blob, lato = 1600): Promise<Blob> {
  let img: ImageBitmap | HTMLImageElement; const u = URL.createObjectURL(f);
  try {
    img = await createImageBitmap(f, { imageOrientation: 'from-image' }).catch(() => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Formato non leggibile: usa una foto JPEG o PNG')); i.src = u; }));
    const k = Math.min(1, lato / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.86)); if (!b) throw new Error('Foto non convertibile');
    const x = new Uint8Array(await b.arrayBuffer()); return haMetadati(x) ? new Blob([togliMetadati(x) as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }) : b;
  } finally { URL.revokeObjectURL(u); }
}
