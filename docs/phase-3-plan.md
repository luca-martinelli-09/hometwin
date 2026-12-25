# Fase 3: l'editor

Schede, prese e interruttori, mobili, annulla e cronologia, come nel [progetto](design.md). I collegamenti a Home Assistant ci sono già dalla [fase 2](phase-2-plan.md). Nomi in inglese nel codice; i testi a schermo stanno solo nei dizionari.

## Pezzi

| Cosa                        | Dove                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Tabelle nuove               | `property` (scheda), `change` (cronologia), colonna `element.drawn` (moduli disegnati nel modello 3D)                                |
| Modifiche nel server        | `server/edits.ts`, `server/editRoutes.ts`: `GET` e `POST /api/edits`, `POST /api/edits/:id/undo`                                     |
| Tipi e geometria in comune  | `shared/edits.ts`, `shared/placement.ts` (dove sta un oggetto, contro quale parete, chi lo segue)                                    |
| Oggetti spostati nel 3D     | `arrangement` in `GET /api/house`, `web/view/pieces.ts`, `web/view/plates.ts`                                                        |
| Scegliere e trascinare      | `web/view/pointer.ts`, `web/lib/dragging.ts`                                                                                         |
| Avvisi                      | `web/lib/clearance.ts`: tocca qualcosa, esce dalla stanza, ostacola una porta                                                        |
| Pannello                    | `web/EditPanel.tsx`; il resto in `web/editor/`: `ItemEditor`, `PlateEditor`, `PositionEditor`, `SheetEditor`, `ItemList`, `AddPlate` |
| Salvataggio e trascinamento | `web/editor/useWorkshop.ts` (modifiche in fila, una alla volta), `web/editor/useEditor.ts`                                           |
| Scheda in lettura           | `web/ItemCard.tsx`: si apre premendo l'oggetto sulla casa                                                                            |
| Cronologia                  | `web/editor/History.tsx`                                                                                                             |

## Decisioni

- **Si salva subito.** Ogni modifica parte quando si esce dal campo o si lascia l'oggetto, come i collegamenti. Niente tasto Salva: c'è Annulla.
- **Annulla vale oggetto per oggetto.** Ogni riga della cronologia tiene lo stato di prima e di dopo degli oggetti toccati. Si annulla una modifica se dopo non sono più cambiati; altrimenti prima si annullano le successive. Annullare un'aggiunta la mette fra le cose tolte.
- **Niente si cancella.** Togliere segna l'oggetto come tolto; in fondo alla stanza c'è l'elenco per rimetterlo.
- **Posizione con le misure.** Un oggetto parallelo a una parete si scrive come nel modello: parete, distanza dall'angolo sinistro o destro, dalla parete e da terra. Così si possono digitare le misure prese con il metro. Gli altri hanno centro e angolo. Trascinando vicino a una parete ci si appoggia.
- **Chi sta sopra segue**: se il suo centro è sopra il mobile e lo dice il modello, oppure se è appoggiato alla sua altezza.
- **Stanza**: un oggetto resta nella sua. Per cambiarla serve il generatore.
- **Placche**: da 1 a 7 posti, ognuno tasto, presa, cieco, telefono o TV. Quelle aggiunte o cambiate sono disegnate dalla pagina con la stessa ricetta del generatore, non con file glTF: sono una ventina di righe e non serve un altro formato nel pacchetto. La luce è quella del punto di parete più vicino.
- **Collegamenti delle prese**: se cambia il numero di prese il collegamento resta alla presa rimasta; se la presa sparisce, sparisce anche lui, e torna con Annulla.
- **La vista va incontro all'oggetto.** Se quello scelto è piccolo o fuori vista ci si avvicina; se è su una parete vista da dietro si gira davanti. Tornando alla stanza si torna al punto di prima.
- **Una placca nuova** va su un tratto di parete libero dal pavimento al soffitto, se c'è.
- **Avvisi**: non impediscono nulla, e ciò che nel modello si toccava già (le sedie sotto il tavolo) non conta.
- **Da ricalcolare**: oggetti spostati, aggiunti, tolti o ridisegnati rispetto al modello. Il numero si legge nell'editor; il ricalcolo è la fase 4.
- **Altre pagine aperte**: un numero di revisione viaggia con gli eventi; quando cambia, la pagina rilegge la casa senza riaprirsi.

## Fatta bene quando

Con la casa finta e con quella vera su una copia: nome, note e scheda cambiati e riletti dopo la ricarica; letto spostato con la termocoperta che lo segue; presa spostata lungo la parete, aggiunta, cambiata in doppia e tolta; tasto collegato a due luci; avviso quando un mobile tocca o ostacola una porta; ogni cosa annullata; due pagine aperte che si aggiornano insieme; copia `.house` che conserva tutto; telefono, tablet e computer.
