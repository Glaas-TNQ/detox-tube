# Detox Tube

Esperimento personale: un modo di guardare YouTube in cui si parte sempre da una ricerca.

- Nessuna home con suggerimenti: solo una barra di ricerca.
- Niente Shorts: i risultati con link `/shorts/` o che durano meno di un minuto vengono scartati.
- Nessun video correlato e nessun autoplay: a fine video una schermata copre i suggerimenti di YouTube.
- Niente scroll infinito: per vedere altri risultati serve premere "Carica altri risultati".
- Opzione "Nascondi miniature" per una lista solo testo, senza thumbnail acchiappaclic.
- Filtri: pertinenza o popolarità, data di caricamento, durata.
- Si può incollare un link di YouTube nella barra per aprire direttamente quel video.
- Cliccando sul nome del canale si cercano i suoi video (nessuna pagina canale da sfogliare).

## Avvio

Doppio clic su `avvia.bat`, oppure:

```
npm install
npm start
```

Poi apri http://localhost:3000. Per cambiare porta usa la variabile d'ambiente `PORT`.

## Come funziona

- `server.js`: server Express che usa [youtubei.js](https://github.com/LuanRT/YouTube.js) per la ricerca e le info dei video, senza chiave API.
- `public/`: frontend in JavaScript puro. La riproduzione usa il player incorporato di `youtube-nocookie.com`.

Alcuni video hanno l'incorporamento disattivato dall'autore: in quel caso compare un link per aprire solo quel video su YouTube.
