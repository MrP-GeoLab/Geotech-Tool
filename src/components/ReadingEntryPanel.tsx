import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  SkipForward,
  Check,
  X,
} from 'lucide-react';
import {
  CasingAdjustmentType,
  DeltaUnit,
  InputMethod,
  MagExInstallationData,
  MagnetReading,
  ReadingSession,
  ReadingUnit,
} from '../types/extensometer';
import {
  buildDefaultMagnetsFromPrevious,
  computePointDelta,
  computeSessionOffsets,
  findMagnetValue,
  formatDelta,
  formatMagnetCode,
  formatReadingNumber,
  getAdjustedPointValue,
  getDeltaDirection,
  toLocalDateTimeInputValue,
} from '../utils/calculations';
import { parseVoiceUtterance } from '../utils/voiceParser';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface ReadingEntryPanelProps {
  boreholeName: string;
  unit: ReadingUnit;
  deltaUnit: DeltaUnit;
  sortedReadings: ReadingSession[];
  installation?: MagExInstallationData;
  editingReading: ReadingSession | null;
  initialMode?: 'manual' | 'voice';
  onSave: (reading: ReadingSession, isEdit: boolean) => void;
  onCancel: () => void;
}

interface MagnetDraft {
  id: string;
  label: string;
  valueStr: string;
}

type ActiveTarget =
  | { kind: 'casing' }
  | { kind: 'datum' }
  | { kind: 'magnet'; index: number };

export function ReadingEntryPanel({
  boreholeName,
  unit,
  deltaUnit,
  sortedReadings,
  installation,
  editingReading,
  initialMode = 'manual',
  onSave,
  onCancel,
}: ReadingEntryPanelProps) {
  const [entryMode, setEntryMode] = useState<'manual' | 'voice'>(initialMode);
  const [timestamp, setTimestamp] = useState<string>(() =>
    editingReading ? editingReading.timestamp : toLocalDateTimeInputValue()
  );
  const [operator, setOperator] = useState<string>(() => editingReading?.operator || '');
  const [notes, setNotes] = useState<string>(() => editingReading?.notes || '');
  const [adjustmentType, setAdjustmentType] = useState<CasingAdjustmentType>(
    () => editingReading?.casingAdjustment?.type ?? 'none'
  );
  const [adjustmentAmountStr, setAdjustmentAmountStr] = useState<string>(() =>
    editingReading?.casingAdjustment?.amount
      ? String(editingReading.casingAdjustment.amount)
      : ''
  );

  const [includeCasing, setIncludeCasing] = useState<boolean>(() => {
    if (editingReading) return editingReading.casingDepth !== null;
    if (sortedReadings.length > 0) {
      return sortedReadings[sortedReadings.length - 1].casingDepth !== null;
    }
    return true;
  });

  const [casingStr, setCasingStr] = useState<string>(() =>
    editingReading && editingReading.casingDepth !== null
      ? String(editingReading.casingDepth)
      : ''
  );

  const [datumStr, setDatumStr] = useState<string>(() =>
    editingReading && editingReading.datum !== null
      ? String(editingReading.datum)
      : ''
  );

  const [magnets, setMagnets] = useState<MagnetDraft[]>(() => {
    if (editingReading) {
      return editingReading.magnets.map((m) => ({
        id: m.id,
        label: m.label,
        valueStr: m.value !== null ? String(m.value) : '',
      }));
    }
    return buildDefaultMagnetsFromPrevious(sortedReadings, installation).map((m) => ({
      id: m.id,
      label: m.label,
      valueStr: '',
    }));
  });

  // Active target for voice dictation: Casing Depth (optional) -> Datum -> M01, M02...
  const [activeTarget, setActiveTarget] = useState<ActiveTarget>(() =>
    includeCasing ? { kind: 'casing' } : { kind: 'datum' }
  );

  // Voice state
  const [isListening, setIsListening] = useState(false);
  const [speakFeedback, setSpeakFeedback] = useState(true);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastVoiceAction, setLastVoiceAction] = useState<string | null>(null);
  const [commandInput, setCommandInput] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const isListeningRef = useRef(false);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Determine comparison readings & cumulative casing extension/reduction offset
  const sessionOffsets = computeSessionOffsets(sortedReadings);

  const { previousReading, baselineReading, priorCumulativeOffset } = (() => {
    if (!editingReading) {
      const prev =
        sortedReadings.length > 0
          ? sortedReadings[sortedReadings.length - 1]
          : undefined;
      return {
        previousReading: prev,
        baselineReading: sortedReadings.length > 0 ? sortedReadings[0] : undefined,
        priorCumulativeOffset: prev
          ? sessionOffsets.get(prev.id)?.cumulativeOffset ?? 0
          : 0,
      };
    }
    const editIdx = sortedReadings.findIndex((r) => r.id === editingReading.id);
    const prev = editIdx > 0 ? sortedReadings[editIdx - 1] : undefined;
    return {
      previousReading: prev,
      baselineReading: editIdx > 0 ? sortedReadings[0] : undefined,
      priorCumulativeOffset: prev
        ? sessionOffsets.get(prev.id)?.cumulativeOffset ?? 0
        : 0,
    };
  })();

  const parsedEventAmount = (() => {
    const n = Number(adjustmentAmountStr.trim().replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : 0;
  })();

  const currentCumulativeOffset =
    priorCumulativeOffset +
    (adjustmentType === 'extension'
      ? parsedEventAmount
      : adjustmentType === 'reduction'
      ? -parsedEventAmount
      : 0);

  const prevOffset = previousReading
    ? sessionOffsets.get(previousReading.id)?.cumulativeOffset ?? 0
    : 0;
  const baseOffset = baselineReading
    ? sessionOffsets.get(baselineReading.id)?.cumulativeOffset ?? 0
    : 0;

  const speakText = (text: string) => {
    if (
      !speakFeedback ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window)
    ) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore synthesis errors
    }
  };

  // Refs holding latest state for SpeechRecognition callback
  const stateRef = useRef({
    includeCasing,
    casingStr,
    datumStr,
    magnets,
    activeTarget,
    previousReading,
  });
  stateRef.current = {
    includeCasing,
    casingStr,
    datumStr,
    magnets,
    activeTarget,
    previousReading,
  };

  const handleSaveRef = useRef<() => void>(() => {});

  const parseDraftNumber = (str: string): number | null => {
    const cleaned = str.trim().replace(',', '.');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };

  const buildAndSubmit = (methodOverride?: InputMethod) => {
    const parsedCasing = includeCasing ? parseDraftNumber(casingStr) : null;
    const parsedDatum = parseDraftNumber(datumStr);
    const parsedMagnets: MagnetReading[] = magnets
      .filter((m) => m.label.trim() !== '' || m.valueStr.trim() !== '')
      .map((m, idx) => ({
        id: m.id,
        label: m.label.trim() || formatMagnetCode(idx),
        value: parseDraftNumber(m.valueStr),
      }));

    const hasAnyValue =
      parsedCasing !== null ||
      parsedDatum !== null ||
      parsedMagnets.some((m) => m.value !== null);

    if (!hasAnyValue) {
      setValidationError(
        'Enter at least one Casing Depth, Datum, or Magnet reading before saving.'
      );
      return;
    }

    setValidationError(null);

    const adjAmount = parseDraftNumber(adjustmentAmountStr);
    const casingAdjustment =
      adjustmentType !== 'none' && adjAmount !== null && adjAmount > 0
        ? { type: adjustmentType, amount: adjAmount }
        : undefined;

    const session: ReadingSession = {
      id: editingReading ? editingReading.id : crypto.randomUUID(),
      timestamp: timestamp || toLocalDateTimeInputValue(),
      operator: operator.trim() || undefined,
      notes: notes.trim() || undefined,
      inputMethod:
        methodOverride ??
        (editingReading
          ? editingReading.inputMethod
          : entryMode === 'voice'
          ? 'voice'
          : 'manual'),
      casingDepth: parsedCasing,
      datum: parsedDatum,
      magnets: parsedMagnets,
      casingAdjustment,
    };

    if (isListeningRef.current) {
      stopListening();
    }

    onSave(session, Boolean(editingReading));
  };

  handleSaveRef.current = () => buildAndSubmit('voice');

  const applyVoiceTranscript = (rawTranscript: string) => {
    const cmd = parseVoiceUtterance(rawTranscript);
    const snap = stateRef.current;

    switch (cmd.type) {
      case 'set_casing': {
        setIncludeCasing(true);
        setCasingStr(cmd.value.toFixed(3));
        setActiveTarget({ kind: 'datum' });
        setLastVoiceAction(`Casing Depth set to ${cmd.value.toFixed(3)} ${unit}`);
        speakText(`Casing ${cmd.value.toFixed(3)}`);
        break;
      }

      case 'set_datum': {
        setDatumStr(cmd.value.toFixed(3));
        setActiveTarget({ kind: 'magnet', index: 0 });
        setLastVoiceAction(`Datum set to ${cmd.value.toFixed(3)} ${unit}`);
        speakText(`Datum ${cmd.value.toFixed(3)}`);
        break;
      }

      case 'set_magnet': {
        const targetIdx = cmd.index - 1;
        let labelUsed = formatMagnetCode(targetIdx);
        setMagnets((prev) => {
          const next = [...prev];
          while (next.length <= targetIdx) {
            next.push({
              id: crypto.randomUUID(),
              label: formatMagnetCode(next.length),
              valueStr: '',
            });
          }
          labelUsed = next[targetIdx].label;
          next[targetIdx] = {
            ...next[targetIdx],
            valueStr: cmd.value.toFixed(3),
          };
          return next;
        });
        setActiveTarget({ kind: 'magnet', index: targetIdx + 1 });
        setLastVoiceAction(`${labelUsed} set to ${cmd.value.toFixed(3)} ${unit}`);
        speakText(`${labelUsed}, ${cmd.value.toFixed(3)}`);
        break;
      }

      case 'set_current': {
        if (snap.activeTarget.kind === 'casing' && snap.includeCasing) {
          setCasingStr(cmd.value.toFixed(3));
          setActiveTarget({ kind: 'datum' });
          const prevVal = snap.previousReading?.casingDepth ?? null;
          const d = computePointDelta(cmd.value, prevVal, null);
          const deltaSpeech =
            d.deltaPrev !== null
              ? `, delta ${formatDelta(d.deltaPrev, unit, deltaUnit)}`
              : '';
          setLastVoiceAction(`Casing Depth set to ${cmd.value.toFixed(3)} ${unit}`);
          speakText(`Casing ${cmd.value.toFixed(3)}${deltaSpeech}`);
        } else if (snap.activeTarget.kind === 'datum') {
          setDatumStr(cmd.value.toFixed(3));
          setActiveTarget({ kind: 'magnet', index: 0 });
          const prevVal = snap.previousReading?.datum ?? null;
          const d = computePointDelta(cmd.value, prevVal, null);
          const deltaSpeech =
            d.deltaPrev !== null
              ? `, delta ${formatDelta(d.deltaPrev, unit, deltaUnit)}`
              : '';
          setLastVoiceAction(`Datum set to ${cmd.value.toFixed(3)} ${unit}`);
          speakText(`Datum ${cmd.value.toFixed(3)}${deltaSpeech}`);
        } else {
          const idx =
            snap.activeTarget.kind === 'magnet' ? snap.activeTarget.index : 0;
          let targetLabel = formatMagnetCode(idx);
          setMagnets((prev) => {
            const next = [...prev];
            while (next.length <= idx) {
              next.push({
                id: crypto.randomUUID(),
                label: formatMagnetCode(next.length),
                valueStr: '',
              });
            }
            targetLabel = next[idx].label;
            next[idx] = {
              ...next[idx],
              valueStr: cmd.value.toFixed(3),
            };
            return next;
          });
          setActiveTarget({ kind: 'magnet', index: idx + 1 });
          const prevVal = findMagnetValue(snap.previousReading, targetLabel);
          const d = computePointDelta(cmd.value, prevVal, null);
          const deltaSpeech =
            d.deltaPrev !== null
              ? `, delta ${formatDelta(d.deltaPrev, unit, deltaUnit)}`
              : '';
          setLastVoiceAction(
            `${targetLabel} set to ${cmd.value.toFixed(3)} ${unit}`
          );
          speakText(`${targetLabel}, ${cmd.value.toFixed(3)}${deltaSpeech}`);
        }
        break;
      }

      case 'skip': {
        if (snap.activeTarget.kind === 'casing') {
          setIncludeCasing(false);
          setCasingStr('');
          setActiveTarget({ kind: 'datum' });
          setLastVoiceAction('Skipped optional Casing Depth → Datum');
          speakText('Skipped casing. Ready for Datum');
        } else if (snap.activeTarget.kind === 'datum') {
          setDatumStr('');
          setActiveTarget({ kind: 'magnet', index: 0 });
          setLastVoiceAction('Skipped Datum → M01');
          speakText('Ready for M01');
        } else {
          const nextIdx = snap.activeTarget.index + 1;
          setActiveTarget({ kind: 'magnet', index: nextIdx });
          setLastVoiceAction(`Skipped to ${formatMagnetCode(nextIdx)}`);
          speakText(`Next magnet ${formatMagnetCode(nextIdx)}`);
        }
        break;
      }

      case 'add_magnet': {
        setMagnets((prev) => {
          const next = [
            ...prev,
            {
              id: crypto.randomUUID(),
              label: formatMagnetCode(prev.length),
              valueStr: '',
            },
          ];
          setActiveTarget({ kind: 'magnet', index: next.length - 1 });
          return next;
        });
        setLastVoiceAction('Added new magnet slot');
        speakText('Added magnet');
        break;
      }

      case 'next': {
        if (snap.activeTarget.kind === 'casing') {
          setActiveTarget({ kind: 'datum' });
          setLastVoiceAction('Moved to Datum');
        } else if (snap.activeTarget.kind === 'datum') {
          setActiveTarget({ kind: 'magnet', index: 0 });
          setLastVoiceAction(`Moved to ${snap.magnets[0]?.label || 'M01'}`);
        } else {
          const nextIdx = snap.activeTarget.index + 1;
          const nextCode = formatMagnetCode(nextIdx);
          if (nextIdx >= snap.magnets.length) {
            setMagnets((prev) => [
              ...prev,
              {
                id: crypto.randomUUID(),
                label: formatMagnetCode(prev.length),
                valueStr: '',
              },
            ]);
          }
          setActiveTarget({ kind: 'magnet', index: nextIdx });
          setLastVoiceAction(`Focused ${snap.magnets[nextIdx]?.label || nextCode}`);
        }
        break;
      }

      case 'previous': {
        if (snap.activeTarget.kind === 'datum') {
          if (snap.includeCasing) {
            setActiveTarget({ kind: 'casing' });
            setLastVoiceAction('Focused Casing Depth');
          }
        } else if (snap.activeTarget.kind === 'magnet') {
          if (snap.activeTarget.index === 0) {
            setActiveTarget({ kind: 'datum' });
            setLastVoiceAction('Focused Datum');
          } else {
            const prevIdx = snap.activeTarget.index - 1;
            setActiveTarget({ kind: 'magnet', index: prevIdx });
            setLastVoiceAction(
              `Focused ${snap.magnets[prevIdx]?.label || formatMagnetCode(prevIdx)}`
            );
          }
        }
        break;
      }

      case 'clear': {
        if (snap.activeTarget.kind === 'casing') {
          setCasingStr('');
          setLastVoiceAction('Cleared Casing Depth');
        } else if (snap.activeTarget.kind === 'datum') {
          setDatumStr('');
          setLastVoiceAction('Cleared Datum');
        } else {
          const idx = snap.activeTarget.index;
          const lbl = snap.magnets[idx]?.label || formatMagnetCode(idx);
          setMagnets((prev) =>
            prev.map((m, i) => (i === idx ? { ...m, valueStr: '' } : m))
          );
          setLastVoiceAction(`Cleared ${lbl}`);
        }
        speakText('Cleared');
        break;
      }

      case 'save': {
        stopListening();
        setLastVoiceAction('Finished & saving borehole readings...');
        speakText('Readings saved');
        handleSaveRef.current();
        break;
      }

      case 'unknown': {
        setLastVoiceAction(`Unrecognized phrase: "${cmd.raw}"`);
        break;
      }
    }
  };

  const getSpeechRecognitionConstructor = (): (new () => SpeechRecognitionLike) | null => {
    if (typeof window === 'undefined') return null;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    return win.SpeechRecognition || win.webkitSpeechRecognition || null;
  };

  const speechSupported = Boolean(getSpeechRecognitionConstructor());

  const startListening = async () => {
    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) {
      setVoiceError(
        'Web Speech API is not supported in this browser/WebView. Use Chrome or the voice command box below.'
      );
      return;
    }

    setVoiceError(null);

    // Explicitly request microphone access first so Android WebView / Capacitor
    // displays the OS runtime permission dialog instead of silently failing.
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch (err) {
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setVoiceError(
            'Microphone permission was denied. Enable Microphone in App Settings (requires RECORD_AUDIO permission in AndroidManifest.xml for APK builds) or use the command box below.'
          );
          return;
        }
      }
    }

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript || '';
        if (res.isFinal) {
          setInterimTranscript('');
          applyVoiceTranscript(text);
        } else {
          interim += text;
        }
      }
      if (interim) {
        setInterimTranscript(interim);
      }
    };

    recognition.onerror = (event: { error: string }) => {
      if (event.error === 'not-allowed') {
        setVoiceError(
          'Microphone permission was denied. Allow Microphone access in Settings or use the command box below.'
        );
        isListeningRef.current = false;
        setIsListening(false);
      } else if (event.error === 'service-not-allowed') {
        setVoiceError(
          'Speech recognition service is blocked by this Android WebView. Use the Chrome installed app for browser voice input, or type commands below.'
        );
        isListeningRef.current = false;
        setIsListening(false);
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setVoiceError(`Voice recognition error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      if (isListeningRef.current) {
        try {
          recognition.start();
        } catch {
          isListeningRef.current = false;
          setIsListening(false);
        }
      }
    };

    recognitionRef.current = recognition;
    isListeningRef.current = true;
    setIsListening(true);
    try {
      recognition.start();
    } catch {
      setVoiceError('Could not start microphone recognition.');
      isListeningRef.current = false;
      setIsListening(false);
    }
  };

  const stopListening = () => {
    isListeningRef.current = false;
    setIsListening(false);
    setInterimTranscript('');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      isListeningRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const handleAddMagnet = () => {
    setMagnets((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        label: formatMagnetCode(prev.length),
        valueStr: '',
      },
    ]);
  };

  const handleRemoveMagnet = (id: string) => {
    setMagnets((prev) => prev.filter((m) => m.id !== id));
  };

  const handleKeyAdvance = (
    e: React.KeyboardEvent<HTMLInputElement>,
    nextKey: string | null
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (nextKey && inputRefs.current[nextKey]) {
        inputRefs.current[nextKey]?.focus();
      }
    }
  };

  const renderLiveDeltaBadge = (
    currentStr: string,
    prevRawVal: number | null,
    baseRawVal: number | null
  ) => {
    const curRaw = parseDraftNumber(currentStr);
    const curAdj = getAdjustedPointValue(curRaw, currentCumulativeOffset);
    const prevAdj = getAdjustedPointValue(prevRawVal, prevOffset);
    const baseAdj = getAdjustedPointValue(baseRawVal, baseOffset);
    const delta = computePointDelta(curAdj, prevAdj, baseAdj);

    if (prevRawVal === null && baseRawVal === null) {
      return (
        <span className="text-xs font-mono text-slate-400">First recorded point</span>
      );
    }

    const dir = getDeltaDirection(delta.deltaPrev);
    const deltaColor =
      dir === 'positive'
        ? 'text-amber-700'
        : dir === 'negative'
        ? 'text-sky-700'
        : 'text-slate-600';

    const hasActiveOffset = Math.abs(currentCumulativeOffset) > 1e-6;

    return (
      <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-0.5 text-xs font-mono tabular-nums">
        {hasActiveOffset && curAdj !== null && (
          <span className="font-semibold text-amber-800">
            Adj: {formatReadingNumber(curAdj)} {unit}
          </span>
        )}
        {prevRawVal !== null && (
          <span className="text-slate-500">
            Prev: {formatReadingNumber(prevAdj)} {unit}
          </span>
        )}
        {delta.deltaPrev !== null && (
          <span className={`font-semibold ${deltaColor}`}>
            Δ Prev: {formatDelta(delta.deltaPrev, unit, deltaUnit)}
          </span>
        )}
        {delta.deltaBase !== null &&
          baselineReading &&
          previousReading &&
          baselineReading.id !== previousReading.id && (
            <span className="text-slate-500">
              Δ Base: {formatDelta(delta.deltaBase, unit, deltaUnit)}
            </span>
          )}
      </div>
    );
  };

  const activeTargetName =
    activeTarget.kind === 'casing' && includeCasing
      ? 'Casing Depth'
      : activeTarget.kind === 'datum'
      ? 'Datum'
      : activeTarget.kind === 'magnet'
      ? magnets[activeTarget.index]?.label || formatMagnetCode(activeTarget.index)
      : 'Datum';

  return (
    <section
      aria-label={editingReading ? 'Edit reading session' : 'Log new reading'}
      className="rounded-xl border border-slate-200 bg-white overflow-hidden"
    >
      {/* Top Bar of Entry Panel */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3.5 sm:px-5">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            {editingReading
              ? `Edit Reading · ${boreholeName}`
              : `New Reading · ${boreholeName}`}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Order: Casing (optional) → Datum → M01, M02...
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
          <div className="flex flex-1 sm:flex-initial items-center gap-1 rounded-xl bg-slate-200/70 p-1">
            <button
              type="button"
              onClick={() => setEntryMode('manual')}
              className={`flex-1 sm:flex-initial min-h-[40px] rounded-lg px-3.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                entryMode === 'manual'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Manual
            </button>
            <button
              type="button"
              onClick={() => setEntryMode('voice')}
              className={`flex-1 sm:flex-initial inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                entryMode === 'voice'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Mic className="w-4 h-4" aria-hidden="true" />
              <span>Voice</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              stopListening();
              onCancel();
            }}
            aria-label="Close reading form"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Voice Dictation Console */}
      {entryMode === 'voice' && (
        <div className="border-b border-slate-200 bg-sky-50/50 px-4 py-4 sm:px-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={isListening ? stopListening : startListening}
                className={`flex-1 sm:flex-initial inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-base font-semibold transition-colors whitespace-nowrap ${
                  isListening
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'bg-sky-600 text-white hover:bg-sky-700'
                }`}
              >
                {isListening ? (
                  <>
                    <MicOff className="w-5 h-5" aria-hidden="true" />
                    <span>Stop Listening</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-5 h-5" aria-hidden="true" />
                    <span>Start Voice Input</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSpeakFeedback((v) => !v)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {speakFeedback ? (
                  <Volume2 className="w-4 h-4 text-sky-700" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
                )}
                <span>{speakFeedback ? 'Audio On' : 'Audio Off'}</span>
              </button>
            </div>

            <div className="text-sm text-slate-700">
              Recording into:{' '}
              <span className="font-bold text-sky-900">{activeTargetName}</span>
            </div>
          </div>

          {!speechSupported && (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
              Live microphone speech recognition is unavailable here. Use Chrome for live mic capture, or type commands below.
            </p>
          )}

          {voiceError && (
            <p className="text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              {voiceError}
            </p>
          )}

          {(interimTranscript || lastVoiceAction) && (
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm space-y-1">
              {interimTranscript && (
                <div className="text-slate-500">
                  Hearing: <span className="font-mono">{interimTranscript}</span>
                </div>
              )}
              {lastVoiceAction && (
                <div className="text-slate-900 font-semibold">{lastVoiceAction}</div>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Say a number (e.g. <span className="font-mono font-semibold">4.528</span>),{' '}
              <span className="font-mono font-semibold">"datum 24.650"</span>,{' '}
              <span className="font-mono font-semibold">"M01 4.530"</span>,{' '}
              <span className="font-mono font-semibold">"skip"</span>, or{' '}
              <span className="font-mono font-semibold">"stop readings"</span>.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!commandInput.trim()) return;
                applyVoiceTranscript(commandInput);
                setCommandInput('');
              }}
              className="flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder='Type command (e.g. "datum 24.650")'
                className="w-full sm:w-56 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
              >
                Apply
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Metadata, Casing Extension/Reduction & Comments */}
      <div className="space-y-4 border-b border-slate-200 px-4 py-4 sm:px-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Survey Date &amp; Time
            </label>
            <input
              type="datetime-local"
              value={timestamp}
              onChange={(e) => setTimestamp(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm font-mono tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Operator (optional)
            </label>
            <input
              type="text"
              value={operator}
              onChange={(e) => setOperator(e.target.value)}
              placeholder="Technician name"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
            />
          </div>
        </div>

        {/* Borehole Casing Extension / Reduction */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <div className="text-sm font-semibold text-slate-900">
                Casing Extension / Reduction
              </div>
              <div className="text-xs sm:text-sm text-slate-500">
                Record if casing was extended or cut down before this survey
                {Math.abs(priorCumulativeOffset) > 1e-6 &&
                  ` · Prior offset: ${
                    priorCumulativeOffset > 0 ? '+' : ''
                  }${priorCumulativeOffset.toFixed(3)} ${unit}`}
              </div>
            </div>

            <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 rounded-xl bg-slate-200/70 p-1">
              {(
                [
                  { id: 'none', label: 'None' },
                  { id: 'extension', label: 'Extend (+)' },
                  { id: 'reduction', label: 'Cut (-)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAdjustmentType(opt.id)}
                  className={`min-h-[40px] rounded-lg px-3 text-sm font-medium transition-colors whitespace-nowrap ${
                    adjustmentType === opt.id
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {adjustmentType !== 'none' && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <div className="relative">
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  inputMode="decimal"
                  value={adjustmentAmountStr}
                  onChange={(e) => setAdjustmentAmountStr(e.target.value)}
                  placeholder="1.000"
                  className="w-36 min-h-[44px] rounded-xl border border-amber-300 bg-white pl-3 pr-9 text-right text-base font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-400">
                  {unit}
                </span>
              </div>
              <p className="text-sm text-amber-900">
                {adjustmentType === 'extension'
                  ? `Enter raw depths (+${
                      parsedEventAmount ? parsedEventAmount.toFixed(3) : '0.000'
                    } ${unit}); adjusted = new − extension.`
                  : `Enter raw depths (−${
                      parsedEventAmount ? parsedEventAmount.toFixed(3) : '0.000'
                    } ${unit}); adjusted = new + reduction.`}
              </p>
            </div>
          )}
        </div>

        {/* Survey Comments */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-2">
            Survey Comments (optional)
          </label>
          <div className="flex flex-wrap items-center gap-2 mb-2.5">
            {[
              'Conditions unchanged',
              'Borehole damaged',
              'Water level changed',
              'Access restricted',
            ].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() =>
                  setNotes((prev) =>
                    prev.trim()
                      ? prev.includes(preset)
                        ? prev
                        : `${prev.trim()}; ${preset}`
                      : preset
                  )
                }
                className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900"
              >
                + {preset}
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Changed ground conditions, casing knocked/damaged, stage 3 excavation..."
            className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-1 focus:ring-sky-600"
          />
        </div>
      </div>

      {/* Sequential Points: 1. Casing Depth (optional) -> 2. Datum -> 3. M01, M02... */}
      <div className="divide-y divide-slate-100 px-4 sm:px-5">
        {/* Step 1: Casing Depth (Optional) */}
        <div
          onClick={() => includeCasing && setActiveTarget({ kind: 'casing' })}
          className={`py-4 transition-colors ${
            entryMode === 'voice' && activeTarget.kind === 'casing' && includeCasing
              ? 'bg-sky-50/60 -mx-4 px-4 sm:-mx-5 sm:px-5'
              : ''
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-[200px]">
              <span className="w-6 text-sm font-mono tabular-nums text-slate-400">
                01
              </span>
              <div>
                <div className="text-base font-semibold text-slate-900">
                  Casing Depth{' '}
                  <span className="text-sm font-normal text-slate-500">(optional)</span>
                </div>
                <div className="text-xs sm:text-sm text-slate-500">Top of casing / collar ref</div>
              </div>
            </div>

            {includeCasing ? (
              <div className="flex flex-1 flex-wrap items-center justify-between sm:justify-end gap-3">
                {renderLiveDeltaBadge(
                  casingStr,
                  previousReading?.casingDepth ?? null,
                  baselineReading?.casingDepth ?? null
                )}

                <div className="flex items-center gap-2 ml-auto sm:ml-0">
                  <div className="relative">
                    <input
                      ref={(el) => {
                        inputRefs.current['casing'] = el;
                      }}
                      type="number"
                      step="0.001"
                      inputMode="decimal"
                      value={casingStr}
                      onFocus={() => setActiveTarget({ kind: 'casing' })}
                      onChange={(e) => setCasingStr(e.target.value)}
                      onKeyDown={(e) => handleKeyAdvance(e, 'datum')}
                      placeholder="0.000"
                      className="w-36 min-h-[44px] rounded-xl border border-slate-300 bg-white pl-3 pr-9 text-right text-base font-mono tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-200"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-400">
                      {unit}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIncludeCasing(false);
                      setCasingStr('');
                      if (activeTarget.kind === 'casing') {
                        setActiveTarget({ kind: 'datum' });
                      }
                    }}
                    title="Skip optional casing depth"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-600 hover:bg-slate-100"
                  >
                    <SkipForward className="w-4 h-4" aria-hidden="true" />
                    <span>Skip</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between sm:justify-end gap-3">
                <span className="text-sm text-slate-400">Casing depth skipped</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIncludeCasing(true);
                    setActiveTarget({ kind: 'casing' });
                  }}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Include Casing
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Step 2: Datum */}
        <div
          onClick={() => setActiveTarget({ kind: 'datum' })}
          className={`py-4 transition-colors ${
            entryMode === 'voice' && activeTarget.kind === 'datum'
              ? 'bg-sky-50/60 -mx-4 px-4 sm:-mx-5 sm:px-5'
              : ''
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-[200px]">
              <span className="w-6 text-sm font-mono tabular-nums text-slate-400">
                02
              </span>
              <div>
                <div className="text-base font-semibold text-slate-900">Datum</div>
                <div className="text-xs sm:text-sm text-slate-500">Fixed reference magnet</div>
              </div>
            </div>

            <div className="flex flex-1 flex-wrap items-center justify-between sm:justify-end gap-3">
              {renderLiveDeltaBadge(
                datumStr,
                previousReading?.datum ?? null,
                baselineReading?.datum ?? null
              )}

              <div className="flex items-center gap-2 ml-auto sm:ml-0">
                <div className="relative">
                  <input
                    ref={(el) => {
                      inputRefs.current['datum'] = el;
                    }}
                    type="number"
                    step="0.001"
                    inputMode="decimal"
                    value={datumStr}
                    onFocus={() => setActiveTarget({ kind: 'datum' })}
                    onChange={(e) => setDatumStr(e.target.value)}
                    onKeyDown={(e) =>
                      handleKeyAdvance(e, magnets.length > 0 ? magnets[0].id : null)
                    }
                    placeholder="0.000"
                    className="w-36 min-h-[44px] rounded-xl border border-slate-300 bg-white pl-3 pr-9 text-right text-base font-mono tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-200"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-400">
                    {unit}
                  </span>
                </div>
                <div className="w-[74px] hidden sm:block" aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>

        {/* Step 3+: M01, M02, M03... */}
        {magnets.map((magnet, idx) => {
          const prevVal = findMagnetValue(previousReading, magnet.label);
          const baseVal = findMagnetValue(baselineReading, magnet.label);
          const nextId = idx + 1 < magnets.length ? magnets[idx + 1].id : null;
          const isVoiceActive =
            entryMode === 'voice' &&
            activeTarget.kind === 'magnet' &&
            activeTarget.index === idx;

          return (
            <div
              key={magnet.id}
              onClick={() => setActiveTarget({ kind: 'magnet', index: idx })}
              className={`py-4 transition-colors ${
                isVoiceActive ? 'bg-sky-50/60 -mx-4 px-4 sm:-mx-5 sm:px-5' : ''
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-[200px]">
                  <span className="w-6 text-sm font-mono tabular-nums text-slate-400">
                    {String(idx + 3).padStart(2, '0')}
                  </span>
                  <input
                    type="text"
                    value={magnet.label}
                    onChange={(e) =>
                      setMagnets((prev) =>
                        prev.map((m) =>
                          m.id === magnet.id ? { ...m, label: e.target.value } : m
                        )
                      )
                    }
                    aria-label={`${magnet.label} label`}
                    className="w-40 min-h-[40px] rounded-lg border border-transparent bg-transparent px-2 text-base font-semibold text-slate-900 hover:border-slate-200 focus:border-sky-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-1 flex-wrap items-center justify-between sm:justify-end gap-3">
                  {renderLiveDeltaBadge(magnet.valueStr, prevVal, baseVal)}

                  <div className="flex items-center gap-2 ml-auto sm:ml-0">
                    <div className="relative">
                      <input
                        ref={(el) => {
                          inputRefs.current[magnet.id] = el;
                        }}
                        type="number"
                        step="0.001"
                        inputMode="decimal"
                        value={magnet.valueStr}
                        onFocus={() => setActiveTarget({ kind: 'magnet', index: idx })}
                        onChange={(e) =>
                          setMagnets((prev) =>
                            prev.map((m) =>
                              m.id === magnet.id ? { ...m, valueStr: e.target.value } : m
                            )
                          )
                        }
                        onKeyDown={(e) => handleKeyAdvance(e, nextId)}
                        placeholder="0.000"
                        className="w-36 min-h-[44px] rounded-xl border border-slate-300 bg-white pl-3 pr-9 text-right text-base font-mono tabular-nums text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-200"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-400">
                        {unit}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveMagnet(magnet.id);
                      }}
                      disabled={magnets.length <= 1}
                      title="Remove magnet"
                      aria-label={`Remove ${magnet.label}`}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-30 disabled:pointer-events-none"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-4 sm:px-5">
        <button
          type="button"
          onClick={handleAddMagnet}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Add {formatMagnetCode(magnets.length)}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2.5 ml-auto">
          {validationError && (
            <span className="text-sm font-medium text-rose-700">{validationError}</span>
          )}
          <button
            type="button"
            onClick={() => {
              stopListening();
              onCancel();
            }}
            className="min-h-[44px] rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-200/70"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => buildAndSubmit()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-600 px-5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>{editingReading ? 'Update Reading' : 'Save Reading'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
