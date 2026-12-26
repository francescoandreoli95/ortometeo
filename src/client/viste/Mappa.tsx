import { useEffect, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { mediaGps, type Fissaggio } from '../../nucleo/terreno.ts';
import { S } from '../stato.ts';
import { brindisi, Icona, Nota, Numero } from '../ui.tsx';
export interface Posizione { lat: number; lon: number; precisione: number | null; altitudine?: number | null; erroreQuota?: number | null }
/** Punto confermato dall'utente. Non segue mai il telefono: il GPS si usa solo quando lo chiede. */
export function Mappa({ v, su }: { v: Posizione; su: (p: Posizione) => void }) {
  const r = useRef<HTMLDivElement>(null), m = useRef<{ map: L.Map; mk: L.Marker } | null>(null), cb = useRef(su), [gps, sg] = useState(''); cb.current = su;
  useEffect(() => {
    if (S.anteprima || !r.current) return; const map = L.map(r.current, { attributionControl: true, zoomControl: false }).setView([v.lat, v.lon], 14); L.control.zoom({ zoomInTitle: 'Ingrandisci', zoomOutTitle: 'Riduci' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map); map.attributionControl.setPrefix(false);
    const mk = L.marker([v.lat, v.lon], { draggable: true, keyboard: true, title: 'Punto del campo', icon: L.divIcon({ className: '', iconSize: [36, 46], iconAnchor: [18, 44], html: '<svg width="36" height="46" viewBox="0 0 36 46"><path d="M18 44C8 30 3 24 3 17a15 15 0 0 1 30 0c0 7-5 13-15 27Z" fill="#D00019" stroke="#fff" stroke-width="2.5"/><circle cx="18" cy="17" r="5.5" fill="#FFFFFF"/></svg>' }) }).addTo(map);
    mk.on('dragend', () => { const p = mk.getLatLng(); cb.current({ lat: +p.lat.toFixed(5), lon: +p.lng.toFixed(5), precisione: null }); }); map.on('click', (e: L.LeafletMouseEvent) => cb.current({ lat: +e.latlng.lat.toFixed(5), lon: +e.latlng.lng.toFixed(5), precisione: null }));
    m.current = { map, mk }; const t = setTimeout(() => map.invalidateSize(), 300); return () => { clearTimeout(t); map.remove(); m.current = null; };
  }, []);
  useEffect(() => { m.current?.mk.setLatLng([v.lat, v.lon]); m.current?.map.panTo([v.lat, v.lon]); }, [v.lat, v.lon]);
  const usa = () => { if (!navigator.geolocation) return sg('Questo dispositivo non fornisce la posizione.'); sg('Cerco la posizione…');
    // Si ascolta il GPS per qualche secondo: le prime letture sono spesso le peggiori.
    const l: Fissaggio[] = []; let finito = false, tardi = false; const ferma = () => { finito = true; clearTimeout(tm); navigator.geolocation.clearWatch(id); };
    const chiudi = () => { if (finito) return; ferma(); const r = mediaGps(l)!; sg(''); cb.current({ lat: r.lat, lon: r.lon, precisione: r.errore, altitudine: r.quota, erroreQuota: r.erroreQuota }); brindisi(`Posizione presa, precisione ${r.errore} m`); };
    const id = navigator.geolocation.watchPosition((p) => { if (finito) return; const c = p.coords; l.push({ lat: c.latitude, lon: c.longitude, errore: c.accuracy, quota: c.altitude, erroreQuota: c.altitudeAccuracy }); if (tardi || l.length >= 12 || (c.accuracy <= 5 && l.length >= 3)) setTimeout(chiudi, 0); else sg(`Affino la posizione: ${Math.round(Math.min(...l.map((x) => x.errore)))} m`); }, (e) => { if (finito) return; if (l.length) return void setTimeout(chiudi, 0); setTimeout(ferma, 0); finito = true; sg(e.code === 1 ? 'Permesso negato: tocca la mappa o scrivi le coordinate.' : 'Posizione non trovata: tocca la mappa o scrivi le coordinate.'); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    const tm = setTimeout(() => { tardi = true; if (l.length) chiudi(); }, 9000); };
  return <><div ref={r} class="mappa" aria-label="Mappa: tocca o trascina il segnaposto">{S.anteprima && <div class="vuoto"><Icona n="mappa" d={40} /><p>Nell’app installata qui c’è la mappa.</p></div>}</div>
    <button class="b largo" type="button" onClick={usa}><Icona n="bersaglio" />Usa la mia posizione adesso</button>{gps && <Nota ico="info">{gps}</Nota>}
    <div class="due"><Numero et="Latitudine" v={v.lat} su={(x) => x != null && Math.abs(x) <= 90 && su({ lat: x, lon: v.lon, precisione: null })} /><Numero et="Longitudine" v={v.lon} su={(x) => x != null && Math.abs(x) <= 180 && su({ lat: v.lat, lon: x, precisione: null })} /></div>
    <p class="piccolo tenue">{v.precisione != null ? `Precisione del GPS: ${v.precisione} m. ` : ''}Il punto resta fermo anche quando ti sposti con il telefono.</p></>;
}
