<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { G_CODES, M_CODES } from '../lib/gcode/reference';
import { AXIS_ROLES, codeKey, sortCodes, type MachineCode } from '../lib/gcode/machine';
import { loadMachines, session } from '../stores/session';

const route = useRoute();
const router = useRouter();
// Kurzreferenz allgemein (0) oder für eine Maschine mit eigener Tabelle
const machineId = ref(Number(route.query.maschine) || 0);
onMounted(() => loadMachines());
watch(machineId, (id) => router.replace({ query: id ? { maschine: String(id) } : {} }));

const machine = computed(() => session.machines.find((m) => m.id === machineId.value) ?? null);
const sorted = (list: MachineCode[]) => {
  const copy = [...list];
  sortCodes(copy);
  return copy;
};
const gCodes = computed(() => {
  const m = machine.value;
  if (!m?.codes.length) return G_CODES.map((c) => ({ ...c, effect: '' }));
  return sorted(m.codes).filter((c) => codeKey(c.code).startsWith('G')).map((c) => ({ code: codeKey(c.code), text: c.text, only: undefined, effect: c.effect }));
});
const mCodes = computed(() => {
  const m = machine.value;
  if (!m?.codes.length) return M_CODES.map((c) => ({ ...c, effect: '' }));
  return sorted(m.codes).filter((c) => codeKey(c.code).startsWith('M')).map((c) => ({ code: codeKey(c.code), text: c.text, only: undefined, effect: c.effect }));
});
const featureList = computed(() => {
  const f = machine.value?.features;
  if (!f) return [];
  const out: string[] = [];
  if (f.y_axis) out.push('Y-Achse');
  if (f.c_axis) out.push('C-Achse');
  if (f.live_tools) out.push('Angetriebene Werkzeuge');
  if (f.sub_spindle) out.push('Gegenspindel');
  if (f.c_axis_sub) out.push('Gegenspindel als C-Achse');
  if (f.b_axis) out.push('Schwenkkopf / 5 Achsen');
  if ((f.channels ?? 1) > 1) out.push(`${f.channels} Kanäle`);
  return out;
});
</script>

<template>
  <div class="max-w-5xl mx-auto p-3 sm:p-6 space-y-5">
    <h1 class="text-xl font-bold">Hilfe</h1>

    <section class="card p-5 space-y-2 text-sm text-slate-700">
      <h2 class="font-bold text-base text-slate-900">So funktioniert der Ablauf</h2>
      <ol class="list-decimal pl-5 space-y-1">
        <li><b>Maschinen anlegen</b> (einmalig): Art, Steuerung, Dateiendung und eine Programmvorlage – optional eine Grundbelegung
          (Werkzeuge, die meist eingerüstet bleiben).</li>
        <li><b>Werkzeugbestand</b> unter „Werkzeuge“: alle Werkzeuge der Werkstatt, unabhängig von der Maschine. Er kann auch nach und nach
          aus den Rüstplänen wachsen („In den Bestand aufnehmen“).</li>
        <li><b>Werkstoffe</b>: rund 80 gängige Stähle, Werkzeug- und Edelstähle, Guss, Aluminium, Kupfer/Messing/Bronze, Titan und Kunststoffe
          mit Dichte sind schon angelegt. Eigene Werkstoffe (z. B. Handelsnamen) lassen sich ergänzen; unter „Weitere Bezeichnungen“
          eingetragene Namen (V2A, GG25, Ms58 …) findet die Suche im Auftrag ebenfalls.</li>
        <li><b>Auftrag anlegen</b>: Teil, Zeichnungsnummer, Kunde, Stückzahl, Termin – und die <b>technische Zeichnung</b> hochladen
          (einfach die PDF auf die Auftragsliste oder in den Auftrag ziehen). Der Auftrag zeigt eine Übersicht aus Kacheln – Auftragsdaten,
          Zeichnung, 3D-Modell, CNC-Programme, Rüstpläne, Messprogramme, Fotos &amp; Dokumente; ein Klick auf eine Kachel zeigt nur diesen Teil.
          Welche Kachel ein Anhang bekommt, bestimmt seine Art (Zeichnung, 3D-/CAD-Modell, sonst Fotos &amp; Dokumente).</li>
        <li><b>Messprogramme:</b> DeMeet-Programme (*.amp) in der Kachel „Messprogramme“ hochladen oder einfach auf den Auftrag ziehen.
          Ändert sich das Programm, „Neue Version“ wählen und kurz notieren, was geändert wurde – alte Versionen bleiben herunterladbar.
          Der Inhalt ist vom Hersteller verschlüsselt und lässt sich hier nicht bearbeiten; die App verwaltet die Datei samt Versionen.
          Fotos der Aufspannung, Prüfpläne oder Messprotokolle über die Büroklammer (oder per Ziehen auf das Messprogramm) als Unterlage
          ablegen – für alle Versionen oder für eine bestimmte, z. B. „Messprotokoll Erstmuster“ zu Version 2.</li>
        <li><b>3D-Modelle ansehen und messen:</b> STEP-/IGES-Dateien (<code>.step .stp .iges .igs .brep</code>) am Auftrag öffnen sich in der 3D-Ansicht.
          Drehen mit der linken, Verschieben mit der rechten Maustaste, Mausrad zoomt; Doppelklick setzt den Drehpunkt.
          Werkzeuge: <b>Ø / Radius</b> – auf eine Bohrung, Welle, Fase, Rundung oder Kreiskante klicken (Kegel liefert den Winkel, Bögen den Radius,
          eine gerade Kante ihre Länge);
          <b>Abstand</b> – zwei Flächen, Kanten, Bohrungen oder Ecken nacheinander anklicken (Fläche–Fläche, Kante–Kante, Achsabstand,
          Kreismitte–Kante, Achse–Fläche, Bohrungstiefe, Winkel);
          <b>Punkt–Punkt</b> – zwei Eckpunkte oder Punkte auf Kanten mit ΔX/ΔY/ΔZ.
          Unten links stehen Abmessungen, <b>Volumen, Oberfläche und Gewicht</b>. Das Gewicht rechnet mit der Dichte des Werkstoffs,
          der im Auftrag gewählt ist: Im Feld „Werkstoff“ Nummer oder Namen tippen (1.4301, V2A, AlMgSi1, POM …) und den Vorschlag
          aus der Werkstoffliste übernehmen. Steht dort ein Werkstoff, der nicht in der Liste ist, gibt es kein Gewicht – dann den
          Werkstoff unter „Werkstoffe“ anlegen. Die Abweichung zum exakten CAD-Volumen liegt unter 0,2 %. Das Gewicht steht auch am
          Anhang im Auftrag und in der Auftragsliste (je Stück und mit der Stückzahl). Das Volumen wird beim ersten Öffnen
          des Auftrags im Hintergrund berechnet. Steht das Gewicht schon in der Zeichnung, in den Auftragsdaten den Haken
          „Gewicht aus 3D-Modell übernehmen“ entfernen und das Gewicht je Stück von Hand eintragen.
          Das Achsenkreuz unten rechts zeigt, wohin X, Y und Z in der aktuellen Ansicht zeigen (X rot, Y grün, Z blau) – danach richten sich ΔX/ΔY/ΔZ.
          Kanten werden blau hervorgehoben, sobald die Maus in ihrer Nähe ist – sie haben Vorrang vor der Fläche dahinter. Gemessen wird an den echten CAD-Flächen, nicht am Dreiecksnetz – die Werte sind exakt.
          Dazu Standardansichten, „Durchsichtig“ für innenliegende Bohrungen und ein Schnitt in X/Y/Z mit Schieberegler. Esc bricht eine Messung ab.
          Die Vorschau neben dem Auftrag lässt sich mit dem X schließen und über „Vorschau einblenden“ oder das Auge am Anhang wieder öffnen.</li>
        <li><b>Programme im Auftrag anlegen</b> – je Arbeitsgang (OP10, OP20 …) ein NC-Programm oder ein Mazatrol-Einrichteblatt.
          Vorhandene NC-Dateien lassen sich in den Auftrag ziehen.</li>
        <li><b>Im Büro schreiben:</b> Bausteine einfügen, Code anpassen. Fehler und Auffälligkeiten erscheinen sofort im Reiter „Prüfung“ und als Markierung im Editor.
          Die Bereiche Code, Simulation, Zeichnung und Details (Prüfung, Rüstplan, Laufzeit, Programmdaten, Versionen) lassen sich oben einzeln
          ein- und ausblenden; die Trennlinien dazwischen sind verschiebbar, die Details lassen sich unter oder neben die Simulation setzen.
          Die Aufteilung merkt sich der Browser. Die Zeichnung kann auch in einem eigenen Fenster auf dem zweiten Bildschirm geöffnet werden.</li>
        <li><b>Rüstplan:</b> Im Editor unter „Rüstplan“ festlegen, welches Werkzeug auf welchem Platz sitzt. „Aus Programm übernehmen“
          legt die Plätze aus den T-Wörtern an und liest die Bezeichnung aus dem Kommentar, z. B. <code>T0505 (BOHRER D5 ANGETRIEBEN)</code> –
          passt ein Werkzeug aus dem Bestand, wird es vorgeschlagen. „Kopieren von …“ übernimmt den Plan eines ähnlichen Teils.
          Die Prüfung warnt bei nicht belegten Plätzen und bei angetriebenen Werkzeugen ohne angetriebenen Halter; Art und Ø steuern die Abtragsdarstellung (bei Stechwerkzeugen gilt das Feld als Schneidenbreite, Bezugspunkt ist die teileseitige Ecke, die Schneide reicht also Richtung Futter).</li>
        <li><b>Verfahrwege prüfen:</b> Simulation abspielen oder Satz für Satz durchgehen; ein Klick auf eine Bahn springt zur Zeile im Code.</li>
        <li><b>Freigeben &amp; übertragen:</b> Status auf „Freigegeben“ setzen, Datei herunterladen (USB-Stick/Netzlaufwerk) und Rüstblatt drucken – im Programm über „Mehr“ oder im Auftrag unter „Rüstpläne“ für einzelne oder alle Programme auf einmal (je Programm eine Seite); dort lässt sich auch die Werkzeugliste gesamt drucken.</li>
        <li><b>Per FTP an die Maschine:</b> Einmal unter <RouterLink to="/maschinen" class="text-sky-700 hover:underline">Maschinen</RouterLink> → „FTP zur Steuerung“
          Adresse, Benutzer und Kennwort eintragen, „Verbindung testen“, mit „Wählen“ den Programmordner aussuchen, „Aktiv“ anhaken und speichern.
          Danach gibt es im Editor „An Maschine“: Die App zeigt vorher, ob die Datei an der Maschine neu ist, genau so schon dort liegt oder
          einer älteren Version entspricht. Passt sie zu keiner Version, wurde sie wahrscheinlich an der Steuerung geändert – dann erst die
          Unterschiede ansehen und den Stand der Maschine bei Bedarf in den Editor holen und speichern, bevor man überschreibt.
          „Von Maschine holen“ gibt es im Editor unter „Mehr“ und im Auftrag bei den CNC-Programmen.
          Sicherungen: Die App meldet auch ähnliche Dateien an der Maschine (O1001, O1001.NC, o01001.nc oder eine andere Datei mit O1001
          im Kopf) – dann besser „Diesen Namen verwenden“, damit keine zwei Stände desselben Programms in der Steuerung liegen.
          Übertragen wird erst nach dem Bestätigungsfenster mit Prüfliste und Häkchen; nicht freigegebene Programme, Fehler in der Prüfung
          und ein Dateiname mit anderer O-Nummer werden rot hervorgehoben, archivierte Programme gar nicht gesendet.</li>
        <li><b>Wiederholauftrag:</b> Kommt das Teil wieder, im alten Auftrag auf „Wiederholauftrag“ klicken – Programme mit Rüstplan, Zeichnungen und Messprogramme (mit Unterlagen) werden übernommen.</li>
      </ol>
    </section>

    <section class="card p-5 text-sm text-slate-700 space-y-2">
      <h2 class="font-bold text-base text-slate-900">Bausteine</h2>
      <p>
        Bausteine sind fertige Code-Stücke, die im Editor über „Baustein“ hinter der Cursorzeile eingefügt werden. Das Menü zeigt nur,
        was zur Maschine passt (Drehen/Fräsen, angetriebene Werkzeuge) und lässt sich durchsuchen. Je Baustein lässt sich festlegen,
        welche Maschinen ihn verwenden dürfen – z. B. drei baugleiche Drehmaschinen mit denselben M-Codes; ohne Auswahl gilt er für alle.
        Unter <RouterLink to="/bausteine" class="text-sky-700 hover:underline">Bausteine</RouterLink> lassen sich die mitgelieferten ändern und eigene anlegen;
        schneller geht es im Editor: Zeilen markieren → „Baustein“ → „Markierung als Baustein speichern“.
      </p>
      <ul class="list-disc pl-5 space-y-1">
        <li><b>Am einfachsten:</b> Code in einen neuen Baustein hineinkopieren. Beim Einfügen kommt er so ins Programm, die Zahlen ändert man von Hand.</li>
        <li><b>Mit Eingabefeldern:</b> Zahlen, die jedes Mal anders sind, durch <code class="bg-amber-100 px-1 rounded">??</code> ersetzen
          (Zahl markieren → „Eingabefeld ??“). Beim Einfügen ist das erste Feld markiert und mit „Wert eingeben“ beschriftet – einfach tippen,
          mit <kbd class="px-1 border rounded bg-white">Tab</kbd> zum nächsten Feld, <kbd class="px-1 border rounded bg-white">Umschalt</kbd>+<kbd class="px-1 border rounded bg-white">Tab</kbd> zurück.
          Ein vergessenes <code class="bg-amber-100 px-1 rounded">??</code> meldet die Prüfung als Fehler.</li>
        <li class="pt-1 list-none -ml-5 text-slate-500">Für Fortgeschrittene:</li>
        <li><code class="bg-slate-100 px-1 rounded">{Anfahren Ø:52.}</code> ist ein Platzhalter: Beim Einfügen fragt ein Fenster den Wert ab, „52.“ ist die Vorgabe.
          Gleiche Bezeichnung heißt gleicher Wert. Hat die Vorgabe einen Dezimalpunkt, bekommt eine eingegebene ganze Zahl ihn auch (52 → 52.).</li>
        <li>Platzhalter mit Werkzeug (Vorgabe wie <code class="bg-slate-100 px-1 rounded">T0202</code>) schlagen die Werkzeuge aus dem Rüstplan vor;
          ein Platzhalter „Bezeichnung“ wird dann mit dem Werkzeugnamen gefüllt.</li>
        <li><code class="bg-slate-100 px-1 rounded">{@live_tool_cw:M13}</code> setzt den Code aus der Code-Tabelle der Maschine ein (hier: angetriebenes Werkzeug Rechtslauf),
          sonst den Ersatz nach dem Doppelpunkt. Bleibt die Zeile dadurch leer, fällt sie weg.</li>
        <li><b>Rechnen und wiederholen:</b> <code class="bg-slate-100 px-1 rounded">{=Startwinkel C + i * 360 / Anzahl Bohrungen}</code> rechnet mit den Werten
          anderer Platzhalter (+ − * / %, Klammern; Ergebnis auf 3 Stellen, ganze Zahlen mit Punkt: 90.).
          <code class="bg-slate-100 px-1 rounded">{*Anzahl Bohrungen - 1}</code> am Zeilenanfang wiederholt die Zeile so oft, i zählt dabei 1, 2, 3 …
          So arbeitet der Baustein „Bohrbild stirnseitig G83“: Anzahl, Lochkreis und Startwinkel eingeben, die C-Positionen rechnet er selbst
          (5 Bohrungen ab 0° → C72. C144. C216. C288.).</li>
        <li>Gelöschte Standardbausteine holt „Standard wiederherstellen“ zurück, geänderte setzt der Pfeil am Baustein zurück.</li>
      </ul>
    </section>

    <section class="card p-5 text-sm text-slate-700 space-y-2">
      <h2 class="font-bold text-base text-slate-900">Mazatrol-Einrichteblatt</h2>
      <p>
        Mazatrol-Programme sind an der Maschine in Einheiten aufgebaut (MATERIAL, BAR, CPY, THREAD … bzw. COMMON, WPC, POCKET, DRILLING …),
        jede mit einer Werkzeugsequenz (SNo.) und einer Formsequenz (FIG). Genau so ist das Einrichteblatt aufgebaut:
        im Büro anhand der Zeichnung ausfüllen, im Querformat drucken und an der Steuerung abtippen.
      </p>
      <ul class="list-disc pl-5 space-y-1">
        <li>Alle Felder sind freie Eingaben. Beim Tippen erscheinen Vorschläge (z. B. OUT/IN/FACE, LIN/TPR/CW/CCW, GENERAL/GROOVE …).</li>
        <li><kbd>Enter</kbd> springt in die nächste Werkzeug- bzw. Formzeile und legt bei Bedarf eine neue an.</li>
        <li>Neue Einheiten werden vor END eingefügt; mit <b>+</b> an einer Einheit direkt danach.</li>
        <li>Unter „Hinweis“ (Sprechblase) kann man je Einheit eine Notiz für den Werker hinterlegen – sie wird mitgedruckt.</li>
      </ul>
      <p class="text-amber-800">
        Eine Mazatrol-Datei (.PBG/.MZT) erzeugt die App nicht: das Format ist nicht offen und unterscheidet sich je Steuerungsgeneration.
        Die Feldnamen können je nach Generation leicht abweichen. Echte Mazatrol-Sicherungen lassen sich aber als Anhang am Auftrag ablegen.
        Kann die Mazak EIA/ISO, ist ein normales NC-Programm die Alternative – dann mit Simulation.
      </p>
    </section>

    <section class="card p-5 text-sm text-slate-700">
      <h2 class="font-bold text-base text-slate-900 mb-2">Tastenkürzel</h2>
      <div class="grid sm:grid-cols-2 gap-x-6 gap-y-1">
        <div><kbd>Strg</kbd>+<kbd>S</kbd> Speichern</div>
        <div><kbd>Strg</kbd>+<kbd>F</kbd> Suchen / Ersetzen</div>
        <div><kbd>Strg</kbd>+<kbd>Z</kbd> / <kbd>Strg</kbd>+<kbd>Y</kbd> Rückgängig / Wiederholen</div>
        <div><kbd>Leertaste</kbd> Simulation starten/anhalten (Anzeige angeklickt)</div>
        <div><kbd>←</kbd> / <kbd>→</kbd> Simulation Satz zurück / vor</div>
        <div>Doppelklick in die Anzeige: Ansicht einpassen</div>
      </div>
    </section>

    <section class="card p-5 text-sm text-slate-700 space-y-1">
      <h2 class="font-bold text-base text-slate-900 mb-2">Was die Simulation kann – und was nicht</h2>
      <p>Dargestellt werden die programmierten Bahnen der Werkzeugspitze: Eilgang (rot gestrichelt) und Vorschub (farbig je Werkzeug), Kreisbögen mit I/J/K oder R, Bohrzyklen G81–G89 sowie die Fanuc-Drehzyklen G70–G76 und G90/G92/G94 (System A) bzw. G77/G78/G79 (System B) in vereinfachter Form.</p>
      <p>Je Maschine lassen sich unter „Maschinen“ die <b>Achsen</b> (mit Verfahrbereich) und eine <b>G-/M-Code-Tabelle</b> hinterlegen. Dann erklärt der Editor beim Überfahren die Codes so, wie sie an dieser Maschine gemeint sind, und warnt bei Codes, Achsen oder Werten, die es dort nicht gibt. Die Wirkung eines Codes (z. B. „Frässpindel Rechtslauf“, „Programmende“) fließt in die Prüfung ein.</p>
      <p><b>Angetriebene Werkzeuge &amp; C-Achse (Drehen):</b> C-Positionierung (C absolut, H inkremental), Y-Achse, stirnseitiges und radiales Bohren (G83–G85 bzw. G87–G89),
        Polarkoordinaten-Interpolation (G12.1/G13.1, X als Durchmesser, C als virtuelle Achse in mm) und Zylinderinterpolation (G7.1 C&lt;Radius&gt;, C in Grad) werden gerechnet.
        Dafür gibt es die Ansichten <b>Stirnseite</b>, <b>Mantel</b> (abgewickelt) und <b>3D</b>. Welche Achse die C-Achse ist, kommt aus den Achsen der Maschine (Art „Rundachse Hauptspindel“).
        Gefräste Konturen erscheinen als Bahnen, der Abtrag bleibt beim Drehen eine Näherung im X/Z-Schnitt.</p>
      <p><b>Fertigteil (3D-Modell):</b> Liegt am Auftrag ein STEP-/IGES-Modell, zeigt die Simulation es als grüne Kontur – so sieht man,
        ob die Bahnen das Fertigteil treffen oder Aufmaß stehen bleibt. Beim Drehen ist es der Schnitt durch die Drehachse: Die Achse wird
        aus dem Modell erkannt, Z0 liegt an der rechten Planfläche; für die zweite Seite „Teil umgedreht“ anhaken, in der Gegenspindel wird
        es automatisch umgedreht. Beim Fräsen unter „Modell“ einstellen, welche Modellachse nach oben zeigt und wo am Modell der
        Nullpunkt liegt (z. B. links vorne oben oder Mitte oben), dazu ein Versatz. Die Einstellung wird mit dem Programm gespeichert.</p>
      <p><b>Gegenspindel:</b> Ein M-Code mit der Wirkung „Gegenspindel wählen“ schaltet die Simulation auf das Werkstück in der Gegenspindel um („Hauptspindel wählen“ zurück).
        Die Achse mit der Art „Verfahrachse Gegenspindel“ bewegt das Gegenspindelfutter; ihr Wert gilt als Lage der Futter-Stirnseite in Z der Hauptspindel und wird in der Drehansicht mitgezeichnet.
        Die Teillänge kommt aus dem letzten Abstechschnitt. Im Viewer lässt sich zwischen Haupt- und Gegenspindel umschalten, beim Abspielen wechselt die Ansicht automatisch.
        Ob die Rückseite mit gespiegeltem Z programmiert wird (Z0 an der Stirnseite, Z− zum Futter), stellt man an der Maschine unter „Ausstattung“ ein.
        An der Gegenspindel wird das Teil als Rohteil im vollen Durchmesser gezeigt, die Kontur der Vorderseite wird nicht übernommen.</p>
      <p>Der „Abtrag“ ist eine schnelle 2D-Näherung (Drehen im Schnitt X/Z, Fräsen von oben) und zeigt, ob die Kontur ungefähr stimmt. Beim Drehen wird die Schneide als Rechteck ab dem programmierten Punkt angenommen (Breite = 2 × Eckenradius bzw. Stechbreite), ohne Schneidenradiuskorrektur. Die Gegenspindel beginnt nach dem Abstechen mit dem gewendeten Teil samt Hauptspindel-Abtrag.</p>
      <p><b>Abtrag in 3D:</b> Auch die 3D-Ansicht zeigt das Werkstück mit Abtrag – beim Abspielen mitlaufend. Beim Drehen wird die Kontur
        aus „Drehen X/Z“ rotiert; fräst das Programm mit Fräser in Z auf der Stirnseite (G17, Stirnbohrzyklen), entsteht ein Höhenfeld
        von vorn: Taschen, Konturen und Bohrungen der Stirnseite sind dann zu sehen, Einstiche hinter Absätzen und Mantelbearbeitung nicht
        (dafür „Drehen X/Z“ und „Mantel“). An der Fräsmaschine ist es die Bearbeitung von oben (2,5D). Tiefer liegende Flächen werden
        dunkler dargestellt; das grüne Fertigteil liegt als Kanten darüber. Auflösung je nach Rohteilgröße etwa 0,1–0,35 mm – eine
        Sichtprüfung, kein Maßmodell.</p>
      <p class="text-amber-800">Nicht berücksichtigt: Werkzeug- und Schneidenradiuskorrekturen, Nullpunktverschiebungen, Unterprogramme, Sprünge/Schleifen (GOTO, WHILE) und herstellerspezifische Zyklen – einfache Variablen (#100=40.) und Ausdrücke ([#1*2]) werden ausgerechnet (z. B. Siemens CYCLE…). Das Einfahren an der Maschine ersetzt die Simulation nicht.</p>
    </section>

    <section class="card p-5">
      <div class="flex flex-wrap items-center gap-2 mb-3">
        <h2 class="font-bold text-base text-slate-900 mr-auto">
          Kurzreferenz G-/M-Codes {{ machine ? `– ${machine.name}` : '(Fanuc/ISO)' }}
        </h2>
        <select v-model.number="machineId" class="input !w-auto !py-1 text-sm">
          <option :value="0">Allgemein (Fanuc/ISO)</option>
          <option v-for="m in session.machines" :key="m.id" :value="m.id">{{ m.name }}</option>
        </select>
      </div>
      <p v-if="machine && !machine.codes.length" class="text-xs text-slate-500 mb-2">
        Für {{ machine.name }} ist keine eigene Code-Tabelle hinterlegt – es gilt die allgemeine Kurzreferenz.
      </p>
      <div v-if="machine && (machine.axes.length || featureList.length)" class="mb-4 text-sm">
        <div v-if="machine.axes.length" class="flex flex-wrap gap-x-5 gap-y-1">
          <span v-for="a in machine.axes" :key="a.letter">
            <b class="font-mono text-emerald-700">{{ a.letter }}</b> {{ a.name || AXIS_ROLES[a.role] }}
            <span v-if="a.min !== null || a.max !== null" class="text-slate-400">({{ a.min ?? '…' }} bis {{ a.max ?? '…' }})</span>
          </span>
        </div>
        <div v-if="featureList.length" class="text-xs text-slate-500 mt-1">Ausstattung: {{ featureList.join(' · ') }}</div>
      </div>
      <div class="grid md:grid-cols-2 gap-x-8 text-sm">
        <table class="w-full">
          <tbody>
            <tr v-for="c in gCodes" :key="c.code" class="border-t border-slate-100">
              <td class="py-1 pr-3 font-mono font-bold text-blue-700 align-top w-14">{{ c.code }}</td>
              <td class="py-1 text-slate-700">{{ c.text }}<span v-if="c.only" class="text-slate-400"> ({{ c.only === 'lathe' ? 'Drehen' : 'Fräsen' }})</span></td>
            </tr>
          </tbody>
        </table>
        <table class="w-full self-start">
          <tbody>
            <tr v-for="c in mCodes" :key="c.code" class="border-t border-slate-100">
              <td class="py-1 pr-3 font-mono font-bold text-fuchsia-700 align-top w-14">{{ c.code }}</td>
              <td class="py-1 text-slate-700">{{ c.text }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
@reference "../index.css";
kbd {
  @apply font-mono text-xs bg-slate-100 border border-slate-300 rounded px-1.5 py-0.5;
}
</style>
