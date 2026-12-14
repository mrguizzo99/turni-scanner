# Turni Scanner — Web App iPhone-first

Web app PWA ottimizzata per **iPhone (Safari)** per fotografare il **Prospetto Giornaliero Presenze**, estrarre i turni di **Sara Pegurri** con **OCR Vision AI** ad alta precisione (Google Gemini Vision o OpenAI GPT-4o Vision) e caricarli direttamente nei 4 calendari iPhone già esistenti:

- **`mattina`** (`6` → `05:55 – 14:14`)
- **`pomeriggio`** (`8` → `13:55 – 22:14`)
- **`notte`** (`9` → `21:55 – 06:14` del giorno successivo)
- **`riposo`** (`-` → evento tutto il giorno)

Tutto ciò che non rientra in queste 4 categorie (`F`, `A`, `M`, `R`, `P`, `#`, `f`, `k`, `a`, `o`, `mu`, `E`, `PDL`, ecc.) viene **saltato automaticamente**.

## Come usarla su iPhone

1. **Pubblica la cartella `turni-scanner`** su un hosting statico HTTPS gratuito (GitHub Pages, Netlify o Vercel — non serve alcun backend!).
2. Apri il link in **Safari su iPhone** → tocca **Condividi** → **Aggiungi alla schermata Home** per averla come app nativa.
3. Tocca l'icona **Impostazioni** (ingranaggio in alto a destra) e inserisci la tua chiave API gratuita di **Google AI Studio** (`aistudio.google.com`, modello `gemini-2.5-flash`) oppure una chiave **OpenAI** (`gpt-4o`).
4. Scatta la foto della tabella (o scegli dalla Galleria), controlla la lista estratta e tocca i 4 pulsanti `.ics` (oppure usa il Comando Rapido iOS `ImportaTurni` per un caricamento automatico in 1 solo tap).
