# Fase 2b: video, ricerca, lingue, cielo a scelta, accessi rapidi e scene

Aggiunte chieste dopo la prova della [fase 2](phase-2-plan.md). Nomi in inglese nel codice; i testi a schermo stanno solo nei dizionari.

## Pezzi

| Cosa                   | Dove                                                                                               |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| File della casa        | estensione `.house`; i vecchi `.casa` si importano ancora, perché conta il contenuto               |
| Lingue                 | `shared/languages/{it,en}.ts`, `web/lib/language.ts`; il server manda chiavi, la pagina le traduce |
| Tema                   | `web/lib/theme.ts`, `web/Settings.tsx`                                                             |
| Video della telecamera | `server/ha/videoRoutes.ts`, `web/lib/video.ts`, `web/CameraViewer.tsx`                             |
| Temperature            | misure in `shared/devices.ts`, `web/lib/indoor.ts`, accanto all'orologio in `web/Stage.tsx`        |
| Ora, meteo e stagione  | `web/useAir.ts`, `web/lib/scenery.ts`, `web/SkyPanel.tsx`                                          |
| Ricerca                | `web/lib/finder.ts`, `web/Finder.tsx`                                                              |
| Accessi rapidi e scene | tabella `shortcut`, `server/shortcuts.ts`, `web/Shortcuts.tsx`, `web/ShortcutEditor.tsx`           |
| Tablet e installazione | variante `wide` in `web/styles.css`, `web/public/manifest.webmanifest`, icone                      |
| Pannello e schede      | `.screen` in `web/styles.css`, `web/Tabs.tsx`, stato `panelOpen` in `web/Home.tsx`                 |

## Decisioni

- **Video: HLS attraverso il server.** Home Assistant prepara il video, il nostro server lo passa alla pagina. Il token e gli indirizzi di Home Assistant restano sul server, e il video passa anche da Cloudflare. WebRTC no: il browser dovrebbe raggiungere casa direttamente. Se una telecamera non ha il video, la finestra grande mostra le foto. Un indirizzo diretto della telecamera non serve.
- **Lingua**: quella del browser se c'è, altrimenti inglese; si cambia nelle impostazioni e la pagina si riapre. I nomi di stanze e oggetti restano come sono scritti nella casa.
- **Tema**: automatico (chiaro di giorno e scuro di notte, come prima), chiaro o scuro. Vale per quel browser.
- **Cielo a scelta**: cambia solo il disegno, mai i dispositivi. Non si ricorda: riaprendo la pagina si torna al vero, e finché è finto c'è scritto.
- **Temperature**: accanto all'ora, quelle dei termostati e dei sensori collegati nel posto che si guarda; per la casa intera quelle di tutte le stanze, il termostato per primo.
- **Accessi rapidi**: salvati nel database, quindi uguali su ogni schermo e dentro la copia `.house`. Un solo elenco ordinato: stanze, luci, dispositivi, scene. Ognuno può avere nome, icona e forma propri; le forme sono quelle di Material 3.
- **Scene**: si vedono e si avviano solo quelle scelte. Se una scena muove qualcosa che chiede conferma (portone, forno, serratura) la chiede anche lei, e la pretende anche il server.
- **Tablet**: in orizzontale due colonne, in verticale la casa sopra e i comandi sotto su più colonne.
- **Pannello laterale**: un pulsante sulla casa lo nasconde e lo riporta; il browser se lo ricorda. Torna da solo quando si sceglie qualcosa che si vede solo lì, per esempio dalla ricerca.
- **Telefono**: barra flottante di Material 3 con due schede, Casa (3D a tutto schermo) e Comandi (ricerca e pannello). In Modifica e in Ora e meteo casa e pannello restano insieme, perché servono tutti e due, e la barra sparisce.
- **Icona**: una casetta con gli occhi, le braccia e le zampe della mascotte di Claude, sfumata come un tramonto.
- **App installabile**: manifesto e icone. Niente funzionamento senza rete: senza server la casa non risponde comunque.

## Fatta bene quando

Con la casa finta: video che si muove, telecamera senza video, stanza trovata cercando, tema e lingua ricordati, ora e meteo cambiati e ripristinati, scena avviata, scena che apre il portone solo dopo la conferma, accesso rapido aggiunto, spostato e tolto, pannello nascosto e riaperto, schede sul telefono. A 390, 820, 1024 e 1280 di larghezza.
