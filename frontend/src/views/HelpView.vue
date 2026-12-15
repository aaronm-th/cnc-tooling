<script setup lang="ts">
import { G_CODES, M_CODES } from '../lib/gcode/reference';
</script>

<template>
  <div class="max-w-5xl mx-auto p-3 sm:p-6 space-y-5">
    <h1 class="text-xl font-bold">Hilfe</h1>

    <section class="card p-5 space-y-2 text-sm text-slate-700">
      <h2 class="font-bold text-base text-slate-900">So funktioniert der Ablauf</h2>
      <ol class="list-decimal pl-5 space-y-1">
        <li><b>Maschinen anlegen</b> (einmalig): Art, Steuerung, Dateiendung, Werkzeugliste und eine Programmvorlage.</li>
        <li><b>Auftrag anlegen</b>: Teil, Zeichnungsnummer, Kunde, Stückzahl, Termin – und die <b>technische Zeichnung</b> hochladen
          (einfach die PDF auf die Auftragsliste oder in den Auftrag ziehen).</li>
        <li><b>Programme im Auftrag anlegen</b> – je Arbeitsgang (OP10, OP20 …) ein NC-Programm oder ein Mazatrol-Einrichteblatt.
          Vorhandene NC-Dateien lassen sich in den Auftrag ziehen.</li>
        <li><b>Im Büro schreiben:</b> Bausteine einfügen, Code anpassen. Fehler und Auffälligkeiten erscheinen sofort im Reiter „Prüfung“ und als Markierung im Editor.
          Die Zeichnung lässt sich rechts statt der Simulation einblenden („Zeichnung“) oder in einem eigenen Fenster auf dem zweiten Bildschirm öffnen.</li>
        <li><b>Verfahrwege prüfen:</b> Simulation abspielen oder Satz für Satz durchgehen; ein Klick auf eine Bahn springt zur Zeile im Code.</li>
        <li><b>Freigeben &amp; übertragen:</b> Status auf „Freigegeben“ setzen, Datei herunterladen (USB-Stick/Netzlaufwerk) und Rüstblatt drucken.</li>
        <li><b>Wiederholauftrag:</b> Kommt das Teil wieder, im alten Auftrag auf „Wiederholauftrag“ klicken – Programme und Zeichnungen werden übernommen.</li>
      </ol>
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
      <p>Der „Abtrag“ ist eine schnelle 2D-Näherung (Drehen im Schnitt X/Z, Fräsen von oben) und zeigt, ob die Kontur ungefähr stimmt.</p>
      <p class="text-amber-800">Nicht berücksichtigt: Werkzeug- und Schneidenradiuskorrekturen, Nullpunktverschiebungen, Unterprogramme, Makros/Variablen und herstellerspezifische Zyklen (z. B. Siemens CYCLE…). Das Einfahren an der Maschine ersetzt die Simulation nicht.</p>
    </section>

    <section class="card p-5">
      <h2 class="font-bold text-base text-slate-900 mb-3">Kurzreferenz G-/M-Codes (Fanuc/ISO)</h2>
      <div class="grid md:grid-cols-2 gap-x-8 text-sm">
        <table class="w-full">
          <tbody>
            <tr v-for="c in G_CODES" :key="c.code" class="border-t border-slate-100">
              <td class="py-1 pr-3 font-mono font-bold text-blue-700 align-top w-14">{{ c.code }}</td>
              <td class="py-1 text-slate-700">{{ c.text }}<span v-if="c.only" class="text-slate-400"> ({{ c.only === 'lathe' ? 'Drehen' : 'Fräsen' }})</span></td>
            </tr>
          </tbody>
        </table>
        <table class="w-full self-start">
          <tbody>
            <tr v-for="c in M_CODES" :key="c.code" class="border-t border-slate-100">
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
