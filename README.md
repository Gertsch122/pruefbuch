# Prüfbuch PSA

Web-App zur Verwaltung und Prüfung von Sicherheitsausrüstung (PSA gegen Absturz):
Ausrüstung per QR-Code, Data-Matrix, Barcode oder NFC scannen, im Inventar erfassen,
Prüfungen mit Checkliste dokumentieren und fällige oder gesperrte Produkte im Blick behalten.

- Läuft als statische Seite auf **GitHub Pages**
- Daten und Logins liegen in **Supabase** (gleiches Projekt wie die Schießbuch-App)
- Anmeldung mit E-Mail und Passwort, Selbstregistrierung erlaubt
- Alle angemeldeten Personen haben dieselben Rechte
- Änderungen erscheinen sofort bei allen, die die App geöffnet haben

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | Seite |
| `style.css` | Gestaltung |
| `app.js` | App-Logik |
| `config.js` | Supabase-URL und öffentlicher Schlüssel |
| `supabase/schema.sql` | Tabellen und Zugriffsregeln, einmal ausführen |
| `supabase/fotos.sql` | Fotos: Tabelle und privater Speicher, einmal ausführen |
| `supabase/lebensdauer.sql` | Herstelldatum, Lebensdauer und Link zur Gebrauchsanleitung, einmal ausführen |
| `supabase/rechte-orte.sql` | Rechte, Orte (beliebig viele Ebenen), Personen, Verlauf, einmal ausführen |
| `supabase/ausgabe-verleih.sql` | Ausgabe an Standorte, Verleih, Wareneingang mit Lieferschein, danach ausführen |
| `supabase/lieferung-bestaetigen.sql` | Ausgabe mit Empfangsbestätigung und Zuständigen je Standort, danach ausführen |
| `supabase/symbolbild.sql` | Symbolbild pro Produkt, einmal ausführen |
| `supabase/mengen-standorte.sql` | Mengenartikel mit Stückzahl und Rechte je Standort, als letzte ausführen |
| `supabase/personen-standort.sql` | Personen einem Standort zuordnen, danach ausführen |
| `supabase/lebensdauer-erstnutzung.sql` | Lebensdauer wahlweise ab Erstnutzung, danach ausführen |
| `supabase/rollen-einladen.sql` | Rollen (Ausgabeberechtigter) und zentrale Einladungen, danach ausführen |
| `supabase/katalog-sets.sql` | Produktkatalog und Sets, danach ausführen |
| `supabase/alles-loeschen.sql` | Neustart: löscht alle Produkte (nicht rückgängig zu machen) |
| `supabase/seed.sql` | optional: 13 Beispielteile |

## Einrichtung

### 1. Datenbank anlegen
1. Supabase-Dashboard öffnen, Projekt der Schießbuch-App wählen.
2. **SQL Editor → New query**, den Inhalt von `supabase/schema.sql` einfügen, **Run**.
3. Genauso mit `supabase/fotos.sql` (Fotos zu Produkten und Prüfungen) und `supabase/lebensdauer.sql`
   (Herstelldatum, Lebensdauer in Jahren, Link zur Gebrauchsanleitung) und zuletzt `supabase/rechte-orte.sql`
   (Rechte, Orte, Personen, Verlauf) und danach `supabase/ausgabe-verleih.sql` (Ausgabe, Verleih, Wareneingang) und `supabase/lieferung-bestaetigen.sql` (Empfangsbestätigung), `supabase/symbolbild.sql` und als letzte `supabase/mengen-standorte.sql`
   (Mengenartikel, Rechte je Standort). Wird eine ältere Datei später noch einmal ausgeführt, danach `mengen-standorte.sql` erneut ausführen.
4. Optional: `supabase/seed.sql` für Beispieldaten.

Die Tabellen heißen `pb_items` und `pb_inspections` und berühren die Schießbuch-Tabellen nicht.
Das Skript kann gefahrlos mehrfach ausgeführt werden.

### 2. Verbindung eintragen
Ist bereits erledigt: `config.js` enthält die Werte des Schießbuch-Projekts.
Bei einem anderen Projekt die Werte aus **Project Settings → API** eintragen:

```js
window.PB_CONFIG = {
  supabaseUrl: "https://xxxx.supabase.co",
  supabaseAnonKey: "eyJ..."   // anon public / publishable key
};
```

Der anon key ist öffentlich und darf im Code stehen; die Daten schützt der Login.
**Niemals den service_role key eintragen.**

### 3. Veröffentlichen mit GitHub Pages
1. Repository auf GitHub: **Settings → Pages**
2. *Source*: **Deploy from a branch**, Branch **main**, Ordner **/ (root)**, speichern.
3. Nach ca. 1 Minute läuft die App unter `https://<benutzername>.github.io/<repository>/`.

Mit einem kostenlosen GitHub-Konto muss das Repository dafür **öffentlich** sein.

### 4. Adresse in Supabase eintragen
**Authentication → URL Configuration → Redirect URLs**: die GitHub-Pages-Adresse hinzufügen,
z. B. `https://<benutzername>.github.io/<repository>/`.
Nötig für den Bestätigungslink nach der Registrierung und für „Passwort vergessen“.
Die *Site URL* der Schießbuch-App bitte nicht ändern.

## Hinweise

- **Konten:** Wer schon ein Konto in der Schießbuch-App hat, meldet sich im Prüfbuch mit
  denselben Daten an. Umgekehrt hat jede neu registrierte Person auch ein Konto im Projekt.
- **E-Mail-Bestätigung:** Ist in Supabase *Confirm email* aktiv, müssen neue Nutzer erst den
  Link in der Mail anklicken.
- **Kamera-Scan:** funktioniert auf Handys im Browser (HTTPS nötig, GitHub Pages hat das).
  Erkannt werden QR-Codes, Data-Matrix (auch rechteckig und hell auf dunklem Metall),
  Code 128/39, EAN und GS1-Codes, auf iPhone und Android gleich (ZXing, liegt in `vendor/`).
  Mit Licht- und Zoom-Knopf, wenn das Handy das anbietet.
- **Herstellercodes:** Codes wie `25046VR0572.M40A RLA` werden in Seriennummer und Artikelnummer
  zerlegt. Seriennummern im Format Jahr + Tag im Jahr + Kürzel + Nummer (z. B. `25046VR0572`)
  liefern zusätzlich das Herstelldatum. GS1-Codes liefern Seriennummer, Charge und Datumsangaben.
- **NFC und QR-Etiketten mit Link:** Jedes Produkt hat einen Link
  `https://gertsch122.github.io/pruefbuch/?teil=<Etikett-Code>`. Der QR-Code in der Detailansicht
  enthält diesen Link. Auf einen NFC-Chip geschrieben, öffnet er das Produkt direkt: auf dem iPhone
  ohne App (Chip ans Handy halten, Mitteilung antippen), auf Android ebenso oder über „NFC lesen“.
  Chips beschreiben: Android in der App („NFC-Chip beschreiben“), iPhone mit der App *NFC Tools*
  (Schreiben → URL/URI). Für Metallteile On-Metal-Chips (NTAG213/215/216) verwenden.
  Chips ohne Link werden auf Android über ihre feste Chip-Nummer erkannt.
  Schritt-für-Schritt-Anleitung für Kollegen: `nfc.html` (in der App unter Scannen verlinkt).
  Am Computer funktionieren USB-NFC- und Barcode-Leser, die den Code in das Scanfeld tippen.
- **Fotos:** werden vor dem Hochladen auf max. 1600 Pixel verkleinert (ca. 200–400 KB) und liegen
  im privaten Speicher `pb-fotos`. Nur angemeldete Personen sehen sie. Der kostenlose Plan bietet 1 GB,
  das reicht für mehrere tausend Fotos.
- **Kostenloser Supabase-Plan:** Projekte werden nach etwa einer Woche ohne Nutzung pausiert
  und lassen sich im Dashboard wieder starten.

## Lebensdauer und Gebrauchsanleitung

Pro Produkt gibt es Herstelldatum, Lebensdauer in Jahren ab Herstellung (oder „unbegrenzt“) und einen
Link zur Gebrauchsanleitung. „Lebensdauer bis“ wird daraus berechnet, solange es nicht von Hand
eingetragen ist. Wird ein Produkt mit bekannter Artikelnummer oder Bezeichnung angelegt, übernimmt die
App diese Angaben vom vorhandenen Produkt. Das Herstelldatum wird, wenn möglich, aus der
Seriennummer gelesen. Die Werte stammen von euch, nicht automatisch vom Hersteller: einmal
anhand der Gebrauchsanleitung prüfen.

## Rechte

| Rolle | darf |
|---|---|
| Hauptadmin | alles, dazu Rechte vergeben (Verwaltung → Team & Rechte) |
| Admin | Produkte anlegen und löschen, Orte und Personen pflegen, umlagern, ausmustern, ausgeben, verleihen, Wareneingänge |
| Schreiben | Produkte bearbeiten (ohne Ort/Person), Prüfungen eintragen, Fotos hinzufügen, Verliehenes zurückbuchen |
| Lesen | nur ansehen, Inventur zählen, Etiketten drucken |

Die Rechte gelten in der Datenbank selbst (Row Level Security), nicht nur in der Oberfläche.
Wer sich neu registriert, erscheint als „Wartet auf Freigabe“ und sieht nichts, bis der
Hauptadmin eine Rolle vergibt. Beim Einrichten werden alle, die im Prüfbuch schon etwas
angelegt oder geprüft haben, zu Admins. Gibt es noch keinen Hauptadmin, kann ein Admin diese
Rolle einmal unter „Team & Rechte“ übernehmen.

**Rechte je Standort:** Unter „Team & Rechte“ kann der Hauptadmin bei jeder Person einen oder mehrere
Standorte eintragen („+ nur Standort …“). Die Person sieht und bearbeitet dann nur Produkte dort (mit allen
Unterorten), Produkte ohne Ort und Lieferungen, die zu ihr unterwegs sind; Lieferungen bestätigen kann sie
nur für ihre Standorte. Alle anderen Standorte kann sie ansehen, aber nicht ändern. Mit „Standard: Beschränkte Personen sehen
andere Standorte gar nicht“ blendet der Hauptadmin sie für alle aus; bei jeder beschränkten Person lässt sich unter
„Andere Standorte“ abweichend „ansehen“ oder „ausblenden“ wählen. Ohne Eintrag gelten alle Standorte. Hauptadmins dürfen immer alles.
Auch das gilt in der Datenbank selbst.

**Verantwortliche an einem Standort** bekommen die Rolle „Admin“ und ihren Standort. Dann legen sie dort selbst
Räume, Regale und Fächer an (Verwaltung › Orte), räumen angekommene Produkte ein und bestätigen Lieferungen –
an anderen Standorten können sie nichts ändern.

**Mehrere Ordner auf einmal anlegen:** Im Ort-Fenster unten bei „Neu: …“ mehrere Namen mit Komma trennen
(„Regal A, Regal B, Kühlraum“) oder einen Bereich eingeben („Fach 1-10“ legt Fach 1 bis Fach 10 an, „Box 01-12“
mit führender Null). Vor dem Anlegen fragt die App nach; vorhandene Namen werden übersprungen.

**Ordner duplizieren:** Ordner öffnen › „Duplizieren“. Die Kopie bekommt alle Unterordner; der Name wird
hochgezählt (Einsatzrucksack 1 → Einsatzrucksack 2), mehrere Kopien auf einmal sind möglich. Mit „Inhalt
mitkopieren“ erscheint eine Liste aller Produkte zum An- und Abhaken; die gewählten werden als neue Produkte angelegt (ohne Seriennummer, mit neuem Etikett-Code, Erstprüfung offen;
Mengenartikel mit gleicher Stückzahl).

**Ordnerbaum und Farben:** Unter Verwaltung › Orte (und am PC im Inventar links) sind die Ordner eingeklappt;
mit dem Pfeil auf- und zuklappen, oben „Alle aufklappen“, „Alle einklappen“ und „Ordner suchen“. Jeder Ordner hat
automatisch eine eigene Farbe; im Ort-Fenster unter „Farbe“ lässt sich eine andere (oder für mehrere die gleiche)
wählen, „Automatisch“ stellt zurück. Dafür braucht es die Spalte `color` aus `mengen-standorte.sql`.

**Ebene dazwischen einfügen:** Ort öffnen › „Ebene dazwischen einfügen“, Namen eingeben und anhaken, welche
Unterordner (und ob die direkt dort liegenden Produkte) hineinrutschen. Alles darunter wandert mit eine Ebene tiefer,
z. B. Wien › Turm wird zu Wien › Gebäude A › Turm.

**Was gerade fehlt:** Ist ein Produkt verliehen oder an einen anderen Standort unterwegs, zeigt jeder Ordner darüber
eine farbige Marke („1 verliehen“, „2 unterwegs“) – in Verwaltung › Orte, im Ordnerbaum im Inventar und in der
Übersicht unter „Nach Ort“, auch wenn der Ordner eingeklappt ist. Im Ort-Fenster steht oben „Gerade nicht da“ mit
den Produkten, an wen sie verliehen sind und bis wann.

**Außenstelle mit gleichen Ordnern:** Standort öffnen (z. B. Linz) › „Außenstelle mit gleichen Ordnern“. Es entsteht
ein Ordner in Linz (z. B. „Außenstelle Urfahr“) mit denselben Unterordnern wie Linz; Linz behält alle seine Ordner.
Produkte lassen sich wie beim Duplizieren optional mitkopieren. Unter Team & Rechte kann man Personen auch nur für die
Außenstelle eintragen.

**Ordner umbenennen und löschen:** Ort bzw. Ordner antippen (Übersicht „Nach Ort“, Verwaltung › Orte oder im
Inventar links im Ordnerbaum). Oben stehen „Umbenennen“ und „Löschen“. Ein Ordner mit Inhalt kann auch gelöscht
werden: Unterordner werden mitgelöscht, die Produkte kommen in einen Ordner, den man auswählt (vorgeschlagen ist der
übergeordnete). Prüfungen, Fotos und Verlauf bleiben erhalten. Solange eine Lieferung an den Ordner unterwegs ist,
geht Löschen nicht. Verantwortliche eines Standorts dürfen alles darunter umbenennen und löschen, den Standort
selbst löschen kann nur der Hauptadmin.

## Aussehen

Standard für alle: **Kompakt** (Grau/Orange) mit der Anordnung **Einfach**.
Am Handy: Kacheln auf der Startseite (Scannen, Prüfen, Ausgeben, Inventar, Unterwegs, Einräumen, Neues Produkt),
Menü unten mit großem Scan-Knopf, Produkte öffnen sich als Fenster von unten, seltene Knöpfe liegen unter
„Weitere Aktionen“, Filter lassen sich seitlich wischen. Am Computer: Menü links, im Inventar der Ordnerbaum
aller Standorte, Details rechts daneben.

Unten auf jeder Seite kann jede Person für ihr Gerät umstellen: „Aussehen“ (Kompakt, Signal, Klar, Nacht)
und „Anordnung“ (Einfach, Klassisch). Links dafür: `?layout=signal`, `?ui=alt`.

## Orte, Personen, Umlagern, Inventur

- Orte in 3 Ebenen (z. B. Standort › Fahrzeug › Fach), unter „Verwaltung → Ebenen“ auf 4 erweiterbar.
- Ein Produkt liegt entweder an einem Ort oder ist einer Person persönlich zugewiesen.
- Jeder Ort hat einen QR-Code (`?ort=…`). Scannen öffnet den Ort; im Modus „Umlagern“ wird er
  zum Ziel, im Modus „Inventur“ zum geprüften Ort.
- Verlauf: Jede Änderung von Ort oder Person wird mit Datum und Name gespeichert.
- Drucken: Etiketten für Produkte und Orte (A4), Ausgabeprotokoll pro Person, Inventurergebnis.

## Ausgabe, Verleih, Wareneingang (Seite „Ausgabe“)

- **An Standort ausgeben:** Produkte scannen (auch mehrere hintereinander mit der Kamera) oder im
  Inventar ankreuzen, Ziel-Standort wählen, „ausgeben“. Die Produkte sind sofort am Ziel gebucht.
  Jede Ausgabe bleibt mit Nummer, Datum, Name und Produktliste unter „Verlauf“; Ausgabeschein druckbar.
- **Mit Empfangsbestätigung** (Häkchen beim Ausgeben, voreingestellt): Die Produkte sind zuerst „unterwegs“
  (Reiter „Unterwegs“, Übersicht, Inventar-Filter „– unterwegs –“) und bleiben bis dahin am alten Ort gebucht.
  Erst wenn eine zuständige Person am Ziel „Angekommen“ tippt oder das Produkt scannt, sind sie dort gebucht.
  Zuständige trägt ein Admin im Ort-Panel unter „Zuständig für den Empfang“ ein; sie gelten auch für alle
  Unterorte. Ist niemand eingetragen, darf jede Person mit Schreibrecht bestätigen, der Hauptadmin immer.
  Kommt etwas nicht an, kann ein Admin offene Produkte „zurücknehmen“; sie sind dann wieder am alten Ort.
- **Verleihen:** an eine Person oder Firma und/oder einen Standort, optional mit Rückgabedatum.
  Die Produkte bleiben im eigenen Bestand, sind aber als „Verliehen an …“ markiert (Inventar-Filter
  „– verliehen –“, Übersicht, Produkt-Detail). Überfällige Rückgaben werden rot angezeigt.
  Zurückbuchen per Knopf oder per Scan; danach sind die Produkte wieder normaler Bestand. Leihschein druckbar.
- **Wareneingang:** Lieferant, Bestell-/Lieferscheinnummer und Datum erfassen, Lieferschein als Foto
  oder PDF hochladen, dann die gelieferten Produkte zubuchen (Code scannen: bekannte Produkte werden verknüpft,
  neue gleich angelegt; „+ gleiches“ für mehrere gleiche Produkte). Im Produkt steht dann, aus welchem
  Wareneingang es kommt.

## Symbolbild

Im Formular „Bild suchen“ (oder in der Produkt-Ansicht „Symbolbild suchen“):
- **Von der Herstellerseite:** ist der Link zur Herstellerseite eingetragen, wird deren Produktbild geholt (über microlink.io, kostenlos bis 50 Abrufe am Tag).
- **Freie Bilder:** Suche in Wikimedia Commons nach Hersteller, Modell und Bezeichnung.
- **Selbst suchen:** „In Google Bilder suchen“ öffnet die Suche; Bildadresse kopieren und einfügen. Eine Produktseite geht auch, dann wird ihr Bild geholt. Bilder lassen sich auch direkt einfügen oder als Datei hochladen.

Das Bild erscheint in der Produkt-Ansicht, im Inventar und beim Scannen. „Weiteres gleiches Produkt“ und gleiche Artikelnummern übernehmen es.
Bilder aus dem Internet werden nur verlinkt; verschwindet das Bild beim Anbieter, fehlt es auch hier. Hochgeladene Bilder liegen im eigenen Speicher.


## Reihenfolge der Standorte

Fest eingestellt: HQ, Wien, Graz, Klagenfurt, Linz, Salzburg, Innsbruck, Gisingen (auf der Startseite zwei Spalten). Weitere Standorte folgen danach in der unter Verwaltung → Orte eingestellten Reihenfolge.

Standard: HQ, Wien, Graz, Linz, Innsbruck, danach alle anderen alphabetisch. Ändern: Verwaltung → Orte → „Reihenfolge der Standorte“
mit ▲ ▼. Gilt für alle Benutzer, im Inventar, in der Verwaltung und in allen Auswahllisten.

## Personen einem Standort zuordnen

Einmal `supabase/personen-standort.sql` im Supabase SQL Editor ausführen.
- **Wo:** Verwaltung → Personen (beim Anlegen oder in der Person unter „Standort der Person“). Oder beim Zuweisen eines Produkts an eine Person: „Die Person gehört zu (Standort / Ordner)“.
- **Im Ort** (auch in jedem übergeordneten Ort) gibt es dann **„Personen hier“**. Antippen öffnet die Person mit ihrer ganzen Ausrüstung und deren Prüfstatus.

## Prüfen (auch mehrere Produkte auf einmal)

Neu beschaffte Produkte brauchen keine Erstprüfung: die erste Prüfung ist nach dem Prüfintervall ab Erstnutzung fällig.
Mehrere Produkte auf einmal prüfen: im Ordner „Alle prüfen“, bei einer Person „Alle prüfen“ oder im Inventar Produkte ankreuzen → „Prüfen“.
Ergebnis einmal eintragen. Bei „nicht bestanden“ lassen sich die Produkte gleich ausscheiden. Typischer Fall „9 gut, 1 kaputt“:
erst alle 10 mit „bestanden“ prüfen, dann das kaputte Produkt einzeln mit „nicht bestanden“ und „Produkt gleich ausscheiden“.
Die Checkliste ist nur eine aufklappbare Anleitung, sie muss nicht abgehakt werden.

## Bearbeiten-Schalter und Startseite

Der Bearbeitungsmodus hängt fest an der Rolle: Nur der Hauptadmin (Inhaber) sieht Ordner anlegen, umbenennen, verschieben, Farben, Produktkatalog und die übrigen Bearbeitungsfunktionen. Alle anderen Rollen (Standortverantwortliche, Ausgabeberechtigte, Einsatzkräfte, Nur Lesen) arbeiten immer im Anwendermodus. Umschalten gibt es nicht mehr.
Sonst ist die App reine Benutzung. Die Startseite zeigt eine Begrüßung und die Standorte als Kacheln.
Neue Standorte bekommen automatisch die Standard-Ordner (Verwaltung → Orte → „Standard-Ordner“; vorbelegt:
Module, Einsatzfahrzeuge, Seiltechnikturm, Lager). Bei bestehenden Standorten: Standort öffnen → „Standard-Ordner ergänzen“.

## Herstellung und Lebensdauer

Herstellung wird nur als Monat/Jahr erfasst. „Lebensdauer zählt ab“: Herstellung, oder Erstnutzung. Bei Erstnutzung gilt
höchstens die maximale Lagerdauer (Standard 5 Jahre, Verwaltung → Orte): Lebensdauer ab Erstnutzung, aber spätestens ab
Herstellung + 5 Jahre.

## Ausgeben, zuweisen, verleihen

Seite „Ausgabe“, drei Arten: **An Standort ausgeben** (Empfangsbestätigung nur, wenn die Produkte den Standort wechseln;
innerhalb eines Standorts wird sofort gebucht), **Persönlich zuweisen** (ohne Bestätigung) und **Verleihen**.
Produkte ohne Scannen hinzufügen: Name oder Seriennummer ins Feld tippen und aus den Treffern wählen, oder im Inventar ankreuzen
→ „Ausgeben / Zuweisen“. Bei einer Person: „Produkte zuweisen“.

## Rollen und Einladen

Gesamtadmin (alles), Standortverantwortlicher (eigene Standorte verwalten, einladen), Ausgabeberechtigter (ausgeben,
zuweisen, verleihen, umlagern, prüfen; keine Ordner, Einstellungen oder Löschen), Einsatzbeamter (bearbeiten, prüfen),
Nur lesen. Verwaltung → Team & Rechte → „Person einladen“: E-Mail, Rolle, Standort. Die Person registriert sich mit genau
dieser E-Mail und hat sofort Zugang. Die App öffnet dafür eine fertige E-Mail im eigenen Mailprogramm. Unten auf jeder Seite:
„Passwort ändern“.

## Produkte löschen (Admins)

Im Produkt ganz unten **„Produkt endgültig löschen“**, oder im Inventar mehrere ankreuzen und **„Löschen“**. Das Produkt verschwindet mit Prüfungen,
Fotos und Verlauf überall: Inventar, Ordner, Korb, „Zuletzt gescannt“, Inventur, Verleih und Ausgabe. Verleih- und Ausgabescheine,
in denen danach kein Produkt mehr steht, werden nicht mehr angezeigt. Wer nur bestimmte Standorte hat, kann nur dort löschen.
Wenn die Prüfhistorie als Nachweis bleiben soll, lieber „Ausmustern“.

## Mehrere gleiche Produkte auf einmal anlegen

Im Formular „Neue Ausrüstung“ (auch im Wareneingang) bei **Anzahl gleiche Produkte** z. B. 15 eintragen. Es entstehen 15 einzelne Produkte,
jedes einzeln verschiebbar und im Bestand sichtbar. Die Seriennummer oben gilt für alle (eine Serie), die Etiketten werden -01 … -15.
Nur wenn die Nummern verschieden sind, die Liste darunter ausfüllen (eine pro Zeile, z. B. nacheinander scannen).
Auch ein einzelnes neues Produkt darf dieselbe Seriennummer wie ein vorhandenes haben, es bekommt dann ein eigenes Etikett.
Im Wareneingang werden alle 15 mit der Lieferung verknüpft.

## Mengenartikel (Stückzahl statt Seriennummer)

Für Dinge ohne eigene Seriennummer (Handschuhe, Karabiner im Karton …): im Formular „Mengenartikel“ ankreuzen
und den Bestand eintragen. Der Etikett-Code (z. B. auf dem Karton oder Regal) gilt je Ort einmal.
- **Scannen → Menge eingeben → Enter** bucht zu. „Bestand auf diese Zahl setzen“ nach dem Zählen.
- **Entnehmen …** fragt, wohin die Stück gehen:
  - an einen anderen Ordner oder Standort (alle wählbar). Am selben Standort wird sofort umgelagert. Bei einem anderen Standort wird ausgegeben (Ausgabeschein), und die Produkte erscheinen dort als „noch einzuräumen“.
  - an eine Person: Jedes Stück wird ein eigenes Produkt bei dieser Person.
  - „Verbraucht / weg“: Die Stückzahl wird nur abgezogen.

  Angekreuzt „Als Einzelprodukte führen“ (Standard) wird jedes Stück ein eigenes Produkt. Orte und Personen wählen nur Admins, Schreiben-Rechte können nur „Verbraucht / weg“.
- **In Einzelprodukte aufteilen** (Admins): Aus z. B. 10 Stück werden 10 einzelne Produkte mit eigenem Etikett-Code (PAWS-01 … PAWS-10). Jedes ist einzeln verschiebbar, ausgebbar und prüfbar.
- **Ausgeben / Verleihen:** im Korb die Stückzahl eintragen. Am Ziel wird die Menge zum vorhandenen Bestand dazugezählt.
- **Umlagern:** beim Scannen fragt die App, wie viele Stück umgelagert werden.
- Jede Änderung steht im Verlauf (z. B. „Bestand 50 → 90 (+40) · Lieferung“).

## Bestandsliste (Jahresbericht)

Inventar → „Bestandsliste drucken“ druckt die aktuelle Auswahl (Filter, Ort, Suche), gegliedert nach Orten,
mit Summen, letzter und nächster Prüfung, Lebensdauer und Unterschriftsfeldern. Im Ort-Panel druckt
„Bestandsliste drucken“ alles an diesem Ort mit Unterorten. Als PDF speichern geht über den Druckdialog.

## Sicherung

Verwaltung → „Sicherung“ (nur Hauptadmin): ein Knopf lädt eine ZIP-Datei mit allen Tabellen (JSON), allen Fotos,
Symbolbildern und Lieferscheinen sowie einer Bestandsliste als CSV. Die App erinnert in der Übersicht, wenn die
letzte Sicherung mehr als 30 Tage her ist.

## Produkte an einen anderen Standort geben und dort einräumen

Im Ort-Panel (z. B. Haiku › Turm › Kasten) „Alle Produkte an anderen Standort ausgeben“ legt alle Produkte von dort in den Korb.
Als Ziel reicht der Standort (z. B. Wien); die Ordner Turm und Kasten bleiben in Haiku. Nach der Ankunft liegen die Produkte
direkt in „Wien“ und sind für alle so zu sehen. Die Zuständigen in Wien sehen in der Übersicht „… angekommen, noch
einzuräumen“, kreuzen die Produkte an und wählen den Lagerort. Einräumen dürfen Admins des Standorts und alle, die dort
Lieferungen bestätigen dürfen (auch mit „Schreiben“). Im Inventar zeigt der Filter „– noch einzuräumen –“ alle offenen.

## Produktkatalog

Als Hauptadmin: Verwaltung → Produktkatalog: einmal pro Produkt Bezeichnung, Marke, Typ, Kategorie, Bild,
Lebensdauer und Prüfintervall festlegen. „+ Ausrüstung“ zeigt dann den Katalog mit Bildern; nach der Auswahl werden nur
noch Seriennummer(n), Produktionsdatum, NFC-/Etikett-Code und Ort eingetragen. Ohne Bearbeiten-Modus kann nur aus dem
Katalog gewählt werden. Ändert ein Admin den Katalog (z. B. das Bild), gilt das für alle Produkte davon.

## Gleiche Produkte zusammengefasst

Liegen mehrere gleiche Produkte am selben Ort (z. B. 30 Seile im Lager), zeigt die App eine Zeile mit „30 Stück“.
Antippen klappt die einzelnen Produkte auf. Im Inventar lassen sich alle oder einzelne ankreuzen und dann ausgeben,
zuweisen, prüfen oder umlagern. Mehrere gleiche Produkte am besten mit „Anzahl gleiche Produkte“ anlegen (jedes einzeln).
Mengenartikel sind nur für Verbrauchsmaterial gedacht; ein Mengenartikel lässt sich mit „Alle einzeln erfassen“ aufteilen.

## Sets

Produkte, die zusammengehören (Adjust mit Karabiner, Hüftgurt mit Beinschlaufen, Tasche mit Swivel): beim Produkt
„🔗 Set bilden mit …“ oder im Inventar ankreuzen → „Set bilden“. Set-Produkte tragen das 🔗-Zeichen. Wird ein Produkt
eines Sets in den Ausgabe-Korb gelegt oder umgelagert, kommt der Rest des Sets automatisch mit.

## Neustart: alle Produkte löschen

`supabase/alles-loeschen.sql` löscht alle Produkte samt Prüfungen, Verlauf, Ausgaben und Verleihen. Standorte, Personen,
Benutzer, Einstellungen und Katalog bleiben. Vorher eine Sicherung herunterladen.


## Seriennummer mit der Kamera lesen (Texterkennung)

**Automatisch:** Der normale **Kamera**-Button sucht gleichzeitig nach Barcodes/QR-Codes und nach Text. Wird dieselbe Nummer zweimal hintereinander gelesen, gilt sie als gescannt. Bis dahin erscheinen die erkannten Nummern unter dem Bild zum Antippen.

Zusätzlich gibt es auf der Seite **Scannen** den Button **„Seriennummer lesen (Text)“**, oben im Suchfeld den Button **„Text“**. Beim Anlegen steht neben der Seriennummer ein Button **„Kamera“**. Bei mehreren gleichen Produkten gibt es **„Nummern mit der Kamera lesen“**. Damit liest man die Nummern nacheinander ein, eine pro Zeile.

- Die Nummer waagrecht in den gelben Streifen halten und auf **„Text lesen“** tippen.
- Die erkannten Vorschläge antippen oder im Feld korrigieren, dann auf **„Übernehmen“** tippen.
- Die Erkennung läuft im Handy (Tesseract.js, Dateien in `vendor/ocr/`). Beim ersten Mal werden ca. 7 MB geladen, danach liegen sie im Zwischenspeicher.
- Gedruckte Etiketten werden gut erkannt. Eingeprägte oder gelaserte Nummern auf Metall sind schwieriger: Licht einschalten, das Produkt leicht schräg halten und das Ergebnis kontrollieren.

## Feste Ordnerstruktur je Standort

Jeder Standort hat dieselbe Struktur. Name und Lage dieser Ordner sind nicht änderbar:

- **Beamte** (früher „Module“): darunter „1. Modul“, „2. Modul“ … bis N und danach **Kost**
  - in jedem Modul die Personen-Ordner A1–A30 (Modul 1), B1–B30 (Modul 2), C1–C30 (Modul 3) und D1–D30 (Modul 4)
  - Anzahl Module: HQ und Wien 4; Linz, Graz und Innsbruck 3; Salzburg, Klagenfurt/Krumpendorf und Gisingen 2
  - **Kost** mit den Plätzen K1–K10 (bei HQ K1–K20)
  - Bestehende Standorte stellt die App beim Öffnen durch den Hauptadmin selbst um: „Module“ wird zu „Beamte“, und „Kost“ wandert in „Beamte“. Die Ordner bleiben dieselben, also bleiben Produkte und Plätze erhalten.
- **Einsatzfahrzeuge**, **Lager**, **Seiltechnikturm**: Darunter darf der Hauptadmin eigene Unterordner anlegen, zum Beispiel Fahrzeuge oder Regale.

Unter Verwaltung legt der Hauptadmin die fehlenden Ordner mit **„Ordnerstruktur an allen Standorten anlegen“** an. Vorhandene Ordner bleiben erhalten. Ordner, die nicht zur Struktur gehören, sind im Standort unten unter „Ordner bearbeiten“ aufgelistet und können dort gelöscht werden.

## Ordneransicht (Test)

Im Inventar oben zwischen **Produkte** (Tabelle wie bisher) und **Ordner** umschalten:

- **Ordner**: alle Ordner als Baum. Mit dem Pfeil aufklappen, mit „Ordner suchen“ direkt finden. Jeder Ordner zeigt, wie viele Unterordner und Produkte er hat. Ein roter Punkt bedeutet: Darin ist etwas überfällig oder gesperrt, ein gelber: bald fällig.
- **Ordner antippen**: oben die Unterordner (bei Modulen die Personen als Kacheln), darunter die Produkte als Karten mit Bild, Status, letzter Prüfung, nächster Fälligkeit und Ablauf. Suche und Statusfilter gelten nur für diesen Ordner. „Mehrfachauswahl“ blendet Häkchen ein und zeigt die bekannte Leiste für Sammelaktionen. „⋯“ öffnet die Ordner-Details (Etikett, Inventur, Bearbeiten).

## Zuletzt hinzugefügt

Im Inventar zeigt **„Neu (14 Tage)“** alle Produkte, die in den letzten zwei Wochen angelegt wurden. Die neuesten stehen oben, nach Tag gruppiert („Heute“, „Gestern“, Wochentag). Bei jedem Produkt stehen Uhrzeit, wer es angelegt hat und wo es liegt.

## Katalog, Kategorien, Produktseite, Massenscan

- **Neues Produkt im Katalog:** Marke/Hersteller, Bezeichnung/Type, Kategorie (feste Liste: Helme, Gurte, Abseilgeräte, Karabiner, Expressschlingen, Bandschlingen, Klemmgeräte, Seile/Leinen/Reepschnüre, Verbindungsmittel, Rucksäcke, Seilsäcke/Seiltaschen, Seilklemmen, Seilrollen, Eisgeräte/Eispickel, Eisschrauben, Steigeisen, Anschlageinrichtungen, Verteilerplatten), Prüfintervall (vorbelegt 12 Monate), Lebensdauer (vorbelegt 10 Jahre), Lebensdauer ab Produktionsdatum oder Erstnutzung (max. 5 Jahre Lagerung), Gebrauchsanleitung, Symbolbild, Notizen.
- **Inventar:** Kategorie-Filter mit Stückzahl je Kategorie.
- **Produktseite:** ganz oben „Bearbeiten“ und „Code / Seriennr. scannen“. Die Erstnutzung ist mit dem heutigen Datum vorbelegt und änderbar.
- **Massenscan:** Mehrere gleiche Produkte können ohne Seriennummer angelegt werden. Auf der Produktseite startet „Massenscan: N ohne Seriennr.“ die Kamera (oder im Inventar mehrere auswählen → „Seriennummern scannen“). Jeder Scan (Barcode, QR oder Text) gibt dem nächsten Produkt seine Seriennummer. Es werden keine neuen Produkte angelegt.

## Platz je Person und Kost

- Jeder Standort hat unter **Beamte** nach den Modulen den Ordner **Kost** mit den Plätzen **K1–K10** (bei HQ **K1–K20**). Anlegen: Verwaltung → „Ordnerstruktur an allen Standorten anlegen“.
- **Team & Rechte:** Name und E-Mail stehen oben über die ganze Breite. Darunter: **Rechte**, **Standort** (alle oder ein Hauptstandort) und **Platz** (A1–D30 aus den Modulen oder K1–K10).
- **Person einladen:** Standort und Platz lassen sich schon bei der Einladung festlegen. Sie gelten automatisch, sobald sich die Person registriert.
- Für den Platz einmal **supabase/platz.sql** in Supabase ausführen.

## Ortsauswahl als Ordnerbaum

Wo ein Ort oder Platz gewählt wird, öffnet ein Knopf eine aufklappbare Ordnerstruktur. Das gilt für den Standort und Platz einer Person, für Ausgabe und Verleih, für „Verschieben“ und „Zusammenführen“ sowie für das Löschen eines Ortes. Alles ist zuerst zugeklappt. Mit dem Pfeil klappt man auf, ein Tipp auf den Namen wählt den Ort aus. Oben gibt es ein Suchfeld, z. B. „A12“ oder „K3“.

## Ausgabeschein erstellen

Unter Ausgabe gibt es oben den Knopf „Ausgabeschein erstellen“. Auch „Ausgabeschein“ bei einer Ausgabe und in der Auswahlleiste im Inventar öffnet ihn.
- Von und An: Jeder Standort und jeder Platz ist wählbar (A1–D30, K1–K20), jeweils mit einem optionalen Namen.
- Dazu kommen das Übergabedatum, eine Nummer und eine Notiz.
- Produkte werden angehakt: Alles am „Von“-Ort wird vorgeschlagen, sonst über die Suche.
- Ausgabe als PDF (teilen/senden oder herunterladen), Drucken, Excel (CSV), Word (.doc) oder E-Mail-Text.
- Die PDF-Bibliothek liegt in `vendor/pdf` (jsPDF, MIT-Lizenz).

## Inventar: Aktivität, Kategorien, Bilder

- „Aktivität (14 Tage)“ zeigt alles, was mit Produkten passiert ist: angelegt, umgelagert, an Person, Ausgabe, angekommen, Verleih, zurück, Bestand und Prüfung. Die neuesten Einträge stehen oben, nach Tag gruppiert.
- Mehrere gleiche Produkte mit derselben Aktivität stehen in einer Zeile. Ein Tipp darauf öffnet die Liste.
- Die Produktliste ist nach den Kategorien des Produktkatalogs sortiert, mit Zwischenüberschriften.
- Hat ein Produkt kein eigenes Bild, wird das Bild aus dem Produktkatalog gezeigt. Das gilt auch in Ordnern und bei Personen.

## Einräumen direkt in den Standort

Beim Einräumen angekommener Produkte ist der Ort selbst schon vorausgewählt, z. B. „Alpinlager (direkt hier)“. Ein Tipp auf „Einräumen“ genügt. Wer es genauer will, wählt darunter einen Unterordner.
Dafür einmal `supabase/einraeumen.sql` im Supabase SQL Editor ausführen (neue Spalte `sorted_at`, angepasstes `pb_put_away`).

## Inventar: vier Suchfelder

1. **Standort**: alle Standorte oder einer davon (nur die Hauptstandorte).
2. **Ordner**: die Ordnerstruktur des gewählten Standorts als aufklappbarer Baum, mit Suche (z. B. „A5“ oder „K3“).
3. **Kategorie**: wie bisher, mit Stückzahl.
4. **Art der Verwendung**: Lagerbestand, persönlich zugewiesen, unterwegs, verliehen, noch einzuräumen.

## Kategorien selbst anpassen

Unter Verwaltung › Katalog › **„Kategorien bearbeiten“** kann der Gesamtadmin Kategorien umbenennen, löschen und neue hinzufügen. Kategorien stehen überall alphabetisch (Katalog, Inventar, Auswahllisten), „Sonstiges“ immer zuletzt. Beim Umbenennen bekommen alle Produkte und Katalogeinträge den neuen Namen. „Standardliste wiederherstellen“ setzt die ursprüngliche Liste zurück. Gespeichert wird die Liste in `pb_settings` unter dem Schlüssel `categories`. Dafür ist kein SQL-Skript nötig.

## Team & Rechte: übersichtlich

Die Personen sind nach Rechten gruppiert (Wartet auf Freigabe, Gesamtadmin, Standortverantwortliche, Ausgabeberechtigte, Einsatzbeamte, Nur lesen). Jede Gruppe lässt sich auf- und zuklappen. Innerhalb einer Gruppe ist alphabetisch nach Nachnamen sortiert, und der Nachname steht vorne. Ab sechs Personen gibt es oben ein Suchfeld.

## Produktkatalog als Ordner

Im Produktkatalog („+ Ausrüstung“ und Verwaltung › Katalog) steht jede Kategorie als zugeklappter Ordner mit Anzahl, z. B. Gurte, Karabiner, Seile. Ein Tipp öffnet die Kacheln mit Fotos. Die Suche öffnet automatisch die Ordner mit Treffern. Die Ordner stehen alphabetisch, „Sonstiges“ zuletzt.

## Inventar: Kategorien als Ordner

In der Produktliste ist jede Kategorie ein zugeklappter Ordner mit Stückzahl und einem roten Punkt, wenn etwas überfällig oder gesperrt ist. Ein Tipp öffnet ihn. Bei einer Suche oder einem Kategorie-Filter sind die Ordner automatisch offen.

## Ausgabe statt persönlich zuweisen, Rücknahme

- **Persönlich zuweisen** (Ausgabe → „Persönlich zuweisen“): nur Personen sind wählbar. Hat die Person einen eigenen Ordner (z. B. Gertschi → HQ › Beamte › Kost › K1), kommen die Produkte in diesen Ordner und gelten als ihr persönlich zugewiesen – bei der Person, im Ordner und im Inventar („Persönlich zugewiesen: Gertschi“). Produkte in Personen-Ordnern zählen nicht zum Lagerbestand. Auch direkt bei der Person: „Persönlich zuweisen …“.
- Früher direkt zugewiesene Produkte: Person öffnen → „Alle nach … übernehmen“.
- Ordneransicht: In einem Personen-Ordner steht „Persönlich zugewiesen an …“. Übergeordnete Ordner (Beamte, Kost) zeigen keine Personenliste und keine Produkte der Unterordner mehr, nur die Unterordner mit Anzahl.
- **Zurücknehmen** (Ausgabe → Ausgeben / Zurücknehmen): Produkte scannen, „Zurück nach“ ist mit dem Ort vorbelegt, von dem sie ausgegeben wurden. Wird sofort gebucht und steht im Verlauf als „Rücknahme“. Erlaubt für Ausgabeberechtigte, Standortverantwortliche und Gesamtadmin, wenn das Produkt am eigenen Standort liegt oder von dort ausgegeben wurde. **Einmal `supabase/ruecknahme-sets.sql` ausführen.**
- Verlauf eines Produkts: statt der laufenden Ausgabe-Nummer des ganzen Programms steht „1. Ausgabe“, „2. Ausgabe“ … dieses Produkts.

## Sets als ein Artikel, Massenset

- Ein Set steht in allen Listen als **ein** Artikel: der Hauptartikel (z. B. Ski) mit „🔗 mit Bindung“. Die übrigen erscheinen erst wieder einzeln, wenn das Set aufgelöst wird. Hauptartikel ist das Produkt, von dem aus das Set gebildet wurde (Spalte `pb_sets.lead_id`, kommt mit `ruecknahme-sets.sql`; ohne sie gilt der erste Name im Set-Namen).
- Set bilden: oben **scannen** (QR-Code, NFC, Kamera) oder Name/Seriennummer tippen; darunter die Produkte am selben Ort nach Kategorie in aufklappbaren Ordnern.
- **Massenset** (Inventar → „🔗 Massenset“ oder im Set-Formular): zwei Produkte festlegen, z. B. Hüftgurt + Beinschlaufen, dann abwechselnd scannen – je zwei werden sofort ein Set, mit „Rückgängig“.

## Ordner und Lager: Produkte nach Kategorien

In jedem Ordner (Startseite → Lager, Inventar → Ordner, Ordner-Details) stehen die Produkte in aufklappbaren Kategorie-Ordnern, Kategorien und Artikel alphabetisch.

## Empfang bestätigen: nur Zuständige des Ziel-Standorts

Eine Ausgabe an einen anderen Standort bestätigen **nur Ausgabeberechtigte und Standortverantwortliche, die dem Ziel-Standort zugeordnet sind** (Team & Rechte → Standort). Der Gesamtadmin kann nicht bestätigen, ohne Ausnahme. Sind beim Ort ausdrücklich Zuständige eingetragen, dürfen nur diese. Zurücknehmen einer noch nicht bestätigten Ausgabe und das Einräumen bleiben wie bisher. **Einmal `supabase/empfang-bestaetigen.sql` ausführen.**
