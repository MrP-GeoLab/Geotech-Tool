import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardList,
  Crosshair,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  LevellingPoint,
  LevellingProjectData,
  LevellingSurveyEpoch,
} from '../types/extensometer';
import {
  evaluateDisplacementColor,
  getEffectiveBaselineSurvey,
  getPointLevelFromSurvey,
} from '../utils/levellingUtils';
import {
  formatDateTimeShort,
  roundPrecision,
  toLocalDateTimeInputValue,
} from '../utils/calculations';

interface LevellingSurveyRunPanelProps {
  data: LevellingProjectData;
  sortedSurveys: LevellingSurveyEpoch[];
  initialResumeEpochId?: string | null;
  selectedPointId: string | null;
  onSelectPointId: (pointId: string | null) => void;
  onSelectSurveyId: (surveyId: string) => void;
  onSaveRunEpoch: (epoch: LevellingSurveyEpoch) => void;
  onClose: () => void;
  onNotify: (message: string) => void;
}

type RunFilterMode = 'all' | 'pending' | 'recorded' | 'flagged';

export function LevellingSurveyRunPanel({
  data,
  sortedSurveys,
  initialResumeEpochId = null,
  selectedPointId,
  onSelectPointId,
  onSelectSurveyId,
  onSaveRunEpoch,
  onClose,
  onNotify,
}: LevellingSurveyRunPanelProps) {
  const [runEpochId, setRunEpochId] = useState<string | null>(initialResumeEpochId);
  const [runTimestamp, setRunTimestamp] = useState<string>(() => {
    if (initialResumeEpochId) {
      const found = sortedSurveys.find((s) => s.id === initialResumeEpochId);
      if (found) return found.timestamp;
    }
    return toLocalDateTimeInputValue();
  });
  const [runLabel, setRunLabel] = useState<string>(() => {
    if (initialResumeEpochId) {
      const found = sortedSurveys.find((s) => s.id === initialResumeEpochId);
      if (found) return found.label || 'Field Survey Run';
    }
    return 'Field Survey Run';
  });
  const [runOperator, setRunOperator] = useState<string>(() => {
    if (initialResumeEpochId) {
      const found = sortedSurveys.find((s) => s.id === initialResumeEpochId);
      if (found) return found.operator || '';
    }
    return '';
  });

  const [draftValues, setDraftValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    if (initialResumeEpochId) {
      const found = sortedSurveys.find((s) => s.id === initialResumeEpochId);
      if (found) {
        for (const pt of data.points) {
          const val = getPointLevelFromSurvey(found, pt);
          if (val !== null) {
            init[pt.pointId] = String(val);
          }
        }
      }
    }
    return init;
  });

  const [focusedPointId, setFocusedPointId] = useState<string>(
    () => selectedPointId || data.points[0]?.id || ''
  );
  const [setFilter, setSetFilter] = useState<string>('ALL');
  const [filterMode, setFilterMode] = useState<RunFilterMode>('all');
  const [jumpWarnMm, setJumpWarnMm] = useState<number>(15);
  const [showChecklist, setShowChecklist] = useState<boolean>(true);
  const levelInputRef = useRef<HTMLInputElement | null>(null);

  // Sync if caller switches which epoch to resume
  useEffect(() => {
    if (!initialResumeEpochId) return;
    const found = sortedSurveys.find((s) => s.id === initialResumeEpochId);
    if (!found) return;
    setRunEpochId(found.id);
    setRunTimestamp(found.timestamp);
    setRunLabel(found.label || 'Field Survey Run');
    setRunOperator(found.operator || '');
    const nextDrafts: Record<string, string> = {};
    for (const pt of data.points) {
      const val = getPointLevelFromSurvey(found, pt);
      if (val !== null) nextDrafts[pt.pointId] = String(val);
    }
    setDraftValues(nextDrafts);
  }, [initialResumeEpochId, sortedSurveys, data.points]);

  // Keep focused point synced when user taps a point on the 3D viewer
  useEffect(() => {
    if (selectedPointId && data.points.some((p) => p.id === selectedPointId)) {
      setFocusedPointId(selectedPointId);
    }
  }, [selectedPointId, data.points]);

  const setNames = useMemo(() => {
    const uniq = new Set<string>();
    for (const p of data.points) {
      uniq.add(p.setName || 'Default Set');
    }
    return Array.from(uniq);
  }, [data.points]);

  const currentRunEpoch = useMemo(
    () => (runEpochId ? sortedSurveys.find((s) => s.id === runEpochId) ?? null : null),
    [runEpochId, sortedSurveys]
  );

  const baselineSurvey = useMemo(() => getEffectiveBaselineSurvey(data), [data]);

  // Previous survey immediately before this run chronologically
  const previousSurvey = useMemo(() => {
    if (sortedSurveys.length === 0) return null;
    if (runEpochId) {
      const idx = sortedSurveys.findIndex((s) => s.id === runEpochId);
      if (idx > 0) return sortedSurveys[idx - 1];
      if (idx === 0) return null;
    }
    const runMs = new Date(runTimestamp).getTime();
    if (!Number.isFinite(runMs)) {
      return sortedSurveys[sortedSurveys.length - 1];
    }
    let prev: LevellingSurveyEpoch | null = null;
    for (const s of sortedSurveys) {
      const ms = new Date(s.timestamp).getTime();
      if (!Number.isFinite(ms) || ms <= runMs) {
        prev = s;
      }
    }
    return prev;
  }, [sortedSurveys, runEpochId, runTimestamp]);

  const rowMetrics = useMemo(() => {
    return data.points.map((pt) => {
      const baselineLevelM =
        (baselineSurvey && baselineSurvey.id !== runEpochId
          ? getPointLevelFromSurvey(baselineSurvey, pt)
          : null) ?? pt.initialLevelM;
      const previousLevelM = getPointLevelFromSurvey(previousSurvey, pt);
      const savedLevelM = currentRunEpoch
        ? getPointLevelFromSurvey(currentRunEpoch, pt)
        : null;

      const rawStr = draftValues[pt.pointId] ?? '';
      const trimmed = rawStr.trim().replace(',', '.');
      const parsed = trimmed !== '' ? Number(trimmed) : NaN;
      const enteredLevelM =
        trimmed !== '' && Number.isFinite(parsed) ? roundPrecision(parsed, 5) : null;
      const isInvalidText = trimmed !== '' && !Number.isFinite(parsed);

      const deltaBaseMm =
        enteredLevelM !== null && baselineLevelM !== null
          ? roundPrecision((enteredLevelM - baselineLevelM) * 1000, 2)
          : null;
      const deltaPrevMm =
        enteredLevelM !== null && previousLevelM !== null
          ? roundPrecision((enteredLevelM - previousLevelM) * 1000, 2)
          : null;

      const isUnsaved =
        (enteredLevelM === null && savedLevelM !== null) ||
        (enteredLevelM !== null &&
          (savedLevelM === null || Math.abs(enteredLevelM - savedLevelM) > 1e-6));

      const isFlagged =
        (deltaPrevMm !== null && Math.abs(deltaPrevMm) > jumpWarnMm) ||
        (deltaBaseMm !== null && Math.abs(deltaBaseMm) > jumpWarnMm);

      const trig = evaluateDisplacementColor(deltaBaseMm, data.heatmap);

      return {
        point: pt,
        rawStr,
        enteredLevelM,
        savedLevelM,
        baselineLevelM,
        previousLevelM,
        deltaBaseMm,
        deltaPrevMm,
        isInvalidText,
        isUnsaved,
        isRecorded: enteredLevelM !== null,
        isFlagged,
        trig,
      };
    });
  }, [
    data.points,
    data.heatmap,
    baselineSurvey,
    runEpochId,
    previousSurvey,
    currentRunEpoch,
    draftValues,
    jumpWarnMm,
  ]);

  const filteredRows = useMemo(() => {
    return rowMetrics.filter((r) => {
      if (setFilter !== 'ALL' && (r.point.setName || 'Default Set') !== setFilter) {
        return false;
      }
      if (filterMode === 'pending') return !r.isRecorded;
      if (filterMode === 'recorded') return r.isRecorded;
      if (filterMode === 'flagged') return r.isFlagged;
      return true;
    });
  }, [rowMetrics, setFilter, filterMode]);

  const activeRow = useMemo(() => {
    return (
      rowMetrics.find((r) => r.point.id === focusedPointId) ??
      filteredRows[0] ??
      rowMetrics[0] ??
      null
    );
  }, [rowMetrics, filteredRows, focusedPointId]);

  const recordedCount = useMemo(
    () => rowMetrics.filter((r) => r.isRecorded).length,
    [rowMetrics]
  );
  const flaggedCount = useMemo(
    () => rowMetrics.filter((r) => r.isFlagged).length,
    [rowMetrics]
  );

  // Detect if the typed level on activeRow closely matches ANOTHER point's expected level
  const suspectedWrongPointMatch = useMemo(() => {
    if (!activeRow || activeRow.enteredLevelM === null || !activeRow.isFlagged) {
      return null;
    }
    const activeDiffMm = Math.abs(
      activeRow.deltaPrevMm ?? activeRow.deltaBaseMm ?? Infinity
    );
    let best: {
      point: LevellingPoint;
      refLevelM: number;
      diffMm: number;
    } | null = null;

    for (const candidate of rowMetrics) {
      if (candidate.point.id === activeRow.point.id) continue;
      const refM = candidate.previousLevelM ?? candidate.baselineLevelM;
      if (refM === null) continue;
      const diffMm = roundPrecision((activeRow.enteredLevelM - refM) * 1000, 1);
      if (
        Math.abs(diffMm) <= jumpWarnMm &&
        Math.abs(diffMm) < activeDiffMm * 0.5 &&
        (!best || Math.abs(diffMm) < Math.abs(best.diffMm))
      ) {
        best = {
          point: candidate.point,
          refLevelM: refM,
          diffMm,
        };
      }
    }
    return best;
  }, [activeRow, rowMetrics, jumpWarnMm]);

  const commitDraftValues = (
    nextDrafts: Record<string, string>,
    quiet = false
  ): string | null => {
    const levelsByPointId: Record<string, number | null> = {};
    let validCount = 0;
    for (const pt of data.points) {
      const raw = nextDrafts[pt.pointId];
      if (raw !== undefined && raw.trim() !== '') {
        const val = Number(raw.trim().replace(',', '.'));
        if (Number.isFinite(val)) {
          levelsByPointId[pt.pointId] = roundPrecision(val, 5);
          validCount++;
        }
      }
    }
    if (validCount === 0 && !runEpochId) {
      if (!quiet) {
        onNotify('Enter at least one level measurement before saving.');
      }
      return null;
    }

    const epochId = runEpochId || `lvs-${Date.now()}`;
    const epoch: LevellingSurveyEpoch = {
      id: epochId,
      timestamp: runTimestamp || toLocalDateTimeInputValue(),
      label: runLabel.trim() || 'Field Survey Run',
      operator: runOperator.trim() || undefined,
      levelsByPointId,
    };

    setRunEpochId(epochId);
    onSaveRunEpoch(epoch);
    onSelectSurveyId(epochId);
    if (!quiet) {
      onNotify(`Saved survey run (${validCount}/${data.points.length} points)`);
    }
    return epochId;
  };

  const selectPoint = (ptId: string) => {
    setFocusedPointId(ptId);
    onSelectPointId(ptId);
  };

  const findAdjacentPoint = (direction: 'prev' | 'next' | 'next_pending') => {
    const pool = filteredRows.length > 0 ? filteredRows : rowMetrics;
    if (pool.length === 0) return null;
    const curIdx = pool.findIndex((r) => r.point.id === activeRow?.point.id);
    if (direction === 'prev') {
      const idx = curIdx <= 0 ? pool.length - 1 : curIdx - 1;
      return pool[idx]?.point ?? null;
    }
    if (direction === 'next') {
      const idx = curIdx < 0 || curIdx >= pool.length - 1 ? 0 : curIdx + 1;
      return pool[idx]?.point ?? null;
    }
    // next_pending: search forward from current position in all rowMetrics matching setFilter
    const setPool = rowMetrics.filter(
      (r) => setFilter === 'ALL' || (r.point.setName || 'Default Set') === setFilter
    );
    const startIdx = setPool.findIndex((r) => r.point.id === activeRow?.point.id);
    for (let offset = 1; offset <= setPool.length; offset++) {
      const cand = setPool[(Math.max(0, startIdx) + offset) % setPool.length];
      if (!cand.isRecorded) return cand.point;
    }
    return pool[(Math.max(0, curIdx) + 1) % pool.length]?.point ?? null;
  };

  const handleSaveActiveAndNext = (advanceToNextPending: boolean) => {
    if (!activeRow) return;
    if (activeRow.isInvalidText) {
      onNotify(`Enter a valid numeric level for ${activeRow.point.pointId}.`);
      return;
    }
    if (activeRow.enteredLevelM === null && activeRow.savedLevelM === null) {
      if (advanceToNextPending) {
        const nxt = findAdjacentPoint('next');
        if (nxt) selectPoint(nxt.id);
      } else {
        onNotify(`Enter a level value for ${activeRow.point.pointId} first.`);
      }
      return;
    }

    commitDraftValues(draftValues, true);

    if (advanceToNextPending) {
      const nextPt = findAdjacentPoint('next_pending');
      if (nextPt && nextPt.id !== activeRow.point.id) {
        selectPoint(nextPt.id);
        setTimeout(() => {
          levelInputRef.current?.focus();
        }, 20);
      } else {
        onNotify(`Recorded ${activeRow.point.pointId}. Survey run updated (${recordedCount}/${data.points.length} pts).`);
      }
    } else {
      onNotify(`Saved ${activeRow.point.pointId} (${activeRow.enteredLevelM?.toFixed(4)} m)`);
    }
  };

  const handleClearActivePoint = () => {
    if (!activeRow) return;
    const nextDrafts = { ...draftValues };
    delete nextDrafts[activeRow.point.pointId];
    setDraftValues(nextDrafts);
    if (runEpochId) {
      commitDraftValues(nextDrafts, true);
    }
    onNotify(`Cleared ${activeRow.point.pointId} from current run`);
  };

  const handleStartFreshRun = () => {
    setRunEpochId(null);
    setRunTimestamp(toLocalDateTimeInputValue());
    setRunLabel('Field Survey Run');
    setDraftValues({});
    if (data.points[0]) selectPoint(data.points[0].id);
    onNotify('Started a blank new survey run');
  };

  const handleSwitchEpochMode = (epochId: string) => {
    if (epochId === '__NEW__') {
      handleStartFreshRun();
      return;
    }
    const found = sortedSurveys.find((s) => s.id === epochId);
    if (!found) return;
    setRunEpochId(found.id);
    setRunTimestamp(found.timestamp);
    setRunLabel(found.label || 'Field Survey Run');
    setRunOperator(found.operator || '');
    const nextDrafts: Record<string, string> = {};
    for (const pt of data.points) {
      const val = getPointLevelFromSurvey(found, pt);
      if (val !== null) nextDrafts[pt.pointId] = String(val);
    }
    setDraftValues(nextDrafts);
    onSelectSurveyId(found.id);
  };

  const handleMoveReadingToMatchedPoint = (targetPoint: LevellingPoint) => {
    if (!activeRow) return;
    const valueStr = activeRow.rawStr;
    const nextDrafts = { ...draftValues };
    if (activeRow.savedLevelM !== null) {
      nextDrafts[activeRow.point.pointId] = String(activeRow.savedLevelM);
    } else {
      delete nextDrafts[activeRow.point.pointId];
    }
    nextDrafts[targetPoint.pointId] = valueStr;
    setDraftValues(nextDrafts);
    selectPoint(targetPoint.id);
    commitDraftValues(nextDrafts, true);
    onNotify(`Moved reading ${valueStr} m to ${targetPoint.pointId} and saved.`);
  };

  if (data.points.length === 0) {
    return (
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs sm:text-sm text-sky-950">
          Add or import coordinate points before starting a live field survey run.
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
        >
          Close
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="Live Field Survey Run"
      className="rounded-xl border-2 border-sky-500/80 bg-white shadow-sm overflow-hidden"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-sky-50/90 border-b border-sky-200 px-3.5 py-2.5">
        <div className="min-w-0 flex items-center gap-2">
          <Play className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-sky-950 truncate">
              Live Field Survey Run · {recordedCount}/{data.points.length} Points
            </div>
            <div className="text-[11px] text-sky-800 truncate">
              {runEpochId
                ? `Auto-saving to "${runLabel || 'Survey'}"`
                : 'New run — saves automatically as you record points'}
              {flaggedCount > 0 ? ` · ${flaggedCount} flagged` : ''}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleStartFreshRun}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 text-xs font-semibold text-sky-900 hover:bg-sky-100"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Blank Run</span>
          </button>
          <button
            type="button"
            onClick={() => commitDraftValues(draftValues, false)}
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Save Run</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close survey run panel"
            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Done</span>
          </button>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 space-y-4">
        {/* Session Metadata & Epoch Switcher */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Active Run / Continue Epoch
            </label>
            <select
              aria-label="Select new or existing survey run"
              value={runEpochId ?? '__NEW__'}
              onChange={(e) => handleSwitchEpochMode(e.target.value)}
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900"
            >
              <option value="__NEW__">+ Start New Survey Run</option>
              {sortedSurveys.map((s) => (
                <option key={s.id} value={s.id}>
                  Continue: {s.label || 'Survey'} ({formatDateTimeShort(s.timestamp)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Date &amp; Time
            </label>
            <input
              type="datetime-local"
              value={runTimestamp}
              onChange={(e) => setRunTimestamp(e.target.value)}
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Run Label / Stage
            </label>
            <input
              type="text"
              value={runLabel}
              onChange={(e) => setRunLabel(e.target.value)}
              placeholder="e.g. Week 5 AM Run"
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Surveyor (optional)
            </label>
            <input
              type="text"
              value={runOperator}
              onChange={(e) => setRunOperator(e.target.value)}
              placeholder="Name"
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Point Check Warning (± mm)
            </label>
            <select
              aria-label="Wrong point check threshold in mm"
              value={jumpWarnMm}
              onChange={(e) => setJumpWarnMm(Number(e.target.value))}
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono text-slate-900"
            >
              <option value={5}>± 5 mm check</option>
              <option value={10}>± 10 mm check</option>
              <option value={15}>± 15 mm check</option>
              <option value={25}>± 25 mm check</option>
              <option value={50}>± 50 mm check</option>
            </select>
          </div>
        </div>

        {/* Active Point Quick-Entry Card */}
        {activeRow && (
          <div className="rounded-xl border border-slate-300 bg-slate-50/80 p-3.5 space-y-3">
            {/* Point Navigation Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    const prev = findAdjacentPoint('prev');
                    if (prev) selectPoint(prev.id);
                  }}
                  aria-label="Previous point"
                  className="min-h-[40px] min-w-[40px] shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>

                <select
                  aria-label="Select point to record"
                  value={activeRow.point.id}
                  onChange={(e) => selectPoint(e.target.value)}
                  className="min-h-[40px] flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-mono font-bold text-slate-900"
                >
                  {rowMetrics.map((r) => (
                    <option key={r.point.id} value={r.point.id}>
                      {r.isRecorded ? '✓ ' : '○ '}
                      {r.point.pointId} ({r.point.setName || 'Default Set'})
                      {r.enteredLevelM !== null ? ` — ${r.enteredLevelM.toFixed(4)}m` : ''}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => {
                    const next = findAdjacentPoint('next');
                    if (next) selectPoint(next.id);
                  }}
                  aria-label="Next point"
                  className="min-h-[40px] min-w-[40px] shrink-0 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                >
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="text-xs font-mono text-slate-500">
                E {activeRow.point.easting.toFixed(3)} · N{' '}
                {activeRow.point.northing.toFixed(3)}
              </div>
            </div>

            {/* Reference Values + Input + Instant Comparison */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
              {/* Baseline & Previous Expected Levels */}
              <div className="lg:col-span-4 grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Baseline (m)
                  </div>
                  <div className="mt-0.5 text-sm sm:text-base font-mono tabular-nums font-bold text-slate-900">
                    {activeRow.baselineLevelM !== null
                      ? activeRow.baselineLevelM.toFixed(4)
                      : '—'}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {baselineSurvey && baselineSurvey.id !== runEpochId
                      ? baselineSurvey.label || formatDateTimeShort(baselineSurvey.timestamp)
                      : 'Initial level'}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                  <div className="text-[11px] font-semibold text-slate-500">
                    Previous (m)
                  </div>
                  <div className="mt-0.5 text-sm sm:text-base font-mono tabular-nums font-bold text-slate-900">
                    {activeRow.previousLevelM !== null
                      ? activeRow.previousLevelM.toFixed(4)
                      : '—'}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {previousSurvey
                      ? previousSurvey.label || formatDateTimeShort(previousSurvey.timestamp)
                      : 'No prior run'}
                  </div>
                </div>
              </div>

              {/* Current Reading Input */}
              <div className="lg:col-span-4 rounded-lg border border-sky-300 bg-white px-3 py-2 flex flex-col justify-center">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="survey-run-level-input"
                    className="text-[11px] font-bold uppercase tracking-wider text-sky-900"
                  >
                    Measured Level (m) for {activeRow.point.pointId}
                  </label>
                  {activeRow.rawStr !== '' && (
                    <button
                      type="button"
                      onClick={handleClearActivePoint}
                      className="text-[11px] font-semibold text-slate-500 hover:text-rose-600"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  ref={levelInputRef}
                  id="survey-run-level-input"
                  type="text"
                  inputMode="decimal"
                  value={activeRow.rawStr}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftValues((prev) => ({
                      ...prev,
                      [activeRow.point.pointId]: val,
                    }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveActiveAndNext(true);
                    }
                  }}
                  placeholder={
                    activeRow.previousLevelM !== null
                      ? `Expected ~${activeRow.previousLevelM.toFixed(4)}`
                      : activeRow.baselineLevelM !== null
                      ? `Expected ~${activeRow.baselineLevelM.toFixed(4)}`
                      : 'Enter reduced level (m)'
                  }
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-slate-50 px-3 text-base sm:text-lg font-mono font-bold text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
                />
              </div>

              {/* Instant Live Delta Readout */}
              <div className="lg:col-span-4 grid grid-cols-2 gap-2">
                <div
                  className={`rounded-lg border px-3 py-2 ${
                    activeRow.deltaBaseMm !== null &&
                    Math.abs(activeRow.deltaBaseMm) > jumpWarnMm
                      ? 'border-amber-400 bg-amber-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="text-[11px] font-semibold text-slate-500">
                    Δ vs Baseline
                  </div>
                  <div className="mt-0.5 text-base sm:text-lg font-mono tabular-nums font-bold text-slate-900">
                    {activeRow.deltaBaseMm !== null
                      ? `${activeRow.deltaBaseMm >= 0 ? '+' : ''}${activeRow.deltaBaseMm.toFixed(1)} mm`
                      : '—'}
                  </div>
                  {activeRow.deltaBaseMm !== null && (
                    <span
                      className="mt-0.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                      style={{ backgroundColor: activeRow.trig.hex }}
                    >
                      {activeRow.trig.triggerLabel}
                    </span>
                  )}
                </div>

                <div
                  className={`rounded-lg border px-3 py-2 ${
                    activeRow.deltaPrevMm !== null &&
                    Math.abs(activeRow.deltaPrevMm) > jumpWarnMm
                      ? 'border-amber-400 bg-amber-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="text-[11px] font-semibold text-slate-500">
                    Δ vs Previous
                  </div>
                  <div className="mt-0.5 text-base sm:text-lg font-mono tabular-nums font-bold text-slate-900">
                    {activeRow.deltaPrevMm !== null
                      ? `${activeRow.deltaPrevMm >= 0 ? '+' : ''}${activeRow.deltaPrevMm.toFixed(1)} mm`
                      : '—'}
                  </div>
                  <div className="text-[10px] font-medium text-slate-500">
                    {activeRow.deltaPrevMm === null
                      ? activeRow.previousLevelM === null
                        ? 'No prev epoch'
                        : 'Type level'
                      : Math.abs(activeRow.deltaPrevMm) < 0.2
                      ? 'No change'
                      : activeRow.deltaPrevMm < 0
                      ? 'Settlement ▼'
                      : 'Heave ▲'}
                  </div>
                </div>
              </div>
            </div>

            {/* Wrong-Point / Large Jump Verification Warning */}
            {activeRow.isFlagged && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-amber-950">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold">
                      Large movement (&gt; ±{jumpWarnMm} mm) — confirm you are on{' '}
                      <span className="font-mono">{activeRow.point.pointId}</span>
                    </div>
                    {suspectedWrongPointMatch ? (
                      <div className="text-amber-900">
                        This elevation matches{' '}
                        <strong className="font-mono">
                          {suspectedWrongPointMatch.point.pointId}
                        </strong>{' '}
                        (expected ~{suspectedWrongPointMatch.refLevelM.toFixed(4)} m,
                        diff{' '}
                        {suspectedWrongPointMatch.diffMm >= 0 ? '+' : ''}
                        {suspectedWrongPointMatch.diffMm.toFixed(1)} mm).
                      </div>
                    ) : (
                      <div className="text-amber-900">
                        Compare Base/Previous levels above to verify point location or
                        rod reading.
                      </div>
                    )}
                  </div>
                </div>

                {suspectedWrongPointMatch && (
                  <button
                    type="button"
                    onClick={() =>
                      handleMoveReadingToMatchedPoint(suspectedWrongPointMatch.point)
                    }
                    className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-700 px-3 text-xs font-bold text-white hover:bg-amber-800"
                  >
                    <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      Move to {suspectedWrongPointMatch.point.pointId}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                {activeRow.isUnsaved && activeRow.enteredLevelM !== null ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Unsaved entry for {activeRow.point.pointId}
                  </span>
                ) : activeRow.isRecorded ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Recorded in run
                  </span>
                ) : (
                  <span>Pending measurement</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => handleSaveActiveAndNext(false)}
                  className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Check className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>Save Point</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveActiveAndNext(true)}
                  className="inline-flex min-h-[40px] flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700"
                >
                  <span>Save &amp; Next Pending</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Run Checklist Header & Filters */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowChecklist((v) => !v)}
              className="inline-flex min-h-[34px] items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700 hover:text-slate-900"
            >
              <ClipboardList className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>
                Run Checklist ({recordedCount}/{data.points.length} Recorded)
              </span>
            </button>

            <div className="flex flex-wrap items-center gap-1.5">
              {setNames.length > 1 && (
                <select
                  aria-label="Filter points by set"
                  value={setFilter}
                  onChange={(e) => setSetFilter(e.target.value)}
                  className="min-h-[32px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700"
                >
                  <option value="ALL">All Sets</option>
                  {setNames.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              )}

              {(
                [
                  { id: 'all', label: `All (${rowMetrics.length})` },
                  {
                    id: 'pending',
                    label: `Remaining (${rowMetrics.length - recordedCount})`,
                  },
                  { id: 'recorded', label: `Recorded (${recordedCount})` },
                  { id: 'flagged', label: `Flagged (${flaggedCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id)}
                  className={`min-h-[30px] rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                    filterMode === f.id
                      ? 'border-sky-600 bg-sky-50 text-sky-900'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {showChecklist && (
            <>
              {/* Phone Checklist Cards (< md) */}
              <div className="md:hidden space-y-2 max-h-96 overflow-y-auto pr-0.5">
                {filteredRows.map((r) => {
                  const isFocused = activeRow?.point.id === r.point.id;
                  return (
                    <div
                      key={r.point.id}
                      onClick={() => selectPoint(r.point.id)}
                      className={`rounded-xl border p-2.5 space-y-2 cursor-pointer transition-colors ${
                        isFocused
                          ? 'border-sky-500 bg-sky-50/60'
                          : r.isFlagged
                          ? 'border-amber-300 bg-amber-50/40'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="font-mono font-bold text-sm text-slate-900">
                            {r.point.pointId}
                          </span>
                          <span className="text-[11px] text-slate-500 truncate">
                            {r.point.setName}
                          </span>
                        </div>
                        {r.isFlagged ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            <AlertTriangle className="w-3 h-3" /> Check
                          </span>
                        ) : r.isRecorded ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-900">
                            <CheckCircle2 className="w-3 h-3" /> Saved
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-400">
                            Pending
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums text-slate-600">
                        <div>
                          Base:{' '}
                          <strong className="text-slate-900">
                            {r.baselineLevelM !== null
                              ? r.baselineLevelM.toFixed(4)
                              : '—'}
                          </strong>
                        </div>
                        <div>
                          Prev:{' '}
                          <strong className="text-slate-900">
                            {r.previousLevelM !== null
                              ? r.previousLevelM.toFixed(4)
                              : '—'}
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={r.rawStr}
                          onClick={(e) => e.stopPropagation()}
                          onFocus={() => selectPoint(r.point.id)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDraftValues((prev) => ({
                              ...prev,
                              [r.point.pointId]: val,
                            }));
                          }}
                          onBlur={() => {
                            if (r.isUnsaved && !r.isInvalidText) {
                              commitDraftValues(draftValues, true);
                            }
                          }}
                          placeholder="Level (m)"
                          className="min-h-[36px] flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono font-semibold text-slate-900"
                        />
                        <div className="text-right font-mono tabular-nums text-[11px] shrink-0">
                          <div className="font-bold text-slate-900">
                            Base:{' '}
                            {r.deltaBaseMm !== null
                              ? `${r.deltaBaseMm >= 0 ? '+' : ''}${r.deltaBaseMm.toFixed(1)}`
                              : '—'}
                          </div>
                          <div className="text-slate-600">
                            Prev:{' '}
                            {r.deltaPrevMm !== null
                              ? `${r.deltaPrevMm >= 0 ? '+' : ''}${r.deltaPrevMm.toFixed(1)}`
                              : '—'}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tablet / Desktop Checklist Table (md+) */}
              <div className="hidden md:block overflow-x-auto max-h-80 border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    <tr>
                      <th className="py-2 px-3">Point ID</th>
                      <th className="py-2 px-3">Set</th>
                      <th className="py-2 px-3 text-right">Base (m)</th>
                      <th className="py-2 px-3 text-right">Prev (m)</th>
                      <th className="py-2 px-3">Current Level (m)</th>
                      <th className="py-2 px-3 text-right">Δ Base (mm)</th>
                      <th className="py-2 px-3 text-right">Δ Prev (mm)</th>
                      <th className="py-2 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRows.map((r) => {
                      const isFocused = activeRow?.point.id === r.point.id;
                      return (
                        <tr
                          key={r.point.id}
                          onClick={() => selectPoint(r.point.id)}
                          className={`cursor-pointer ${
                            isFocused
                              ? 'bg-sky-50/70'
                              : r.isFlagged
                              ? 'bg-amber-50/50'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="py-1.5 px-3 font-mono font-bold text-slate-900">
                            {r.point.pointId}
                          </td>
                          <td className="py-1.5 px-3 text-slate-600">
                            {r.point.setName}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {r.baselineLevelM !== null
                              ? r.baselineLevelM.toFixed(4)
                              : '—'}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {r.previousLevelM !== null
                              ? r.previousLevelM.toFixed(4)
                              : '—'}
                          </td>
                          <td
                            className="py-1.5 px-3"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={r.rawStr}
                                onFocus={() => selectPoint(r.point.id)}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setDraftValues((prev) => ({
                                    ...prev,
                                    [r.point.pointId]: val,
                                  }));
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    commitDraftValues(draftValues, true);
                                    const nextPt = findAdjacentPoint('next');
                                    if (nextPt) selectPoint(nextPt.id);
                                  }
                                }}
                                onBlur={() => {
                                  if (r.isUnsaved && !r.isInvalidText) {
                                    commitDraftValues(draftValues, true);
                                  }
                                }}
                                placeholder="Level (m)"
                                className="w-32 min-h-[32px] rounded-md border border-slate-300 bg-white px-2 text-xs font-mono font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
                              />
                              {r.rawStr !== '' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextDrafts = { ...draftValues };
                                    delete nextDrafts[r.point.pointId];
                                    setDraftValues(nextDrafts);
                                    if (runEpochId) {
                                      commitDraftValues(nextDrafts, true);
                                    }
                                  }}
                                  title={`Clear ${r.point.pointId}`}
                                  aria-label={`Clear ${r.point.pointId}`}
                                  className="p-1 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {r.deltaBaseMm !== null
                              ? `${r.deltaBaseMm >= 0 ? '+' : ''}${r.deltaBaseMm.toFixed(1)}`
                              : '—'}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {r.deltaPrevMm !== null
                              ? `${r.deltaPrevMm >= 0 ? '+' : ''}${r.deltaPrevMm.toFixed(1)}`
                              : '—'}
                          </td>
                          <td className="py-1.5 px-3">
                            {r.isFlagged ? (
                              <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold bg-amber-100 text-amber-900">
                                <AlertTriangle className="w-3 h-3" />
                                Check Point
                              </span>
                            ) : r.deltaBaseMm !== null ? (
                              <span
                                className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold text-white"
                                style={{ backgroundColor: r.trig.hex }}
                              >
                                {r.trig.triggerLabel}
                              </span>
                            ) : (
                              <span className="text-slate-400">Pending</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
