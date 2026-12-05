import { useState } from 'react';
import { Pencil, Trash2, ArrowUp, ArrowDown, Minus, AlertTriangle } from 'lucide-react';
import {
  DeltaUnit,
  MagExInstallationData,
  ReadingSession,
  ReadingUnit,
} from '../types/extensometer';
import {
  computePointDelta,
  computeSessionOffsets,
  findMagnetValue,
  formatDateTimeShort,
  formatDelta,
  formatReadingNumber,
  getAdjustedPointValue,
  getDeltaDirection,
  getUnifiedMagnetLabels,
  isInstallationBaselineReading,
} from '../utils/calculations';

interface ReadingsTableProps {
  sortedReadings: ReadingSession[];
  unit: ReadingUnit;
  deltaUnit: DeltaUnit;
  installation?: MagExInstallationData;
  onChangeDeltaUnit: (u: DeltaUnit) => void;
  onEditReading: (reading: ReadingSession) => void;
  onDeleteReading: (readingId: string) => void;
  onStartNewReading: () => void;
}

type TableViewMode = 'combined' | 'values' | 'delta_prev' | 'delta_base';

export function ReadingsTable({
  sortedReadings,
  unit,
  deltaUnit,
  installation,
  onChangeDeltaUnit,
  onEditReading,
  onDeleteReading,
  onStartNewReading,
}: ReadingsTableProps) {
  const [viewMode, setViewMode] = useState<TableViewMode>('combined');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (sortedReadings.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 sm:p-10 text-center space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">
            No readings logged for this borehole yet
          </h3>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            {installation
              ? 'Linked with MagEx Installation — click Log First Reading to enter baseline tape depths for your installed datum and magnets.'
              : 'Record the first baseline reading manually or by voice, starting with optional Casing Depth, then Datum, followed by M01, M02...'}
          </p>
        </div>

        {installation && (
          <div className="mx-auto max-w-lg rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3 text-left text-xs sm:text-sm text-slate-700 space-y-1.5">
            <div className="font-semibold text-sky-950">
              Installed Configuration (from MagEx Installation)
            </div>
            <div className="font-mono tabular-nums flex flex-wrap gap-x-4 gap-y-1">
              {installation.casingBottomDepth !== null && (
                <span>
                  Casing Bottom: <strong>{installation.casingBottomDepth.toFixed(2)} {unit}</strong>
                </span>
              )}
              {installation.datumDepthBgl !== null && (
                <span>
                  Datum: <strong>{installation.datumDepthBgl.toFixed(2)} {unit}</strong>
                </span>
              )}
              <span>
                Magnets ({installation.magnets.length}):{' '}
                <strong>
                  {installation.magnets.map((m) => m.label).join(', ') || 'None'}
                </strong>
              </span>
            </div>
          </div>
        )}

        <div>
          <button
            type="button"
            onClick={onStartNewReading}
            className="min-h-[44px] rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            Log First Reading
          </button>
        </div>
      </div>
    );
  }

  const offsets = computeSessionOffsets(sortedReadings);
  const hasAnyAdjustment = sortedReadings.some((r) => {
    const info = offsets.get(r.id);
    return info && (info.type !== 'none' || Math.abs(info.cumulativeOffset) > 1e-6);
  });

  const magnetLabels = getUnifiedMagnetLabels(sortedReadings);
  const showCasingRow = sortedReadings.some((r) => r.casingDepth !== null);
  const showDatumRow = sortedReadings.some((r) => (r.datum ?? null) !== null);
  const baseline = sortedReadings[0];
  const baseOffset = offsets.get(baseline.id)?.cumulativeOffset ?? 0;

  const renderDeltaBadge = (delta: number | null) => {
    const dir = getDeltaDirection(delta);
    const formatted = formatDelta(delta, unit, deltaUnit);

    if (dir === 'none') {
      return <span className="text-slate-400 font-mono tabular-nums">—</span>;
    }

    if (dir === 'zero') {
      return (
        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-500">
          <Minus className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{formatted}</span>
        </span>
      );
    }

    if (dir === 'positive') {
      return (
        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-700">
          <ArrowDown className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{formatted}</span>
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1 font-mono tabular-nums text-sky-700">
        <ArrowUp className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{formatted}</span>
      </span>
    );
  };

  const renderPointRow = (
    rowKey: string,
    label: string,
    isCasing: boolean,
    getter: (r: ReadingSession) => number | null
  ) => {
    return (
      <tr
        key={rowKey}
        className={`border-b border-slate-100 hover:bg-slate-50/80 transition-colors ${
          isCasing ? 'bg-slate-50/40' : ''
        }`}
      >
        <th
          scope="row"
          className="sticky left-0 z-10 bg-white border-r border-slate-200 px-3 sm:px-4 py-3 text-left text-sm sm:text-base font-semibold text-slate-900 whitespace-nowrap"
        >
          <div>{label}</div>
          {isCasing && (
            <div className="text-xs font-normal text-slate-500">Optional collar ref</div>
          )}
          {rowKey === 'datum' && (
            <div className="text-xs font-normal text-slate-500">Reference datum</div>
          )}
        </th>

        {sortedReadings.map((reading, idx) => {
          const offInfo = offsets.get(reading.id);
          const curOffset = offInfo?.cumulativeOffset ?? 0;
          const prevOffset =
            idx > 0
              ? offsets.get(sortedReadings[idx - 1].id)?.cumulativeOffset ?? 0
              : 0;

          const rawCurrent = getter(reading);
          const adjCurrent = getAdjustedPointValue(rawCurrent, curOffset);
          const adjPrevious =
            idx > 0
              ? getAdjustedPointValue(getter(sortedReadings[idx - 1]), prevOffset)
              : null;
          const adjBase = getAdjustedPointValue(getter(baseline), baseOffset);

          const delta = computePointDelta(adjCurrent, adjPrevious, adjBase);
          const hasEventHere = Boolean(offInfo && offInfo.type !== 'none');
          const hasCumulativeOffset = Math.abs(curOffset) > 1e-6;

          return (
            <td
              key={reading.id}
              className={`px-3 sm:px-4 py-3 text-right align-top whitespace-nowrap border-r border-slate-100 last:border-r-0 ${
                hasEventHere ? 'bg-amber-50/70' : ''
              }`}
            >
              {viewMode === 'values' && (
                <div className="space-y-0.5">
                  <div className="text-sm sm:text-base font-mono tabular-nums font-medium text-slate-900">
                    {rawCurrent !== null ? `${formatReadingNumber(rawCurrent)} ${unit}` : '—'}
                  </div>
                  {hasCumulativeOffset && adjCurrent !== null && (
                    <div className="text-xs font-mono tabular-nums font-semibold text-amber-800">
                      Adj: {formatReadingNumber(adjCurrent)} {unit}
                    </div>
                  )}
                </div>
              )}

              {viewMode === 'delta_prev' && (
                <div className="text-sm sm:text-base">
                  {idx === 0 ? (
                    <span className="text-xs sm:text-sm text-slate-400 font-mono">Baseline</span>
                  ) : (
                    renderDeltaBadge(delta.deltaPrev)
                  )}
                </div>
              )}

              {viewMode === 'delta_base' && (
                <div className="text-sm sm:text-base">
                  {idx === 0 ? (
                    <span className="text-xs sm:text-sm text-slate-400 font-mono">Baseline</span>
                  ) : (
                    renderDeltaBadge(delta.deltaBase)
                  )}
                </div>
              )}

              {viewMode === 'combined' && (
                <div className="space-y-0.5">
                  <div className="text-sm sm:text-base font-mono tabular-nums font-medium text-slate-900">
                    {rawCurrent !== null ? `${formatReadingNumber(rawCurrent)} ${unit}` : '—'}
                  </div>
                  {hasCumulativeOffset && adjCurrent !== null && (
                    <div className="text-xs font-mono tabular-nums font-semibold text-amber-800">
                      Adj: {formatReadingNumber(adjCurrent)} {unit}
                    </div>
                  )}
                  <div className="text-xs sm:text-sm">
                    {idx === 0 ? (
                      <span className="text-slate-400 font-mono">Baseline</span>
                    ) : (
                      renderDeltaBadge(delta.deltaPrev)
                    )}
                  </div>
                </div>
              )}
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 bg-slate-50/60">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 overflow-x-auto max-w-full">
          {(
            [
              { id: 'combined', label: 'Values + Δ Prev' },
              { id: 'values', label: 'Values Only' },
              { id: 'delta_prev', label: 'Δ vs Previous' },
              { id: 'delta_base', label: 'Δ vs Baseline' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setViewMode(tab.id)}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                viewMode === tab.id
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => onChangeDeltaUnit('mm')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-mono font-medium transition-colors whitespace-nowrap ${
                deltaUnit === 'mm'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Δ in {unit === 'm' ? 'mm' : 'in'}
            </button>
            <button
              type="button"
              onClick={() => onChangeDeltaUnit('native')}
              className={`min-h-[40px] rounded-md px-3 py-1.5 text-sm font-mono font-medium transition-colors whitespace-nowrap ${
                deltaUnit === 'native'
                  ? 'bg-white text-slate-900 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Δ in {unit}
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Matrix */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th
                scope="col"
                className="sticky left-0 z-20 bg-slate-50 border-r border-slate-200 px-3 sm:px-4 py-3 text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-600 min-w-[140px] sm:min-w-[165px]"
              >
                Point
              </th>
              {sortedReadings.map((reading, idx) => {
                const offInfo = offsets.get(reading.id);
                const hasEvent = Boolean(offInfo && offInfo.type !== 'none');
                return (
                  <th
                    key={reading.id}
                    scope="col"
                    className={`px-3 sm:px-4 py-3 text-right min-w-[175px] border-r border-slate-200/70 last:border-r-0 align-top ${
                      hasEvent ? 'bg-amber-50' : ''
                    }`}
                  >
                    <div className="flex items-start justify-end gap-2">
                      <div className="text-right">
                        <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                          #{idx + 1} · {formatDateTimeShort(reading.timestamp)}
                        </div>
                        <div className="text-xs font-normal text-slate-500 mt-0.5">
                          {isInstallationBaselineReading(reading)
                            ? 'Installation Baseline'
                            : reading.inputMethod === 'voice'
                            ? 'Voice'
                            : reading.inputMethod === 'excel'
                            ? 'Excel'
                            : 'Manual'}
                          {reading.operator ? ` · ${reading.operator}` : ''}
                        </div>
                        {hasEvent && offInfo && (
                          <div className="inline-flex items-center gap-1 mt-1 text-xs font-mono font-semibold text-amber-800">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {offInfo.type === 'extension'
                                ? `Extended +${offInfo.eventAmount.toFixed(3)} ${unit}`
                                : `Reduced -${offInfo.eventAmount.toFixed(3)} ${unit}`}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onEditReading(reading)}
                          title="Edit reading"
                          aria-label={`Edit reading ${idx + 1}`}
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-sky-700 hover:bg-white"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteId(
                              confirmDeleteId === reading.id ? null : reading.id
                            )
                          }
                          title="Remove reading"
                          aria-label={`Remove reading ${idx + 1}`}
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md text-slate-500 hover:text-rose-700 hover:bg-white"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {confirmDeleteId === reading.id && (
                      <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 p-2.5 text-left text-sm font-normal text-rose-900">
                        <p className="mb-2">Remove reading #{idx + 1}?</p>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[38px] px-3 py-1 rounded bg-white text-slate-700 border border-slate-200 text-sm"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteReading(reading.id);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[38px] px-3 py-1 rounded bg-rose-600 text-white font-semibold text-sm"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {hasAnyAdjustment && (
              <tr className="border-b border-amber-200 bg-amber-50/40">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-amber-50 border-r border-slate-200 px-3 sm:px-4 py-2.5 text-left text-xs sm:text-sm font-semibold text-amber-900 whitespace-nowrap"
                >
                  Casing Ext / Red Offset
                </th>
                {sortedReadings.map((reading) => {
                  const info = offsets.get(reading.id);
                  const hasEvent = Boolean(info && info.type !== 'none');
                  const cum = info?.cumulativeOffset ?? 0;
                  return (
                    <td
                      key={reading.id}
                      className={`px-3 sm:px-4 py-2.5 text-right text-xs sm:text-sm font-mono tabular-nums border-r border-slate-100 last:border-r-0 ${
                        hasEvent ? 'bg-amber-100/70 font-semibold text-amber-950' : 'text-amber-800'
                      }`}
                    >
                      {Math.abs(cum) < 1e-6
                        ? '0.000'
                        : `${cum > 0 ? '+' : ''}${cum.toFixed(3)} ${unit}`}
                    </td>
                  );
                })}
              </tr>
            )}

            {showCasingRow &&
              renderPointRow('casing', 'Casing Depth', true, (r) => r.casingDepth)}

            {showDatumRow &&
              renderPointRow('datum', 'Datum', false, (r) => r.datum ?? null)}

            {magnetLabels.map((label) =>
              renderPointRow(`mag-${label}`, label, false, (r) =>
                findMagnetValue(r, label)
              )
            )}

            {/* Survey Comments footer row */}
            {sortedReadings.some((r) => Boolean(r.notes)) && (
              <tr className="bg-slate-50/40">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-slate-50/90 border-r border-slate-200 px-3 sm:px-4 py-3 text-left text-sm font-medium text-slate-700"
                >
                  Comments
                </th>
                {sortedReadings.map((reading) => (
                  <td
                    key={reading.id}
                    className="px-3 sm:px-4 py-3 text-right text-sm text-slate-600 border-r border-slate-100 last:border-r-0 max-w-[240px] align-top"
                  >
                    {reading.notes || '—'}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Subtle directional legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/50 px-4 py-3 text-xs sm:text-sm text-slate-600">
        <span>
          Ordered: Casing Depth (optional) → Datum → M01, M02... · Positive Δ (+)
          indicates increased tape depth reading
          {hasAnyAdjustment ? ' · Highlighted columns reflect casing extension/reduction' : ''}
        </span>
        <span className="font-mono tabular-nums font-medium">
          {sortedReadings.length} {sortedReadings.length === 1 ? 'survey' : 'surveys'} ·{' '}
          {magnetLabels.length} {magnetLabels.length === 1 ? 'magnet' : 'magnets'}
        </span>
      </div>
    </div>
  );
}
