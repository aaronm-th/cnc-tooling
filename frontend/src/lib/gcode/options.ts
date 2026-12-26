import type { Machine, Stock, ToolSlot } from '../../types';
import type { InterpretOptions } from './types';

/** Simulations-Einstellungen für ein Programm: aus der Maschine, dem Rüstplan und dem Rohteil */
export function interpretOptions(stock: Stock, machine: Machine | null, tooling: ToolSlot[]): InterpretOptions & { home: [number, number, number] } {
  const m = machine;
  const s = stock;
  const kind = m?.kind ?? (s.shape === 'cylinder' ? 'lathe' : 'mill');
  const lathe = kind === 'lathe';
  return {
    kind,
    diameterMode: m ? m.diameter_mode : lathe,
    latheSystem: m?.lathe_system ?? 'A',
    decimalPointCheck: m ? m.decimal_point_check : true,
    rapidRate: m?.rapid_rate ?? 10000,
    maxRpm: m?.max_rpm ?? 4000,
    maxLiveRpm: m?.max_live_rpm || 0,
    // Rüstplan des Programms – nicht die Grundbelegung der Maschine
    tools: tooling.map((t) => ({ number: t.number, name: t.name, kind: t.kind, diameter: t.diameter, corner_radius: t.corner_radius, live: t.live })),
    axes: m?.axes ?? [],
    codes: m?.codes ?? [],
    subMirror: m?.features?.sub_z_mirror ?? true,
    toolChangeOnT: m?.features?.tool_change_on_t || undefined,
    // Startpunkt (Werkzeugwechselposition) sinnvoll neben das Rohteil legen
    home: lathe ? [Math.max(s.d / 2 + 40, 50), 0, (s.f || 0) + 80] : [s.x0 + s.w / 2, s.y0 + s.h / 2, 100],
  };
}
