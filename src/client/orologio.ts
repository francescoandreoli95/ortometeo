let scarto = 0;
/** Orologio dell'app. Lo spostamento serve solo al collaudo e all'anteprima. */
export const adesso = () => Date.now() + scarto;
export const spostaOrologio = (ms: number) => { scarto = ms - Date.now(); };
