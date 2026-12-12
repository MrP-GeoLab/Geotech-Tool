import { Check, Copy, Info, X } from 'lucide-react';
import { useState } from 'react';
import { Survey3dStructureLine } from '../types/extensometer';
import { computeStructureLineVectors } from '../utils/survey3dUtils';

export type FormulaTopic = 'lateral' | 'perpendicular';

interface Survey3dFormulaModalProps {
  topic: FormulaTopic;
  structureLines: Survey3dStructureLine[];
  onClose: () => void;
  onNotify?: (message: string) => void;
}

export function Survey3dFormulaModal({
  topic,
  structureLines,
  onClose,
  onNotify,
}: Survey3dFormulaModalProps) {
  const [activeTopic, setActiveTopic] = useState<FormulaTopic>(topic);
  const [copied, setCopied] = useState(false);

  const buildPlainTextSummary = (): string => {
    const lines: string[] = [
      '3D MONITORING DISPLACEMENT FORMULAS',
      '',
      '1. Coordinate Shifts (mm):',
      '   dE = (E_current - E_reference) * 1000',
      '   dN = (N_current - N_reference) * 1000',
      '   dZ = (Z_current - Z_reference) * 1000',
      '',
      '2. Lateral (2D Horizontal) Movement (mm):',
      '   Lateral L = sqrt(dE^2 + dN^2)   [always >= 0 mm]',
      '   Azimuth Bearing theta = atan2(dE, dN) mod 360 deg   [0 deg = North, 90 deg = East]',
      '',
      '3. Perpendicular Movement to Structure / Wall Line (mm):',
      '   Given wall line Start A(E1, N1) -> End B(E2, N2), length S = sqrt((E2 - E1)^2 + (N2 - N1)^2):',
      '   Unit tangent along wall: t = ((E2 - E1)/S, (N2 - N1)/S)',
      '   Unit normal (+ direction): n = (nE, nN) = s * ((N2 - N1)/S, -(E2 - E1)/S), where s = +1 (default right-hand) or -1 (flipped)',
      '   Perpendicular movement: d_perp = dE * nE + dN * nN',
      '   Parallel movement:      d_para = dE * tE + dN * tN',
    ];

    if (structureLines.length > 0) {
      lines.push('', 'Configured Structure / Wall Lines:');
      for (const ln of structureLines) {
        const v = computeStructureLineVectors(ln);
        lines.push(
          `   - ${ln.name}: (${ln.startE.toFixed(3)}, ${ln.startN.toFixed(3)}) -> (${ln.endE.toFixed(3)}, ${ln.endN.toFixed(3)})` +
            (v
              ? ` | n=(${v.normalE.toFixed(4)}, ${v.normalN.toFixed(4)}), +Az=${v.normalAzimuthDeg} deg`
              : '') +
            ` | (+) ${ln.positiveLabel || '+ Normal'} | (-) ${ln.negativeLabel || '- Normal'}`
        );
      }
    }

    return lines.join('\n');
  };

  const handleCopy = async () => {
    const txt = buildPlainTextSummary();
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      onNotify?.('Copied displacement formulas for client verification');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('Could not access clipboard on this device');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="3D Monitoring Formula Verification"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-sky-100 text-sky-800 flex items-center justify-center shrink-0">
              <Info className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Calculation Formulas &amp; Sign Convention
              </h2>
              <p className="text-xs text-slate-500">
                Transparent equations used in 3D Monitoring for engineering verification &amp; client QA.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close formula info"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Topic Switcher */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => setActiveTopic('lateral')}
            className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors ${
              activeTopic === 'lateral'
                ? 'bg-white text-sky-900 border border-sky-200 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Lateral Movement Formula
          </button>
          <button
            type="button"
            onClick={() => setActiveTopic('perpendicular')}
            className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors ${
              activeTopic === 'perpendicular'
                ? 'bg-white text-violet-900 border border-violet-200 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Perpendicular Movement Formula
          </button>
        </div>

        {activeTopic === 'lateral' ? (
          <div className="space-y-3 text-xs text-slate-700">
            <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3.5 space-y-2">
              <div className="font-bold text-sky-950">
                2D Horizontal / Lateral Resultant (mm)
              </div>
              <div className="rounded-lg border border-sky-200 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900">
                L = √(ΔE² + ΔN²)
              </div>
              <div className="space-y-1 text-[11px] font-mono text-slate-700">
                <div>ΔE = (E_current − E_reference) × 1000  [mm]</div>
                <div>ΔN = (N_current − N_reference) × 1000  [mm]</div>
                <div>Bearing θ = atan2(ΔE, ΔN) mod 360°  (0° = North, 90° = East)</div>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Lateral displacement measures the total horizontal plan shift regardless of direction
              and is always reported as a non-negative magnitude (≥ 0.0 mm). Vertical elevation
              change (ΔZ) is excluded from horizontal lateral shift.
            </p>
          </div>
        ) : (
          <div className="space-y-3 text-xs text-slate-700">
            <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-3.5 space-y-2">
              <div className="font-bold text-violet-950">
                Signed Movement Perpendicular to Wall / Structure Line (mm)
              </div>
              <div className="rounded-lg border border-violet-200 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900">
                Δ⊥ = (ΔE × n_E) + (ΔN × n_N)
              </div>
              <div className="space-y-1 text-[11px] font-mono text-slate-700">
                <div>Wall length S = √((E₂ − E₁)² + (N₂ − N₁)²)</div>
                <div>Unit normal n̂ = (n_E, n_N) = s × ((N₂ − N₁)/S, −(E₂ − E₁)/S)</div>
                <div>where s = +1 (right-hand of Start→End) or −1 (user flipped)</div>
              </div>
            </div>

            {structureLines.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                No structure/wall lines configured yet. Add a wall line in{' '}
                <strong>Map &amp; Sketches</strong> and define its <strong>+</strong> and{' '}
                <strong>−</strong> sign labels.
              </div>
            ) : (
              <div className="space-y-2">
                <div className="font-bold text-slate-900">
                  Active Structure / Wall Reference Lines:
                </div>
                {structureLines.map((line) => {
                  const vec = computeStructureLineVectors(line);
                  return (
                    <div
                      key={line.id}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 flex items-center gap-1.5">
                          <span
                            className="inline-block w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: line.color }}
                          />
                          {line.name}
                        </span>
                        {vec && (
                          <span className="font-mono text-[11px] text-slate-600">
                            n̂ = ({vec.normalE.toFixed(4)}, {vec.normalN.toFixed(4)}) · +Az{' '}
                            {vec.normalAzimuthDeg}°
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        Start ({line.startE.toFixed(3)}, {line.startN.toFixed(3)}) → End (
                        {line.endE.toFixed(3)}, {line.endN.toFixed(3)})
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-semibold text-emerald-900">
                          + = {line.positiveLabel || '+ Normal'}
                        </span>
                        <span className="rounded bg-rose-50 border border-rose-200 px-2 py-0.5 font-semibold text-rose-900">
                          − = {line.negativeLabel || '− Normal'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{copied ? 'Copied Formulas' : 'Copy Formulas for Client'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
