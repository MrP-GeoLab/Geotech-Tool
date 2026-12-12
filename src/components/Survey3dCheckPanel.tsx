import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Crosshair,
  Info,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  ProjectSurvey3dData,
  Survey3dCoordValue,
  Survey3dEpoch,
  Survey3dPoint,
} from '../types/extensometer';
import {
  MISSING_READING_PRESETS,
  computeLateralMovementMm,
  computePointPerpendicularMm,
  getEffectiveBaselineSurvey3d,
  getIntegerPrefixWithDot,
  getPointCoordFromEpoch,
  getPointMissingNoteFromEpoch,
  resolvePointStructureLine,
} from '../utils/survey3dUtils';
import { evaluateDisplacementColor } from '../utils/levellingUtils';
import {
  formatDateTimeShort,
  roundPrecision,
  toLocalDateTimeInputValue,
} from '../utils/calculations';
import { FormulaTopic, Survey3dFormulaModal } from './Survey3dFormulaModal';

interface Survey3dCheckPanelProps {
  data: ProjectSurvey3dData;
  sortedSurveys: Survey3dEpoch[];
  initialResumeEpochId?: string | null;
  selectedPointId: string | null;
  onSelectPointId: (pointId: string | null) => void;
  onSelectSurveyId: (surveyId: string) => void;
  onSaveRunEpoch: (epoch: Survey3dEpoch) => void;
  onClose?: () => void;
  onNotify: (message: string) => void;
}

interface DraftCoordStrings {
  easting: string;
  northing: string;
  elevation: string;
}

type CheckFilterMode = 'all' | 'pending' | 'checked' | 'flagged';

function parseCoordInput(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/,/g, '');
  if (!trimmed) return null;
  // Bare prefix ending in "." (e.g. "532402.") means user hasn't entered decimals yet!
  if (trimmed.endsWith('.')) return null;
  if (trimmed === '-' || trimmed === '-.') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function buildDefaultDraftForPoint(
  pt: Survey3dPoint,
  prevSurvey: Survey3dEpoch | null,
  baseSurvey: Survey3dEpoch | null
): DraftCoordStrings {
  const prevCoord = getPointCoordFromEpoch(prevSurvey, pt);
  const baseCoord = getPointCoordFromEpoch(baseSurvey, pt);

  const refE = prevCoord?.easting ?? baseCoord?.easting ?? pt.baseEasting;
  const refN = prevCoord?.northing ?? baseCoord?.northing ?? pt.baseNorthing;
  const refZ = prevCoord?.elevation ?? baseCoord?.elevation ?? pt.baseElevation;

  return {
    easting: getIntegerPrefixWithDot(refE),
    northing: getIntegerPrefixWithDot(refN),
    elevation: getIntegerPrefixWithDot(refZ),
  };
}

function placeCursorAfterDot(input: HTMLInputElement) {
  requestAnimationFrame(() => {
    const val = input.value;
    const len = val.length;
    try {
      input.setSelectionRange(len, len);
    } catch {
      // ignore if input doesn't support selectionRange
    }
  });
}

function fmtMm(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
}

export function Survey3dCheckPanel({
  data,
  sortedSurveys,
  initialResumeEpochId = null,
  selectedPointId,
  onSelectPointId,
  onSelectSurveyId,
  onSaveRunEpoch,
  onClose,
  onNotify,
}: Survey3dCheckPanelProps) {
  const baselineSurvey = useMemo(() => getEffectiveBaselineSurvey3d(data), [data]);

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
      if (found) return found.label || '3D Survey Quality Check';
    }
    return '3D Survey Quality Check';
  });
  const [runOperator, setRunOperator] = useState<string>(() => {
    if (initialResumeEpochId) {
      const found = sortedSurveys.find((s) => s.id === initialResumeEpochId);
      if (found) return found.operator || '';
    }
    return '';
  });
  const [runSetupId, setRunSetupId] = useState<string>(() => {
    if (initialResumeEpochId) {
      const found = sortedSurveys.find((s) => s.id === initialResumeEpochId);
      if (found?.setupId) return found.setupId;
    }
    return '';
  });

  // Determine which epoch acts as "Previous" for comparison
  const previousSurvey = useMemo(() => {
    if (sortedSurveys.length === 0) return null;
    if (runEpochId) {
      const idx = sortedSurveys.findIndex((s) => s.id === runEpochId);
      if (idx > 0) return sortedSurveys[idx - 1];
      return null;
    }
    return sortedSurveys[sortedSurveys.length - 1];
  }, [sortedSurveys, runEpochId]);

  const [drafts, setDrafts] = useState<Record<string, DraftCoordStrings>>(() => {
    const out: Record<string, DraftCoordStrings> = {};
    const existing = initialResumeEpochId
      ? sortedSurveys.find((s) => s.id === initialResumeEpochId)
      : null;
    for (const pt of data.points) {
      const saved = existing ? getPointCoordFromEpoch(existing, pt) : null;
      if (saved) {
        out[pt.pointId] = {
          easting: String(saved.easting),
          northing: String(saved.northing),
          elevation: String(saved.elevation),
        };
      } else {
        out[pt.pointId] = buildDefaultDraftForPoint(pt, previousSurvey, baselineSurvey);
      }
    }
    return out;
  });

  const [missingNotes, setMissingNotes] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    const existing = initialResumeEpochId
      ? sortedSurveys.find((s) => s.id === initialResumeEpochId)
      : null;
    if (existing) {
      for (const pt of data.points) {
        const note = getPointMissingNoteFromEpoch(existing, pt);
        if (note) out[pt.pointId] = note;
      }
    }
    return out;
  });

  const [focusedPointId, setFocusedPointId] = useState<string>(
    () => selectedPointId || data.points[0]?.id || ''
  );
  const [setFilter, setSetFilter] = useState<string>('ALL');
  const [setupFilter, setSetupFilter] = useState<string>('ALL');
  const [filterMode, setFilterMode] = useState<CheckFilterMode>('all');
  const [warnThresholdMm, setWarnThresholdMm] = useState<number>(10);
  const [formulaModalTopic, setFormulaModalTopic] = useState<FormulaTopic | null>(null);

  const eInputRef = useRef<HTMLInputElement | null>(null);
  const syncedResumeIdRef = useRef<string | null>(initialResumeEpochId);

  // Sync when user switches which epoch to resume from outside
  useEffect(() => {
    if (!initialResumeEpochId || syncedResumeIdRef.current === initialResumeEpochId) {
      return;
    }
    const found = sortedSurveys.find((s) => s.id === initialResumeEpochId);
    if (!found) return;
    syncedResumeIdRef.current = initialResumeEpochId;
    setRunEpochId(found.id);
    setRunTimestamp(found.timestamp);
    setRunLabel(found.label || '3D Survey Quality Check');
    setRunOperator(found.operator || '');
    setRunSetupId(found.setupId || '');
    const idx = sortedSurveys.findIndex((s) => s.id === found.id);
    const prevEp = idx > 0 ? sortedSurveys[idx - 1] : null;
    const nextDrafts: Record<string, DraftCoordStrings> = {};
    const nextNotes: Record<string, string> = {};
    for (const pt of data.points) {
      const saved = getPointCoordFromEpoch(found, pt);
      if (saved) {
        nextDrafts[pt.pointId] = {
          easting: String(saved.easting),
          northing: String(saved.northing),
          elevation: String(saved.elevation),
        };
      } else {
        nextDrafts[pt.pointId] = buildDefaultDraftForPoint(
          pt,
          prevEp,
          baselineSurvey
        );
        const note = getPointMissingNoteFromEpoch(found, pt);
        if (note) nextNotes[pt.pointId] = note;
      }
    }
    setDrafts(nextDrafts);
    setMissingNotes(nextNotes);
  }, [initialResumeEpochId, sortedSurveys, data.points, baselineSurvey]);

  // Ensure any newly added points get pre-filled dot prefixes
  useEffect(() => {
    setDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const pt of data.points) {
        if (!next[pt.pointId]) {
          next[pt.pointId] = buildDefaultDraftForPoint(pt, previousSurvey, baselineSurvey);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [data.points, previousSurvey, baselineSurvey]);

  const setNames = useMemo(() => {
    const s = new Set<string>();
    for (const pt of data.points) s.add(pt.setName || 'Prism Group');
    return Array.from(s);
  }, [data.points]);

  const hmConfig = useMemo(
    () => ({
      enabled: true,
      mode: 'abs' as const,
      smoothGradient: false,
      triggers: data.triggers,
    }),
    [data.triggers]
  );

  const pointEvaluations = useMemo(() => {
    return data.points.map((pt) => {
      const draft =
        drafts[pt.pointId] ??
        buildDefaultDraftForPoint(pt, previousSurvey, baselineSurvey);

      const eVal = parseCoordInput(draft.easting);
      const nVal = parseCoordInput(draft.northing);
      const zVal = parseCoordInput(draft.elevation);
      const isComplete = eVal !== null && nVal !== null && zVal !== null;
      const hasAnyInput = eVal !== null || nVal !== null || zVal !== null;

      const baseEpochCoord = getPointCoordFromEpoch(baselineSurvey, pt);
      const base: Survey3dCoordValue | null =
        baseEpochCoord ??
        (pt.baseEasting !== null &&
        pt.baseNorthing !== null &&
        pt.baseElevation !== null
          ? {
              easting: pt.baseEasting,
              northing: pt.baseNorthing,
              elevation: pt.baseElevation,
            }
          : null);

      const prev = getPointCoordFromEpoch(previousSurvey, pt);

      const dBaseE =
        eVal !== null && base
          ? roundPrecision((eVal - base.easting) * 1000, 2)
          : null;
      const dBaseN =
        nVal !== null && base
          ? roundPrecision((nVal - base.northing) * 1000, 2)
          : null;
      const dBaseZ =
        zVal !== null && base
          ? roundPrecision((zVal - base.elevation) * 1000, 2)
          : null;

      const dPrevE =
        eVal !== null && prev
          ? roundPrecision((eVal - prev.easting) * 1000, 2)
          : null;
      const dPrevN =
        nVal !== null && prev
          ? roundPrecision((nVal - prev.northing) * 1000, 2)
          : null;
      const dPrevZ =
        zVal !== null && prev
          ? roundPrecision((zVal - prev.elevation) * 1000, 2)
          : null;

      const absDeltas = [dBaseE, dBaseN, dBaseZ, dPrevE, dPrevN, dPrevZ]
        .filter((v): v is number => v !== null)
        .map((v) => Math.abs(v));
      const maxAbsAny = absDeltas.length > 0 ? Math.max(...absDeltas) : null;

      const maxAbsBase =
        dBaseE !== null || dBaseN !== null || dBaseZ !== null
          ? Math.max(
              Math.abs(dBaseE ?? 0),
              Math.abs(dBaseN ?? 0),
              Math.abs(dBaseZ ?? 0)
            )
          : null;

      const trig = evaluateDisplacementColor(maxAbsBase, hmConfig);
      const isFlagged = maxAbsAny !== null && maxAbsAny > warnThresholdMm;

      // Detect likely integer rollover (~900..1100 mm)
      const near1mRollover = {
        easting:
          dPrevE !== null && Math.abs(Math.abs(dPrevE) - 1000) < 120
            ? dPrevE
            : dBaseE !== null && Math.abs(Math.abs(dBaseE) - 1000) < 120
            ? dBaseE
            : null,
        northing:
          dPrevN !== null && Math.abs(Math.abs(dPrevN) - 1000) < 120
            ? dPrevN
            : dBaseN !== null && Math.abs(Math.abs(dBaseN) - 1000) < 120
            ? dBaseN
            : null,
        elevation:
          dPrevZ !== null && Math.abs(Math.abs(dPrevZ) - 1000) < 120
            ? dPrevZ
            : dBaseZ !== null && Math.abs(Math.abs(dBaseZ) - 1000) < 120
            ? dBaseZ
            : null,
      };

      // Check if entered E/N/Elev actually matches another prism point much closer
      let possibleWrongPoint: { point: Survey3dPoint; distMm: number } | null = null;
      if (isFlagged && eVal !== null && nVal !== null && zVal !== null) {
        let bestDist = Infinity;
        let bestPt: Survey3dPoint | null = null;
        for (const other of data.points) {
          if (other.id === pt.id) continue;
          const oPrev = getPointCoordFromEpoch(previousSurvey, other);
          const oBase = getPointCoordFromEpoch(baselineSurvey, other);
          const oE = oPrev?.easting ?? oBase?.easting ?? other.baseEasting;
          const oN = oPrev?.northing ?? oBase?.northing ?? other.baseNorthing;
          const oZ = oPrev?.elevation ?? oBase?.elevation ?? other.baseElevation;
          if (oE === null || oN === null || oZ === null) continue;
          const distMm = Math.hypot((eVal - oE) * 1000, (nVal - oN) * 1000, (zVal - oZ) * 1000);
          if (distMm < 350 && distMm < bestDist) {
            bestDist = distMm;
            bestPt = other;
          }
        }
        if (bestPt) {
          possibleWrongPoint = { point: bestPt, distMm: roundPrecision(bestDist, 1) };
        }
      }

      const dBaseLateralMm = computeLateralMovementMm(dBaseE, dBaseN).lateralMm;
      const assignedLine = resolvePointStructureLine(pt, data.structureLines);
      const dBasePerpMm = computePointPerpendicularMm(dBaseE, dBaseN, assignedLine).perpMm;
      const missingNote = !isComplete ? (missingNotes[pt.pointId] || '').trim() : '';

      return {
        point: pt,
        draft,
        eVal,
        nVal,
        zVal,
        isComplete,
        hasAnyInput,
        missingNote,
        base,
        prev,
        dBaseE,
        dBaseN,
        dBaseZ,
        dPrevE,
        dPrevN,
        dPrevZ,
        dBaseLateralMm,
        dBasePerpMm,
        assignedLine,
        trig,
        isFlagged,
        near1mRollover,
        possibleWrongPoint,
      };
    });
  }, [
    data.points,
    data.structureLines,
    drafts,
    missingNotes,
    previousSurvey,
    baselineSurvey,
    hmConfig,
    warnThresholdMm,
  ]);

  const evalByPointId = useMemo(() => {
    const m = new Map<string, (typeof pointEvaluations)[number]>();
    for (const ev of pointEvaluations) m.set(ev.point.id, ev);
    return m;
  }, [pointEvaluations]);

  const filteredEvaluations = useMemo(() => {
    return pointEvaluations.filter((ev) => {
      if (
        setFilter !== 'ALL' &&
        (ev.point.setName || 'Prism Group') !== setFilter
      ) {
        return false;
      }
      if (setupFilter !== 'ALL') {
        const assigned = ev.point.assignedSetupIds ?? [];
        const targetSetup = data.setups.find((s) => s.id === setupFilter);
        const matchesId = assigned.includes(setupFilter);
        const matchesName =
          targetSetup &&
          assigned.some(
            (a) =>
              a.trim().toLowerCase() === targetSetup.name.trim().toLowerCase()
          );
        if (!matchesId && !matchesName) return false;
      }
      if (filterMode === 'pending') return !ev.isComplete && !ev.missingNote;
      if (filterMode === 'checked') return ev.isComplete || Boolean(ev.missingNote);
      if (filterMode === 'flagged') return ev.isFlagged;
      return true;
    });
  }, [pointEvaluations, setFilter, setupFilter, filterMode, data.setups]);

  const activeEval =
    evalByPointId.get(focusedPointId) ??
    filteredEvaluations[0] ??
    pointEvaluations[0] ??
    null;

  const commitDraftsToEpoch = (
    nextDrafts: Record<string, DraftCoordStrings>,
    nextMissingNotes: Record<string, string> = missingNotes
  ) => {
    const coordsByPointId: Record<string, Survey3dCoordValue | null> = {};
    const cleanMissingNotes: Record<string, string> = {};
    let completeCount = 0;

    for (const pt of data.points) {
      const d = nextDrafts[pt.pointId];
      const e = parseCoordInput(d?.easting);
      const n = parseCoordInput(d?.northing);
      const z = parseCoordInput(d?.elevation);
      if (e !== null && n !== null && z !== null) {
        coordsByPointId[pt.pointId] = {
          easting: roundPrecision(e, 4),
          northing: roundPrecision(n, 4),
          elevation: roundPrecision(z, 4),
        };
        completeCount += 1;
      } else {
        const note = (nextMissingNotes[pt.pointId] || '').trim();
        if (note) {
          coordsByPointId[pt.pointId] = null;
          cleanMissingNotes[pt.pointId] = note;
        }
      }
    }

    const missingCount = Object.keys(cleanMissingNotes).length;
    if (completeCount === 0 && missingCount === 0 && !runEpochId) {
      return;
    }

    const epochId =
      runEpochId ||
      `s3d-ep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (!runEpochId) {
      setRunEpochId(epochId);
    }

    const epoch: Survey3dEpoch = {
      id: epochId,
      timestamp: runTimestamp || toLocalDateTimeInputValue(),
      label: runLabel.trim() || '3D Survey Quality Check',
      operator: runOperator.trim() || undefined,
      setupId: runSetupId || undefined,
      coordsByPointId,
      missingNotesByPointId:
        missingCount > 0 ? cleanMissingNotes : undefined,
    };

    onSaveRunEpoch(epoch);
    onSelectSurveyId(epochId);
  };

  const updatePointField = (
    pt: Survey3dPoint,
    axis: keyof DraftCoordStrings,
    value: string,
    autoPersist = true
  ) => {
    const cur =
      drafts[pt.pointId] ??
      buildDefaultDraftForPoint(pt, previousSurvey, baselineSurvey);
    const updatedPointDraft: DraftCoordStrings = {
      ...cur,
      [axis]: value,
    };
    const next: Record<string, DraftCoordStrings> = {
      ...drafts,
      [pt.pointId]: updatedPointDraft,
    };
    setDrafts(next);

    const e = parseCoordInput(updatedPointDraft.easting);
    const n = parseCoordInput(updatedPointDraft.northing);
    const z = parseCoordInput(updatedPointDraft.elevation);
    let nextNotes = missingNotes;
    if ((e !== null || n !== null || z !== null) && missingNotes[pt.pointId]) {
      nextNotes = { ...missingNotes };
      delete nextNotes[pt.pointId];
      setMissingNotes(nextNotes);
    }
    if (autoPersist && e !== null && n !== null && z !== null) {
      commitDraftsToEpoch(next, nextNotes);
    }
  };

  const updatePointMissingNote = (
    pt: Survey3dPoint,
    noteText: string,
    autoPersist = true
  ) => {
    const nextNotes = { ...missingNotes };
    const trimmed = noteText;
    if (trimmed.trim()) {
      nextNotes[pt.pointId] = trimmed;
    } else {
      delete nextNotes[pt.pointId];
    }
    setMissingNotes(nextNotes);

    let nextDrafts = drafts;
    if (trimmed.trim()) {
      const reset = buildDefaultDraftForPoint(pt, previousSurvey, baselineSurvey);
      nextDrafts = { ...drafts, [pt.pointId]: reset };
      setDrafts(nextDrafts);
    }

    if (autoPersist) {
      commitDraftsToEpoch(nextDrafts, nextNotes);
    }
  };

  const adjustAxisByMeter = (
    pt: Survey3dPoint,
    axis: keyof DraftCoordStrings,
    deltaM: number
  ) => {
    const cur =
      drafts[pt.pointId] ??
      buildDefaultDraftForPoint(pt, previousSurvey, baselineSurvey);
    const parsed = parseCoordInput(cur[axis]);
    if (parsed === null) return;
    const adjusted = roundPrecision(parsed + deltaM, 4);
    updatePointField(pt, axis, String(adjusted), true);
  };

  const resetPointToPrefix = (pt: Survey3dPoint) => {
    const reset = buildDefaultDraftForPoint(pt, previousSurvey, baselineSurvey);
    const next = { ...drafts, [pt.pointId]: reset };
    const nextNotes = { ...missingNotes };
    delete nextNotes[pt.pointId];
    setDrafts(next);
    setMissingNotes(nextNotes);
    if (runEpochId) {
      commitDraftsToEpoch(next, nextNotes);
    }
  };

  const handleStartFreshCheck = () => {
    const blank: Record<string, DraftCoordStrings> = {};
    const latestEpoch = sortedSurveys[sortedSurveys.length - 1] ?? null;
    for (const pt of data.points) {
      blank[pt.pointId] = buildDefaultDraftForPoint(pt, latestEpoch, baselineSurvey);
    }
    setRunEpochId(null);
    setRunTimestamp(toLocalDateTimeInputValue());
    setRunLabel('3D Survey Quality Check');
    setDrafts(blank);
    setMissingNotes({});
    onNotify('Started fresh 3D quality check with integer coordinate prefixes');
  };

  const handleMoveReadingToPoint = (
    fromPt: Survey3dPoint,
    toPt: Survey3dPoint,
    vals: DraftCoordStrings
  ) => {
    const resetFrom = buildDefaultDraftForPoint(fromPt, previousSurvey, baselineSurvey);
    const next = {
      ...drafts,
      [fromPt.pointId]: resetFrom,
      [toPt.pointId]: vals,
    };
    const nextNotes = { ...missingNotes };
    delete nextNotes[toPt.pointId];
    setDrafts(next);
    setMissingNotes(nextNotes);
    commitDraftsToEpoch(next, nextNotes);
    setFocusedPointId(toPt.id);
    onSelectPointId(toPt.id);
    onNotify(`Moved coordinate check from ${fromPt.pointId} to ${toPt.pointId}`);
  };

  const completeCount = pointEvaluations.filter(
    (e) => e.isComplete || Boolean(e.missingNote)
  ).length;
  const flaggedCount = pointEvaluations.filter((e) => e.isFlagged).length;

  const moveFocus = (dir: -1 | 1) => {
    if (filteredEvaluations.length === 0) return;
    const idx = filteredEvaluations.findIndex((e) => e.point.id === focusedPointId);
    const nextIdx =
      idx === -1
        ? 0
        : (idx + dir + filteredEvaluations.length) % filteredEvaluations.length;
    const nextPt = filteredEvaluations[nextIdx].point;
    setFocusedPointId(nextPt.id);
    onSelectPointId(nextPt.id);
  };

  const saveAndNextPending = () => {
    commitDraftsToEpoch(drafts, missingNotes);
    if (filteredEvaluations.length === 0) return;
    const curIdx = filteredEvaluations.findIndex((e) => e.point.id === focusedPointId);
    for (let step = 1; step <= filteredEvaluations.length; step++) {
      const cand =
        filteredEvaluations[(Math.max(0, curIdx) + step) % filteredEvaluations.length];
      if (!cand.isComplete && !cand.missingNote) {
        setFocusedPointId(cand.point.id);
        onSelectPointId(cand.point.id);
        requestAnimationFrame(() => {
          if (eInputRef.current) {
            eInputRef.current.focus();
            placeCursorAfterDot(eInputRef.current);
          }
        });
        return;
      }
    }
    moveFocus(1);
  };

  if (data.points.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center space-y-2">
        <Crosshair className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
        <h3 className="text-sm font-bold text-slate-900">No prism points configured</h3>
        <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
          Add prism points or upload a coordinates spreadsheet first so their integer
          prefixes (up to the decimal dot) can be pre-filled here.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Quality Check Run Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>Field Quality Check &amp; Total Station Entry</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Each coordinate cell starts pre-filled up to the decimal dot (e.g.{' '}
              <span className="font-mono font-semibold text-slate-700">532402.</span>
              ) — type just the decimals or edit the whole number if metres changed.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStartFreshCheck}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Check Run</span>
            </button>
            <button
              type="button"
              onClick={() => {
                commitDraftsToEpoch(drafts);
                onNotify('Saved 3D quality check readings to survey epoch');
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-xs font-semibold text-white hover:bg-sky-700"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Save Epoch ({completeCount}/{data.points.length})</span>
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            )}
          </div>
        </div>

        {/* Epoch metadata + Tolerance */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Date &amp; Time
            </label>
            <input
              type="datetime-local"
              value={runTimestamp}
              onChange={(e) => setRunTimestamp(e.target.value)}
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono text-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Survey Set Label
            </label>
            <input
              type="text"
              value={runLabel}
              onChange={(e) => setRunLabel(e.target.value)}
              placeholder="e.g. Check Run 1"
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Surveyor
            </label>
            <input
              type="text"
              value={runOperator}
              onChange={(e) => setRunOperator(e.target.value)}
              placeholder="Optional"
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Setup Station
            </label>
            <select
              value={runSetupId}
              onChange={(e) => setRunSetupId(e.target.value)}
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800"
            >
              <option value="">Any / Mixed Setups</option>
              {data.setups.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              Quality Warn Flag (± mm)
            </label>
            <input
              type="number"
              min={1}
              step={1}
              value={warnThresholdMm}
              onChange={(e) =>
                setWarnThresholdMm(Math.max(1, Number(e.target.value) || 10))
              }
              className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono font-semibold text-slate-900"
            />
          </div>
        </div>

        {/* Summary Progress & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-semibold text-emerald-900">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {completeCount} / {data.points.length} Checked
              </span>
            </span>
            {flaggedCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-300 px-2.5 py-1 font-semibold text-amber-900">
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{flaggedCount} Exceeds ±{warnThresholdMm}mm</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="Filter by Set"
              value={setFilter}
              onChange={(e) => setSetFilter(e.target.value)}
              className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800"
            >
              <option value="ALL">All Sets</option>
              {setNames.map((sn) => (
                <option key={sn} value={sn}>
                  {sn}
                </option>
              ))}
            </select>
            {data.setups.length > 0 && (
              <select
                aria-label="Filter by Setup"
                value={setupFilter}
                onChange={(e) => setSetupFilter(e.target.value)}
                className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800"
              >
                <option value="ALL">All Setups</option>
                {data.setups.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-4 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'pending', label: 'Pending' },
                  { id: 'checked', label: 'Done' },
                  { id: 'flagged', label: 'Warn' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setFilterMode(m.id)}
                  className={`min-h-[30px] rounded-md px-2 text-[11px] font-semibold ${
                    filterMode === m.id
                      ? 'bg-white text-sky-900 shadow-2xs'
                      : 'text-slate-600'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Active Point Quick-Entry Card */}
      {activeEval && (
        <div className="rounded-xl border border-sky-200 bg-white p-4 space-y-3.5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base sm:text-lg font-mono font-bold text-slate-900">
                  {activeEval.point.pointId}
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                  {activeEval.point.setName}
                </span>
                {activeEval.isComplete && (
                  <span
                    className="rounded-md px-2 py-0.5 text-xs font-bold text-white"
                    style={{ backgroundColor: activeEval.trig.hex }}
                  >
                    {activeEval.trig.triggerLabel}
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {baselineSurvey
                  ? `Base: ${formatDateTimeShort(baselineSurvey.timestamp)}`
                  : 'Base coordinates'}{' '}
                ·{' '}
                {previousSurvey
                  ? `Prev: ${formatDateTimeShort(previousSurvey.timestamp)}`
                  : 'No previous epoch'}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => moveFocus(-1)}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                onClick={() => moveFocus(1)}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <span>Next</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => resetPointToPrefix(activeEval.point)}
                title="Reset point back to integer dot prefix"
                className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 3 Coordinate Inputs pre-filled to the dot + Reference & Live Deltas */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  axis: 'easting' as const,
                  label: 'Easting (m)',
                  baseVal: activeEval.base?.easting ?? null,
                  prevVal: activeEval.prev?.easting ?? null,
                  dBase: activeEval.dBaseE,
                  dPrev: activeEval.dPrevE,
                  roll: activeEval.near1mRollover.easting,
                  isFirst: true,
                },
                {
                  axis: 'northing' as const,
                  label: 'Northing (m)',
                  baseVal: activeEval.base?.northing ?? null,
                  prevVal: activeEval.prev?.northing ?? null,
                  dBase: activeEval.dBaseN,
                  dPrev: activeEval.dPrevN,
                  roll: activeEval.near1mRollover.northing,
                  isFirst: false,
                },
                {
                  axis: 'elevation' as const,
                  label: 'Elevation (m)',
                  baseVal: activeEval.base?.elevation ?? null,
                  prevVal: activeEval.prev?.elevation ?? null,
                  dBase: activeEval.dBaseZ,
                  dPrev: activeEval.dPrevZ,
                  roll: activeEval.near1mRollover.elevation,
                  isFirst: false,
                },
              ] as const
            ).map((cfg) => {
              const highDelta =
                (cfg.dBase !== null && Math.abs(cfg.dBase) > warnThresholdMm) ||
                (cfg.dPrev !== null && Math.abs(cfg.dPrev) > warnThresholdMm);

              return (
                <div
                  key={cfg.axis}
                  className={`rounded-xl border p-3 space-y-2 ${
                    highDelta
                      ? 'border-amber-300 bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-800">
                      {cfg.label}
                    </label>
                    <span className="text-[11px] font-mono text-slate-500">
                      Prev: {cfg.prevVal !== null ? cfg.prevVal.toFixed(4) : '—'}
                    </span>
                  </div>

                  <input
                    ref={cfg.isFirst ? eInputRef : undefined}
                    type="text"
                    inputMode="decimal"
                    value={activeEval.draft[cfg.axis]}
                    onFocus={(e) => placeCursorAfterDot(e.currentTarget)}
                    onChange={(e) =>
                      updatePointField(activeEval.point, cfg.axis, e.target.value, true)
                    }
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base font-mono font-bold text-slate-900 focus:border-sky-600 focus:outline-none"
                  />

                  <div className="grid grid-cols-2 gap-1.5 text-xs font-mono">
                    <div className="rounded-lg bg-white border border-slate-200 px-2 py-1">
                      <span className="text-[10px] font-sans text-slate-500 block">
                        Δ vs Base
                      </span>
                      <span
                        className={`font-bold ${
                          cfg.dBase !== null && Math.abs(cfg.dBase) > warnThresholdMm
                            ? 'text-amber-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {fmtMm(cfg.dBase)} mm
                      </span>
                    </div>
                    <div className="rounded-lg bg-white border border-slate-200 px-2 py-1">
                      <span className="text-[10px] font-sans text-slate-500 block">
                        Δ vs Prev
                      </span>
                      <span
                        className={`font-bold ${
                          cfg.dPrev !== null && Math.abs(cfg.dPrev) > warnThresholdMm
                            ? 'text-amber-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {fmtMm(cfg.dPrev)} mm
                      </span>
                    </div>
                  </div>

                  {/* ±1m integer boundary helper when typed decimal crossed integer metre */}
                  {cfg.roll !== null && (
                    <div className="flex items-center justify-between gap-1.5 rounded-lg bg-amber-100/80 px-2 py-1 text-[11px] text-amber-950">
                      <span>Metre rollover (~1 m)?</span>
                      <button
                        type="button"
                        onClick={() =>
                          adjustAxisByMeter(
                            activeEval.point,
                            cfg.axis,
                            cfg.roll! > 0 ? -1 : 1
                          )
                        }
                        className="rounded bg-amber-700 px-2 py-0.5 font-mono font-bold text-white hover:bg-amber-800"
                      >
                        {cfg.roll > 0 ? '-1 m' : '+1 m'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Wrong-Point Match Alert */}
          {activeEval.possibleWrongPoint && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  Typed coordinates differ noticeably from{' '}
                  <strong className="font-mono">{activeEval.point.pointId}</strong>, but
                  sit within{' '}
                  <strong>{activeEval.possibleWrongPoint.distMm} mm</strong> of{' '}
                  <strong className="font-mono">
                    {activeEval.possibleWrongPoint.point.pointId}
                  </strong>
                  . Are you aiming at the wrong prism?
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleMoveReadingToPoint(
                    activeEval.point,
                    activeEval.possibleWrongPoint!.point,
                    activeEval.draft
                  )
                }
                className="min-h-[34px] shrink-0 rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white hover:bg-amber-800"
              >
                Move to {activeEval.possibleWrongPoint.point.pointId}
              </button>
            </div>
          )}

          {/* No Reading Reason / Note */}
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800">
                No Reading Reason (if prism cannot be read)
              </label>
              {activeEval.missingNote && (
                <button
                  type="button"
                  onClick={() => updatePointMissingNote(activeEval.point, '', true)}
                  className="text-[11px] font-semibold text-rose-700 hover:underline"
                >
                  Clear Note
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={missingNotes[activeEval.point.pointId] ?? ''}
                onChange={(e) =>
                  updatePointMissingNote(activeEval.point, e.target.value, true)
                }
                placeholder="e.g. Prism obstructed"
                className="flex-1 min-w-[200px] min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-1">
                {MISSING_READING_PRESETS.slice(0, 3).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      updatePointMissingNote(activeEval.point, preset, true)
                    }
                    className={`min-h-[30px] rounded-lg border px-2 text-[11px] font-semibold ${
                      activeEval.missingNote === preset
                        ? 'border-amber-600 bg-amber-600 text-white'
                        : 'border-amber-200 bg-white text-amber-900 hover:bg-amber-50'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={saveAndNextPending}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              <span>Save &amp; Next Pending</span>
            </button>
          </div>
        </div>
      )}

      {/* Checklist Table (Desktop/Tablet) + Mobile Cards */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
            All Prism Points Checklist ({filteredEvaluations.length})
          </span>
          <span className="text-xs text-slate-500">
            Tap any row to focus or type decimals directly
          </span>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-200">
          {filteredEvaluations.map((ev) => {
            const focused = activeEval?.point.id === ev.point.id;
            return (
              <div
                key={ev.point.id}
                onClick={() => {
                  setFocusedPointId(ev.point.id);
                  onSelectPointId(ev.point.id);
                }}
                className={`p-3.5 space-y-2.5 cursor-pointer ${
                  focused ? 'bg-sky-50/70' : 'bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {ev.point.pointId}
                    </span>
                    <span className="text-xs text-slate-500">{ev.point.setName}</span>
                  </div>
                  {ev.isComplete ? (
                    <span
                      className="rounded-md px-2 py-0.5 text-[11px] font-bold text-white"
                      style={{ backgroundColor: ev.trig.hex }}
                    >
                      {ev.isFlagged ? `Warn · ${ev.trig.triggerLabel}` : ev.trig.triggerLabel}
                    </span>
                  ) : ev.missingNote ? (
                    <span className="rounded-md bg-amber-100 border border-amber-300 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                      {ev.missingNote}
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400">
                      Pending
                    </span>
                  )}
                </div>

                <div
                  className="grid grid-cols-3 gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500">
                      E (m)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={ev.draft.easting}
                      onFocus={(e) => placeCursorAfterDot(e.currentTarget)}
                      onChange={(e) =>
                        updatePointField(ev.point, 'easting', e.target.value, true)
                      }
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500">
                      N (m)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={ev.draft.northing}
                      onFocus={(e) => placeCursorAfterDot(e.currentTarget)}
                      onChange={(e) =>
                        updatePointField(ev.point, 'northing', e.target.value, true)
                      }
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500">
                      Elev (m)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={ev.draft.elevation}
                      onFocus={(e) => placeCursorAfterDot(e.currentTarget)}
                      onChange={(e) =>
                        updatePointField(ev.point, 'elevation', e.target.value, true)
                      }
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono font-bold text-slate-900"
                    />
                  </div>
                </div>

                <div
                  className="flex items-center gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="text"
                    value={missingNotes[ev.point.pointId] ?? ''}
                    onChange={(e) =>
                      updatePointMissingNote(ev.point, e.target.value, true)
                    }
                    placeholder="No reading note (e.g. Prism obstructed)..."
                    className="flex-1 min-h-[32px] rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] text-slate-800"
                  />
                  {!ev.missingNote && (
                    <button
                      type="button"
                      onClick={() =>
                        updatePointMissingNote(ev.point, 'Prism obstructed', true)
                      }
                      className="min-h-[32px] shrink-0 rounded-lg border border-amber-300 bg-amber-50 px-2 text-[10px] font-semibold text-amber-900"
                    >
                      Obstructed
                    </button>
                  )}
                </div>

                {ev.hasAnyInput && (
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono text-slate-700 bg-slate-50 rounded-lg p-2">
                    <div>
                      <span className="font-sans text-slate-500">Δ Base: </span>
                      E {fmtMm(ev.dBaseE)} · N {fmtMm(ev.dBaseN)} · Z {fmtMm(ev.dBaseZ)}
                    </div>
                    <div>
                      <span className="font-sans text-slate-500">Lat / Perp: </span>
                      {ev.dBaseLateralMm !== null ? `${ev.dBaseLateralMm.toFixed(1)}mm` : '—'}
                      {ev.dBasePerpMm !== null ? ` / ${fmtMm(ev.dBasePerpMm)}mm` : ''}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Tablet / Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100 text-[11px] font-bold text-slate-700">
                <th className="px-3 py-2.5">Point</th>
                <th className="px-2 py-2.5">Easting (m)</th>
                <th className="px-2 py-2.5">Northing (m)</th>
                <th className="px-2 py-2.5">Elevation (m)</th>
                <th className="px-2 py-2.5 text-right">ΔE / ΔN / ΔZ vs Base (mm)</th>
                <th className="px-2 py-2.5 text-right">
                  <span className="inline-flex items-center justify-end gap-1">
                    <span>Lateral</span>
                    <button
                      type="button"
                      onClick={() => setFormulaModalTopic('lateral')}
                      title="View Lateral formula"
                      className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-sky-100 text-sky-800 hover:bg-sky-200"
                    >
                      <Info className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </span>
                </th>
                <th className="px-2 py-2.5 text-right">
                  <span className="inline-flex items-center justify-end gap-1">
                    <span>Perp</span>
                    <button
                      type="button"
                      onClick={() => setFormulaModalTopic('perpendicular')}
                      title="View Perpendicular formula"
                      className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-violet-100 text-violet-800 hover:bg-violet-200"
                    >
                      <Info className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </span>
                </th>
                <th className="px-2 py-2.5 text-right">ΔE / ΔN / ΔZ vs Prev (mm)</th>
                <th className="px-2 py-2.5">No Reading Note</th>
                <th className="px-3 py-2.5 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredEvaluations.map((ev) => {
                const focused = activeEval?.point.id === ev.point.id;
                return (
                  <tr
                    key={ev.point.id}
                    onClick={() => {
                      setFocusedPointId(ev.point.id);
                      onSelectPointId(ev.point.id);
                    }}
                    className={`cursor-pointer ${
                      focused ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3 py-2">
                      <div className="font-mono font-bold text-slate-900">
                        {ev.point.pointId}
                      </div>
                      <div className="text-[11px] text-slate-500">{ev.point.setName}</div>
                    </td>
                    <td
                      className="px-2 py-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        value={ev.draft.easting}
                        onFocus={(e) => placeCursorAfterDot(e.currentTarget)}
                        onChange={(e) =>
                          updatePointField(ev.point, 'easting', e.target.value, true)
                        }
                        className="w-28 min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 font-mono font-semibold text-slate-900"
                      />
                    </td>
                    <td
                      className="px-2 py-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        value={ev.draft.northing}
                        onFocus={(e) => placeCursorAfterDot(e.currentTarget)}
                        onChange={(e) =>
                          updatePointField(ev.point, 'northing', e.target.value, true)
                        }
                        className="w-28 min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 font-mono font-semibold text-slate-900"
                      />
                    </td>
                    <td
                      className="px-2 py-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        inputMode="decimal"
                        value={ev.draft.elevation}
                        onFocus={(e) => placeCursorAfterDot(e.currentTarget)}
                        onChange={(e) =>
                          updatePointField(ev.point, 'elevation', e.target.value, true)
                        }
                        className="w-24 min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 font-mono font-semibold text-slate-900"
                      />
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-slate-800 whitespace-nowrap">
                      {ev.hasAnyInput
                        ? `${fmtMm(ev.dBaseE)} / ${fmtMm(ev.dBaseN)} / ${fmtMm(ev.dBaseZ)}`
                        : '—'}
                    </td>
                    <td className="px-2 py-2 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                      {ev.dBaseLateralMm !== null ? `${ev.dBaseLateralMm.toFixed(1)}` : '—'}
                    </td>
                    <td className="px-2 py-2 text-right font-mono font-bold text-violet-950 whitespace-nowrap">
                      {ev.dBasePerpMm !== null ? fmtMm(ev.dBasePerpMm) : '—'}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-slate-700 whitespace-nowrap">
                      {ev.hasAnyInput
                        ? `${fmtMm(ev.dPrevE)} / ${fmtMm(ev.dPrevN)} / ${fmtMm(ev.dPrevZ)}`
                        : '—'}
                    </td>
                    <td
                      className="px-2 py-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        value={missingNotes[ev.point.pointId] ?? ''}
                        onChange={(e) =>
                          updatePointMissingNote(ev.point, e.target.value, true)
                        }
                        placeholder="e.g. Prism obstructed"
                        className="w-36 min-h-[32px] rounded-lg border border-slate-200 bg-white px-2 text-[11px] text-slate-800"
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      {ev.isComplete ? (
                        <span
                          className="inline-block rounded-md px-2 py-0.5 text-[11px] font-bold text-white"
                          style={{ backgroundColor: ev.trig.hex }}
                        >
                          {ev.isFlagged ? `Warn (${ev.trig.triggerLabel})` : ev.trig.triggerLabel}
                        </span>
                      ) : ev.missingNote ? (
                        <span className="inline-block rounded-md bg-amber-100 border border-amber-300 px-2 py-0.5 text-[11px] font-bold text-amber-900 max-w-[130px] truncate">
                          {ev.missingNote}
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-400">
                          Pending
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {formulaModalTopic && (
        <Survey3dFormulaModal
          topic={formulaModalTopic}
          structureLines={data.structureLines ?? []}
          onClose={() => setFormulaModalTopic(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
