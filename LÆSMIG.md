# Kongens ord

Auktionsspil til kongens nytårstale. Kun spillepenge.

## Start (alle på samme wi-fi)

1. Installér Node.js (version 18 eller nyere) fra nodejs.org på den computer, der skal vise tavlen.
2. Åbn en terminal i denne mappe, og skriv `node server.js`.
3. Åbn http://localhost:3000 på computeren, og tryk **Opret nyt spil**.
4. Vennerne scanner QR-koden og skriver deres navn.

Spørger computerens firewall, så tillad adgang på private netværk. Kan telefonerne ikke åbne siden, så tjek, at de er på samme wi-fi (ikke gæstenet), og ret eventuelt adressen under **Ord og indstillinger**.

## Regler

- Alle starter med 10.000 kr. og kan købe op til 10 ord.
- Ordene kommer på auktion ét ad gangen. Mindste overbud er 100 kr. Et sent bud giver mindst 10 sekunder mere.
- Ord, som ingen byder på, udgår.
- Auktionen slutter, når ordene er brugt op, når højst én spiller kan byde, eller når tiden er gået. Tiden vælges under **Ord og indstillinger** og står stille under pause.
- Bøjninger tæller med: "Danmarks" giver point for "Danmark". Sammensatte ord tæller ikke.
- Flest rigtige ord vinder. Ved uafgjort vinder den med flest penge tilbage.

## Efter talen

Upload talens tekst (.txt, .docx eller .pdf), eller sæt den ind. Værten kan rette et resultat ved at trykke på det.

Hold tavlen åben i samme browser. Den gemmer en kopi, så spillet kan fortsætte, hvis serveren genstarter.

## På internettet

Spillet kan køre hos enhver udbyder, der kører Node.js. Startkommandoen er `node server.js`, og porten læses fra `PORT`. Der er ingen pakker at installere. Kør kun én instans.
