# Fase 6: esportazione IFC

Un file `model/house.ifc` da aprire in Revit, ArchiCAD, Bonsai (Blender) e simili, per esempio per una ristrutturazione.

```bash
uv run generator/export_ifc.py
```

## Scelte

| Scelta                                                   | Perché                                                                                                                                                                              |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lo fa il generatore, non l'app                           | La geometria dell'app è suddivisa per la luce: 2 milioni di vertici. Il generatore ha i modelli originali e i muri come poligoni                                                    |
| IFC4                                                     | Lo aprono tutti i programmi in uso. I tipi che esistono solo in IFC 4.3 diventano `USERDEFINED` con il nome scritto                                                                 |
| `ifcopenshell`, versione fissa, tramite `uv`             | È la libreria standard; ha anche il validatore e il motore geometrico per le prove                                                                                                  |
| Muri come solidi estrusi con aperture vere               | Si quotano, si tagliano in pianta e si demoliscono uno per uno. Una mesh unica no                                                                                                   |
| Un muro per ogni coppia di stanze che si guardano        | "Muro tra Cucina e Soggiorno", "Muro esterno di Cucina". Le parti della muratura nei dati si sovrappongono con spessori e altezze diverse: gli strati si riuniscono in un muro solo |
| Mobili, impianti ed esterni come mesh con tipi condivisi | Bastano per arredo e impianti, e il file resta leggero                                                                                                                              |
| `GlobalId` uguali a quelli dell'app                      | Stessa regola di `shared/ifcGuid.ts`: un oggetto si riconosce da un'esportazione all'altra. Quelli di muri e solai restano uguali solo finché non cambiano le misure della casa     |

## Cosa contiene

- Sito con il nord vero, edificio, piani; gli oggetti delle scale stanno nel seminterrato, da dove partono.
- La casa è a piani sfalsati: un muro sta nel piano su cui poggia. Mostrando un piano solo, può mancare un muro che scende o sale da quello accanto. A quota +10, dove finisce la muratura della cantina, tre muri sono in due pezzi sovrapposti: quello esterno della cantina, che lì cambia spessore, quello tra cantina e garage e quello tra lavanderia e scale.
- Stanze (`IfcSpace`) con area e altezza; muri, solai, pavimenti; porte e finestre dentro le loro aperture.
- Tutti gli oggetti con la classe di `ifc.py` e un gruppo di proprietà `Casa`: codice, provenienza della misura (misurata, dal disegno, stimata, messa a mano), nota, tasti e luci comandate.

Fuori: strada, parco, scuola, campo e casa del vicino; ciò che nell'app è tolto o nascosto; Home Assistant e le schede.

## File

| File                      | Compito                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------- |
| `generator/envelope.py`   | `part_outlines()`: contorni della muratura, oggi scritti dentro `build.py`             |
| `generator/walls.py`      | muratura divisa in muri, solai e pavimenti: poligoni in pianta con quota sotto e sopra |
| `generator/glb.py`        | lettura di `house.glb`, oggi scritta dentro `test_model.py`                            |
| `generator/export_ifc.py` | scrive il file                                                                         |
| `generator/test_ifc.py`   | lo rilegge e lo confronta con i dati della casa                                        |

## Prove

1. Il validatore di `ifcopenshell` non trova errori, regole `WHERE` comprese.
2. Stanze: stesso numero, area e altezza dei dati.
3. Muri: tra due facce opposte c'è la misura della stanza; nessun solido si sovrappone a un altro o entra in una stanza; in migliaia di punti a caso, a filo dei muri e dentro ogni apertura, pieno e vuoto sono quelli del modello 3D.
4. Ogni muro è uno solo: niente strati paralleli, niente pezzi senza stanza; tra ufficio e magazzino, per esempio, ci sono 30 cm. Dopo aver corretto una misura della casa la prova va rifatta: può restare una fessura sotto il centimetro.
5. Ogni porta e finestra riempie un'apertura. Fanno eccezione le porte dell'appartamento di sopra e del sottotetto, dietro cui il modello non ha stanze, e la botola della cantina.
6. Ogni oggetto ha nome, provenienza, stanza e posizione dei dati e del modello 3D; ogni placca nomina le sue luci.
7. Un secondo programma, indipendente (`web-ifc`), lo apre e trova gli stessi oggetti.
