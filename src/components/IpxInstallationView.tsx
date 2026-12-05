import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileText,
  Image as ImageIcon,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  Borehole,
  IpxInstallationData,
  IpxMagnetEntry,
  Project,
} from '../types/extensometer';
import { formatMagnetCode, roundPrecision } from '../utils/calculations';
import { exportSchematicAsPdf, exportSvgAsPng } from '../utils/schematicExport';
import { parseIpxVoiceCommand } from '../utils/voiceParser';
import {
  MAX_SCHEMATIC_ZOOM,
  MIN_SCHEMATIC_ZOOM,
  usePinchZoom,
} from '../hooks/usePinchZoom';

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

interface IpxInstallationViewProps {
  project: Project;
  borehole: Borehole;
  onSaveIpx: (boreholeId: string, data: IpxInstallationData) => void;
  onNotify: (message: string) => void;
}

type IpxTarget =
  | { kind: 'casing' }
  | { kind: 'datum_top' }
  | { kind: 'datum_bottom' }
  | { kind: 'magnet_top'; index: number }
  | { kind: 'magnet_bottom'; index: number };

function createDefaultIpx(): IpxInstallationData {
  return {
    casingDepth: null,
    datumTop: null,
    datumBottom: null,
    magnets: [
      { id: crypto.randomUUID(), label: 'M01', top: null, bottom: null },
      { id: crypto.randomUUID(), label: 'M02', top: null, bottom: null },
      { id: crypto.randomUUID(), label: 'M03', top: null, bottom: null },
    ],
    completed: false,
    notes: '',
  };
}

function getMetrics(top: number | null, bottom: number | null, unit: 'm' | 'ft') {
  if (top === null || bottom === null) {
    return { center: null, spreadMm: null, isOver500Mm: false };
  }
  const center = roundPrecision((top + bottom) / 2, 4);
  const diff = Math.abs(bottom - top);
  const spreadMm =
    unit === 'm' ? roundPrecision(diff * 1000, 1) : roundPrecision(diff * 304.8, 1);
  return {
    center,
    spreadMm,
    isOver500Mm: spreadMm > 500,
  };
}

export function IpxInstallationView({
  project,
  borehole,
  onSaveIpx,
  onNotify,
}: IpxInstallationViewProps) {
  const unit = project.unit;
  const [data, setData] = useState<IpxInstallationData>(
    () => borehole.ipxInstallation ?? createDefaultIpx()
  );
  const [activeTarget, setActiveTarget] = useState<IpxTarget>({ kind: 'casing' });
  const [isListening, setIsListening] = useState(false);
  const [speakFeedback, setSpeakFeedback] = useState(true);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [lastVoiceMsg, setLastVoiceMsg] = useState<string | null>(null);
  const [commandInput, setCommandInput] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const isListeningRef = useRef(false);
  const speakFeedbackRef = useRef(true);
  speakFeedbackRef.current = speakFeedback;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const { zoom, setZoom, resetZoom, viewportRef } = usePinchZoom(true);

  const stateRef = useRef({ data, activeTarget });
  stateRef.current = { data, activeTarget };

  useEffect(() => {
    const initial = borehole.ipxInstallation ?? createDefaultIpx();
    setData(initial);
    setActiveTarget({ kind: 'casing' });
    stateRef.current = { data: initial, activeTarget: { kind: 'casing' } };
  }, [borehole.id]);

  useEffect(() => {
    return () => {
      isListeningRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const speakText = (text: string) => {
    if (
      !speakFeedbackRef.current ||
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

  // Update stateRef synchronously so rapid sequential voice commands never read stale target/data
  const setTarget = (nextTarget: IpxTarget) => {
    stateRef.current = { ...stateRef.current, activeTarget: nextTarget };
    setActiveTarget(nextTarget);
  };

  const persist = (next: IpxInstallationData) => {
    const stamped = { ...next, updatedAt: new Date().toISOString() };
    stateRef.current = { ...stateRef.current, data: stamped };
    setData(stamped);
    onSaveIpx(borehole.id, stamped);
  };

  const advanceAfterPartWrite = (
    itemKind: 'datum' | 'magnet',
    partWritten: 'top' | 'bottom',
    updatedData: IpxInstallationData,
    magnetIndex = 0
  ): IpxTarget => {
    if (itemKind === 'datum') {
      if (partWritten === 'top' && updatedData.datumBottom === null) {
        return { kind: 'datum_bottom' };
      }
      if (partWritten === 'bottom' && updatedData.datumTop === null) {
        return { kind: 'datum_top' };
      }
      return { kind: 'magnet_top', index: 0 };
    }

    const m = updatedData.magnets[magnetIndex];
    if (m) {
      if (partWritten === 'top' && m.bottom === null) {
        return { kind: 'magnet_bottom', index: magnetIndex };
      }
      if (partWritten === 'bottom' && m.top === null) {
        return { kind: 'magnet_top', index: magnetIndex };
      }
    }
    return { kind: 'magnet_top', index: magnetIndex + 1 };
  };

  const advanceTarget = (cur: IpxTarget): IpxTarget => {
    if (cur.kind === 'casing') return { kind: 'datum_top' };
    if (cur.kind === 'datum_top') return { kind: 'datum_bottom' };
    if (cur.kind === 'datum_bottom') return { kind: 'magnet_top', index: 0 };
    if (cur.kind === 'magnet_top') return { kind: 'magnet_bottom', index: cur.index };
    return { kind: 'magnet_top', index: cur.index + 1 };
  };

  const formatTargetSpeech = (target: IpxTarget, magnets: IpxMagnetEntry[]): string => {
    if (target.kind === 'casing') return 'Casing depth';
    if (target.kind === 'datum_top') return 'Datum top';
    if (target.kind === 'datum_bottom') return 'Datum bottom';
    const label = magnets[target.index]?.label || formatMagnetCode(target.index);
    return `${label} ${target.kind === 'magnet_top' ? 'top' : 'bottom'}`;
  };

  const applyVoiceCommand = (transcript: string) => {
    const cmd = parseIpxVoiceCommand(transcript);
    const snap = stateRef.current;

    const ensureMagnet = (idx: number, list: IpxMagnetEntry[]) => {
      const next = [...list];
      while (next.length <= idx) {
        next.push({
          id: crypto.randomUUID(),
          label: formatMagnetCode(next.length),
          top: null,
          bottom: null,
        });
      }
      return next;
    };

    switch (cmd.type) {
      case 'select_casing':
        setTarget({ kind: 'casing' });
        setLastVoiceMsg('Target: Casing Depth');
        speakText('Casing depth');
        break;

      case 'select_datum': {
        const nextKind: IpxTarget =
          snap.data.datumTop === null ? { kind: 'datum_top' } : { kind: 'datum_bottom' };
        setTarget(nextKind);
        const lbl = nextKind.kind === 'datum_top' ? 'Datum Top' : 'Datum Bottom';
        setLastVoiceMsg(`Target: ${lbl}`);
        speakText(lbl);
        break;
      }

      case 'set_datum_current': {
        const part: 'top' | 'bottom' =
          snap.activeTarget.kind === 'datum_bottom'
            ? 'bottom'
            : snap.activeTarget.kind === 'datum_top'
            ? 'top'
            : snap.data.datumTop === null
            ? 'top'
            : 'bottom';
        const updated: IpxInstallationData = {
          ...snap.data,
          datumTop: part === 'top' ? cmd.value : snap.data.datumTop,
          datumBottom: part === 'bottom' ? cmd.value : snap.data.datumBottom,
        };
        persist(updated);
        const nextT = advanceAfterPartWrite('datum', part, updated);
        setTarget(nextT);
        setLastVoiceMsg(`Datum ${part}: ${cmd.value.toFixed(3)} ${unit}`);
        speakText(`Datum ${part}, ${cmd.value.toFixed(3)}`);
        break;
      }

      case 'select_magnet': {
        const idx = cmd.index - 1;
        const nextM = ensureMagnet(idx, snap.data.magnets);
        if (nextM.length !== snap.data.magnets.length) {
          persist({ ...snap.data, magnets: nextM });
        }
        const m = nextM[idx];
        const nextKind: IpxTarget =
          m.top === null
            ? { kind: 'magnet_top', index: idx }
            : { kind: 'magnet_bottom', index: idx };
        setTarget(nextKind);
        const lbl = `${m.label} ${nextKind.kind === 'magnet_top' ? 'Top' : 'Bottom'}`;
        setLastVoiceMsg(`Target: ${lbl}`);
        speakText(lbl);
        break;
      }

      case 'set_magnet_current': {
        const idx = cmd.index - 1;
        const nextM = ensureMagnet(idx, snap.data.magnets);
        const part: 'top' | 'bottom' =
          snap.activeTarget.kind === 'magnet_bottom' && snap.activeTarget.index === idx
            ? 'bottom'
            : snap.activeTarget.kind === 'magnet_top' && snap.activeTarget.index === idx
            ? 'top'
            : nextM[idx].top === null
            ? 'top'
            : 'bottom';
        nextM[idx] = { ...nextM[idx], [part]: cmd.value };
        const updated: IpxInstallationData = { ...snap.data, magnets: nextM };
        persist(updated);
        const nextT = advanceAfterPartWrite('magnet', part, updated, idx);
        setTarget(nextT);
        setLastVoiceMsg(`${nextM[idx].label} ${part}: ${cmd.value.toFixed(3)} ${unit}`);
        speakText(`${nextM[idx].label} ${part}, ${cmd.value.toFixed(3)}`);
        break;
      }

      case 'select_part': {
        const t = snap.activeTarget;
        if (t.kind === 'casing' || t.kind === 'datum_top' || t.kind === 'datum_bottom') {
          const nextT: IpxTarget = {
            kind: cmd.part === 'top' ? 'datum_top' : 'datum_bottom',
          };
          setTarget(nextT);
          const lbl = `Datum ${cmd.part === 'top' ? 'Top' : 'Bottom'}`;
          setLastVoiceMsg(`Target: ${lbl}`);
          speakText(lbl);
        } else {
          const nextT: IpxTarget = {
            kind: cmd.part === 'top' ? 'magnet_top' : 'magnet_bottom',
            index: t.index,
          };
          const label = snap.data.magnets[t.index]?.label || formatMagnetCode(t.index);
          setTarget(nextT);
          const lbl = `${label} ${cmd.part === 'top' ? 'Top' : 'Bottom'}`;
          setLastVoiceMsg(`Target: ${lbl}`);
          speakText(lbl);
        }
        break;
      }

      case 'select_datum_part': {
        setTarget({ kind: cmd.part === 'top' ? 'datum_top' : 'datum_bottom' });
        const lbl = `Datum ${cmd.part === 'top' ? 'Top' : 'Bottom'}`;
        setLastVoiceMsg(`Target: ${lbl}`);
        speakText(lbl);
        break;
      }

      case 'select_magnet_part': {
        const idx = cmd.index - 1;
        const nextM = ensureMagnet(idx, snap.data.magnets);
        if (nextM.length !== snap.data.magnets.length) {
          persist({ ...snap.data, magnets: nextM });
        }
        setTarget({
          kind: cmd.part === 'top' ? 'magnet_top' : 'magnet_bottom',
          index: idx,
        });
        const lbl = `${nextM[idx].label} ${cmd.part === 'top' ? 'Top' : 'Bottom'}`;
        setLastVoiceMsg(`Target: ${lbl}`);
        speakText(lbl);
        break;
      }

      case 'set_casing': {
        persist({ ...snap.data, casingDepth: cmd.value });
        setTarget({ kind: 'datum_top' });
        setLastVoiceMsg(`Casing depth: ${cmd.value.toFixed(3)} ${unit}`);
        speakText(`Casing ${cmd.value.toFixed(3)}`);
        break;
      }

      case 'set_active_part_value': {
        const t = snap.activeTarget;
        if (t.kind === 'casing' || t.kind === 'datum_top' || t.kind === 'datum_bottom') {
          const updated: IpxInstallationData = {
            ...snap.data,
            datumTop: cmd.part === 'top' ? cmd.value : snap.data.datumTop,
            datumBottom: cmd.part === 'bottom' ? cmd.value : snap.data.datumBottom,
          };
          persist(updated);
          setTarget(advanceAfterPartWrite('datum', cmd.part, updated));
          setLastVoiceMsg(`Datum ${cmd.part}: ${cmd.value.toFixed(3)} ${unit}`);
          speakText(`Datum ${cmd.part}, ${cmd.value.toFixed(3)}`);
        } else {
          const idx = t.index;
          const nextM = ensureMagnet(idx, snap.data.magnets);
          nextM[idx] = { ...nextM[idx], [cmd.part]: cmd.value };
          const updated: IpxInstallationData = { ...snap.data, magnets: nextM };
          persist(updated);
          setTarget(advanceAfterPartWrite('magnet', cmd.part, updated, idx));
          setLastVoiceMsg(`${nextM[idx].label} ${cmd.part}: ${cmd.value.toFixed(3)} ${unit}`);
          speakText(`${nextM[idx].label} ${cmd.part}, ${cmd.value.toFixed(3)}`);
        }
        break;
      }

      case 'set_datum_part': {
        const updated: IpxInstallationData = {
          ...snap.data,
          datumTop: cmd.part === 'top' ? cmd.value : snap.data.datumTop,
          datumBottom: cmd.part === 'bottom' ? cmd.value : snap.data.datumBottom,
        };
        persist(updated);
        setTarget(advanceAfterPartWrite('datum', cmd.part, updated));
        setLastVoiceMsg(`Datum ${cmd.part}: ${cmd.value.toFixed(3)} ${unit}`);
        speakText(`Datum ${cmd.part}, ${cmd.value.toFixed(3)}`);
        break;
      }

      case 'set_magnet_part': {
        const idx = cmd.index - 1;
        const nextM = ensureMagnet(idx, snap.data.magnets);
        nextM[idx] = { ...nextM[idx], [cmd.part]: cmd.value };
        const updated: IpxInstallationData = { ...snap.data, magnets: nextM };
        persist(updated);
        setTarget(advanceAfterPartWrite('magnet', cmd.part, updated, idx));
        setLastVoiceMsg(`${nextM[idx].label} ${cmd.part}: ${cmd.value.toFixed(3)} ${unit}`);
        speakText(`${nextM[idx].label} ${cmd.part}, ${cmd.value.toFixed(3)}`);
        break;
      }

      case 'set_current': {
        const t = snap.activeTarget;
        if (t.kind === 'casing') {
          persist({ ...snap.data, casingDepth: cmd.value });
          setLastVoiceMsg(`Casing depth: ${cmd.value.toFixed(3)} ${unit}`);
          setTarget({ kind: 'datum_top' });
          speakText(`Casing ${cmd.value.toFixed(3)}`);
        } else if (t.kind === 'datum_top' || t.kind === 'datum_bottom') {
          const part = t.kind === 'datum_top' ? 'top' : 'bottom';
          const updated: IpxInstallationData = {
            ...snap.data,
            datumTop: part === 'top' ? cmd.value : snap.data.datumTop,
            datumBottom: part === 'bottom' ? cmd.value : snap.data.datumBottom,
          };
          persist(updated);
          setLastVoiceMsg(`Datum ${part}: ${cmd.value.toFixed(3)} ${unit}`);
          setTarget(advanceAfterPartWrite('datum', part, updated));
          speakText(`Datum ${part}, ${cmd.value.toFixed(3)}`);
        } else {
          const nextM = ensureMagnet(t.index, snap.data.magnets);
          const part = t.kind === 'magnet_top' ? 'top' : 'bottom';
          nextM[t.index] = { ...nextM[t.index], [part]: cmd.value };
          const updated: IpxInstallationData = { ...snap.data, magnets: nextM };
          persist(updated);
          setLastVoiceMsg(
            `${nextM[t.index].label} ${part}: ${cmd.value.toFixed(3)} ${unit}`
          );
          setTarget(advanceAfterPartWrite('magnet', part, updated, t.index));
          speakText(`${nextM[t.index].label} ${part}, ${cmd.value.toFixed(3)}`);
        }
        break;
      }

      case 'add_magnet': {
        const nextM = [
          ...snap.data.magnets,
          {
            id: crypto.randomUUID(),
            label: formatMagnetCode(snap.data.magnets.length),
            top: null,
            bottom: null,
          },
        ];
        persist({ ...snap.data, magnets: nextM });
        setTarget({ kind: 'magnet_top', index: nextM.length - 1 });
        const addedLabel = nextM[nextM.length - 1].label;
        setLastVoiceMsg(`Added ${addedLabel} (Top)`);
        speakText(`Added ${addedLabel}`);
        break;
      }

      case 'skip_casing': {
        persist({ ...snap.data, casingDepth: null });
        setTarget({ kind: 'datum_top' });
        setLastVoiceMsg('Skipped Casing Depth → Datum Top');
        speakText('Skipped casing. Ready for Datum top');
        break;
      }

      case 'skip_datum': {
        persist({ ...snap.data, datumTop: null, datumBottom: null });
        setTarget({ kind: 'magnet_top', index: 0 });
        const m0 = snap.data.magnets[0]?.label || 'M01';
        setLastVoiceMsg(`Skipped Datum → ${m0} Top`);
        speakText(`Skipped datum. Ready for ${m0} top`);
        break;
      }

      case 'skip': {
        const t = snap.activeTarget;
        let baseData = snap.data;
        if (t.kind === 'casing') baseData = { ...snap.data, casingDepth: null };
        else if (t.kind === 'datum_top') baseData = { ...snap.data, datumTop: null };
        else if (t.kind === 'datum_bottom') baseData = { ...snap.data, datumBottom: null };
        else {
          const field = t.kind === 'magnet_top' ? 'top' : 'bottom';
          baseData = {
            ...snap.data,
            magnets: snap.data.magnets.map((m, i) =>
              i === t.index ? { ...m, [field]: null } : m
            ),
          };
        }
        const nextT = advanceTarget(t);
        if (
          (nextT.kind === 'magnet_top' || nextT.kind === 'magnet_bottom') &&
          nextT.index >= baseData.magnets.length
        ) {
          baseData = {
            ...baseData,
            magnets: ensureMagnet(nextT.index, baseData.magnets),
          };
        }
        persist(baseData);
        setTarget(nextT);
        const nextSpeech = formatTargetSpeech(nextT, baseData.magnets);
        setLastVoiceMsg(`Skipped → ${nextSpeech}`);
        speakText(`Skipped. Ready for ${nextSpeech}`);
        break;
      }

      case 'next': {
        const nextT = advanceTarget(snap.activeTarget);
        let magnets = snap.data.magnets;
        if (
          (nextT.kind === 'magnet_top' || nextT.kind === 'magnet_bottom') &&
          nextT.index >= magnets.length
        ) {
          magnets = ensureMagnet(nextT.index, magnets);
          persist({ ...snap.data, magnets });
        }
        setTarget(nextT);
        const nextSpeech = formatTargetSpeech(nextT, magnets);
        setLastVoiceMsg(`Focused ${nextSpeech}`);
        speakText(nextSpeech);
        break;
      }

      case 'previous': {
        let prevT: IpxTarget | null = null;
        if (snap.activeTarget.kind === 'datum_top') prevT = { kind: 'casing' };
        else if (snap.activeTarget.kind === 'datum_bottom') prevT = { kind: 'datum_top' };
        else if (snap.activeTarget.kind === 'magnet_top') {
          prevT =
            snap.activeTarget.index === 0
              ? { kind: 'datum_bottom' }
              : { kind: 'magnet_bottom', index: snap.activeTarget.index - 1 };
        } else if (snap.activeTarget.kind === 'magnet_bottom') {
          prevT = { kind: 'magnet_top', index: snap.activeTarget.index };
        }

        if (prevT) {
          setTarget(prevT);
          const prevSpeech = formatTargetSpeech(prevT, snap.data.magnets);
          setLastVoiceMsg(`Focused ${prevSpeech}`);
          speakText(prevSpeech);
        } else {
          setLastVoiceMsg('Already at Casing Depth');
          speakText('Casing depth');
        }
        break;
      }

      case 'clear': {
        const t = snap.activeTarget;
        if (t.kind === 'casing') persist({ ...snap.data, casingDepth: null });
        else if (t.kind === 'datum_top') persist({ ...snap.data, datumTop: null });
        else if (t.kind === 'datum_bottom') persist({ ...snap.data, datumBottom: null });
        else {
          const field = t.kind === 'magnet_top' ? 'top' : 'bottom';
          persist({
            ...snap.data,
            magnets: snap.data.magnets.map((m, i) =>
              i === t.index ? { ...m, [field]: null } : m
            ),
          });
        }
        setLastVoiceMsg(`Cleared ${formatTargetSpeech(t, snap.data.magnets)}`);
        speakText('Cleared');
        break;
      }

      case 'save':
        stopListening();
        persist({ ...snap.data, completed: true });
        setLastVoiceMsg('IPX measurements finished and sketch updated.');
        speakText('IPX readings saved');
        onNotify('Saved IPX installation');
        break;

      case 'unknown':
        setLastVoiceMsg(`Unrecognized phrase: "${cmd.raw}"`);
        break;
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
        'Web Speech API is not supported in this browser/WebView. Use Chrome or type commands below.'
      );
      return;
    }
    setVoiceError(null);

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((t) => t.stop());
      } catch (err) {
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setVoiceError(
            'Microphone permission was denied. Enable Microphone in App Settings or use the command box below.'
          );
          return;
        }
      }
    }

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const text = res[0]?.transcript || '';
        if (res.isFinal) {
          setInterimTranscript('');
          applyVoiceCommand(text);
        } else {
          interim += text;
        }
      }
      if (interim) {
        setInterimTranscript(interim);
      }
    };
    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed') {
        setVoiceError(
          'Microphone permission was denied. Allow Microphone access in Settings or use the command box below.'
        );
        isListeningRef.current = false;
        setIsListening(false);
      } else if (ev.error === 'service-not-allowed') {
        setVoiceError(
          'Speech recognition service is blocked by this Android WebView. Use Chrome or type commands below.'
        );
        isListeningRef.current = false;
        setIsListening(false);
      } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
        setVoiceError(`Voice recognition error: ${ev.error}`);
      }
    };
    rec.onend = () => {
      if (isListeningRef.current) {
        try {
          rec.start();
        } catch {
          isListeningRef.current = false;
          setIsListening(false);
        }
      }
    };
    recognitionRef.current = rec;
    isListeningRef.current = true;
    setIsListening(true);
    try {
      rec.start();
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
    try {
      if (recognitionRef.current) {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    } catch {
      // ignore
    }
  };

  const datumMetrics = getMetrics(data.datumTop, data.datumBottom, unit);
  const magnetRows = data.magnets.map((m) => ({
    ...m,
    ...getMetrics(m.top, m.bottom, unit),
  }));

  const hasValidationError =
    datumMetrics.isOver500Mm || magnetRows.some((m) => m.isOver500Mm);

  const validCenterMagnets = magnetRows
    .filter((m): m is typeof m & { center: number } => m.center !== null)
    .sort((a, b) => {
      if (datumMetrics.center !== null) {
        return (
          Math.abs(a.center - datumMetrics.center) -
          Math.abs(b.center - datumMetrics.center)
        );
      }
      return b.center - a.center;
    });

  const distanceChain: Array<{ from: string; to: string; distance: number }> = [];
  if (data.casingDepth !== null && datumMetrics.center !== null) {
    distanceChain.push({
      from: 'Bottom of Casing',
      to: 'Datum Center',
      distance: roundPrecision(Math.abs(data.casingDepth - datumMetrics.center), 4),
    });
  }
  if (datumMetrics.center !== null && validCenterMagnets.length > 0) {
    distanceChain.push({
      from: 'Datum Center',
      to: `${validCenterMagnets[0].label} Center`,
      distance: roundPrecision(
        Math.abs(datumMetrics.center - validCenterMagnets[0].center),
        4
      ),
    });
  }
  for (let i = 1; i < validCenterMagnets.length; i++) {
    distanceChain.push({
      from: `${validCenterMagnets[i - 1].label} Center`,
      to: `${validCenterMagnets[i].label} Center`,
      distance: roundPrecision(
        Math.abs(validCenterMagnets[i - 1].center - validCenterMagnets[i].center),
        4
      ),
    });
  }

  // Sketch coordinates
  const plottedCenters: Array<{
    key: string;
    label: string;
    kind: 'datum' | 'magnet';
    center: number;
    isError: boolean;
  }> = [];

  if (datumMetrics.center !== null) {
    plottedCenters.push({
      key: 'datum',
      label: 'Datum',
      kind: 'datum',
      center: datumMetrics.center,
      isError: datumMetrics.isOver500Mm,
    });
  }
  for (const m of magnetRows) {
    if (m.center !== null) {
      plottedCenters.push({
        key: m.id,
        label: m.label,
        kind: 'magnet',
        center: m.center,
        isError: m.isOver500Mm,
      });
    }
  }
  plottedCenters.sort((a, b) => a.center - b.center);

  const maxSketchDepth = Math.max(
    data.casingDepth ?? 0,
    ...plottedCenters.map((p) => p.center),
    5
  );
  const svgWidth = 980;
  const topPad = 70;
  const bottomPad = 48;
  const usableHeight = 390 * zoom;
  const depthToY = (d: number) =>
    topPad + (d / Math.max(maxSketchDepth * 1.08, 1)) * usableHeight;

  const bottomCasingY =
    data.casingDepth !== null ? depthToY(data.casingDepth) : topPad + usableHeight;

  const rightCallouts: Array<{
    key: string;
    label: string;
    kind: 'datum' | 'magnet' | 'casing_bottom';
    depth: number | null;
    isError: boolean;
    trueY: number;
    displayY: number;
  }> = plottedCenters.map((p) => ({
    key: p.key,
    label: p.label,
    kind: p.kind,
    depth: p.center,
    isError: p.isError,
    trueY: depthToY(p.center),
    displayY: depthToY(p.center),
  }));

  rightCallouts.push({
    key: 'casing-bottom',
    label: 'Bottom of Casing',
    kind: 'casing_bottom',
    depth: data.casingDepth,
    isError: false,
    trueY: bottomCasingY,
    displayY: bottomCasingY,
  });

  rightCallouts.sort((a, b) => a.trueY - b.trueY);
  for (let i = 1; i < rightCallouts.length; i++) {
    if (rightCallouts[i].displayY - rightCallouts[i - 1].displayY < 24) {
      rightCallouts[i].displayY = rightCallouts[i - 1].displayY + 24;
    }
  }

  const distanceBoxHeight = Math.max(54 + distanceChain.length * 24, 80);
  const maxY = Math.max(
    bottomCasingY,
    rightCallouts.length > 0 ? rightCallouts[rightCallouts.length - 1].displayY : 0,
    topPad + distanceBoxHeight
  );
  const svgHeight = maxY + bottomPad;

  const targetName =
    activeTarget.kind === 'casing'
      ? 'Casing Depth'
      : activeTarget.kind === 'datum_top'
      ? 'Datum · Top'
      : activeTarget.kind === 'datum_bottom'
      ? 'Datum · Bottom'
      : `${data.magnets[activeTarget.index]?.label || formatMagnetCode(activeTarget.index)} · ${
          activeTarget.kind === 'magnet_top' ? 'Top' : 'Bottom'
        }`;

  const safeBase = `${project.name}-${borehole.name}-IPX-Sketch`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_');

  const handleExportPng = async () => {
    if (!svgRef.current) return;
    setIsExporting(true);
    const res = await exportSvgAsPng(svgRef.current, `${safeBase}.png`);
    setIsExporting(false);
    onNotify(res.message);
  };

  const handleExportPdf = async () => {
    if (!svgRef.current) return;
    setIsExporting(true);
    const res = await exportSchematicAsPdf({
      svgElement: svgRef.current,
      title: `IPX Installation Check Sketch - ${borehole.name}`,
      subtitle: `Project: ${project.name} | Units: ${unit}`,
      metadataPairs: [
        [
          'Casing Bottom',
          data.casingDepth !== null ? `${data.casingDepth.toFixed(3)} ${unit}` : '-',
        ],
        [
          'Datum Center',
          datumMetrics.center !== null
            ? `${datumMetrics.center.toFixed(3)} ${unit}`
            : '-',
        ],
        ...distanceChain.slice(0, 6).map(
          (seg): [string, string] => [
            `${seg.from.replace(' Center', '')} -> ${seg.to.replace(' Center', '')}`,
            `${seg.distance.toFixed(3)} ${unit}`,
          ]
        ),
      ],
      filename: `${safeBase}.pdf`,
    });
    setIsExporting(false);
    onNotify(res.message);
  };

  const isDatumActive =
    activeTarget.kind === 'datum_top' || activeTarget.kind === 'datum_bottom';

  return (
    <div className="space-y-5">
      {/* Header & Voice Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              IPX Installation · {borehole.name}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Record Top &amp; Bottom depths for Datum and Magnets. Centers and spacings calculate automatically (difference &gt; 500 mm flagged).
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              stopListening();
              persist({ ...data, completed: true });
              onNotify('Finished IPX installation measurements');
            }}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 shrink-0"
          >
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Finish Sketch</span>
          </button>
        </div>

        {/* Voice Dictation Console (aligned with MagEx Readings voice options) */}
        <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3.5 sm:p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={isListening ? stopListening : startListening}
                className={`flex-1 sm:flex-initial inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-5 text-base font-semibold text-white transition-colors whitespace-nowrap ${
                  isListening
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-sky-600 hover:bg-sky-700'
                }`}
              >
                {isListening ? (
                  <>
                    <MicOff className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span>Stop Listening</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-5 h-5 shrink-0" aria-hidden="true" />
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

            <div className="text-sm text-slate-800">
              Recording into:{' '}
              <span className="font-bold text-sky-900">{targetName}</span>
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

          {(interimTranscript || lastVoiceMsg) && (
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm space-y-1">
              {interimTranscript && (
                <div className="text-slate-500">
                  Hearing: <span className="font-mono">{interimTranscript}</span>
                </div>
              )}
              {lastVoiceMsg && (
                <div className="text-slate-900 font-semibold">{lastVoiceMsg}</div>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Say <span className="font-mono font-semibold text-slate-800">"top"</span> /{' '}
              <span className="font-mono font-semibold text-slate-800">"bottom"</span>,{' '}
              <span className="font-mono font-semibold text-slate-800">"datum bottom"</span>,{' '}
              <span className="font-mono font-semibold text-slate-800">"bottom 4.65"</span>,{' '}
              <span className="font-mono font-semibold text-slate-800">"M01 bottom 18.20"</span>,{' '}
              <span className="font-mono font-semibold text-slate-800">"skip"</span>,{' '}
              <span className="font-mono font-semibold text-slate-800">"go back"</span>,{' '}
              <span className="font-mono font-semibold text-slate-800">"clear"</span>, or{' '}
              <span className="font-mono font-semibold text-slate-800">"stop readings"</span>.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!commandInput.trim()) return;
                applyVoiceCommand(commandInput);
                setCommandInput('');
              }}
              className="flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder='Type command (e.g. "datum bottom")'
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

        {hasValidationError && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-900">
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-700 mt-0.5" aria-hidden="true" />
            <span>
              Validation Error: One or more points have a Top–Bottom difference greater than 500 mm. Check the highlighted fields below.
            </span>
          </div>
        )}

        {/* Measurement Inputs */}
        <div className="space-y-3">
          {/* Casing Depth */}
          <div
            onClick={() => setTarget({ kind: 'casing' })}
            className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border p-4 transition-colors ${
              activeTarget.kind === 'casing'
                ? 'border-sky-600 bg-sky-50/40'
                : 'border-slate-200 bg-white'
            }`}
          >
            <div>
              <div className="text-base font-semibold text-slate-900">
                Bottom of Casing Depth
              </div>
              <div className="text-sm text-slate-500">
                Total measured casing length ({unit})
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 sm:flex-initial">
                <input
                  type="number"
                  step="0.001"
                  inputMode="decimal"
                  value={data.casingDepth ?? ''}
                  onFocus={() => setTarget({ kind: 'casing' })}
                  onChange={(e) =>
                    persist({
                      ...data,
                      casingDepth: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder="0.000"
                  className={`w-full sm:w-36 min-h-[44px] rounded-xl border bg-white pl-3 pr-9 text-right text-base font-mono tabular-nums focus:outline-none ${
                    activeTarget.kind === 'casing'
                      ? 'border-sky-600 ring-2 ring-sky-200'
                      : 'border-slate-300'
                  }`}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-400">
                  {unit}
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  persist({ ...data, casingDepth: null });
                  setTarget({ kind: 'datum_top' });
                }}
                title="Skip casing depth and move to Datum Top"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600 hover:bg-slate-100 shrink-0"
              >
                <SkipForward className="w-4 h-4" aria-hidden="true" />
                <span>Skip</span>
              </button>
            </div>
          </div>

          {/* Datum Top & Bottom */}
          <div
            className={`rounded-xl border p-4 space-y-3 transition-colors ${
              datumMetrics.isOver500Mm
                ? 'border-rose-400 bg-rose-50/70'
                : isDatumActive
                ? 'border-sky-600 bg-sky-50/30'
                : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-base font-bold text-slate-900">Datum Magnet</div>
              <div className="text-sm text-slate-600 font-mono tabular-nums">
                Center:{' '}
                <strong className="text-slate-900">
                  {datumMetrics.center !== null
                    ? `${datumMetrics.center.toFixed(3)} ${unit}`
                    : '—'}
                </strong>
                {datumMetrics.spreadMm !== null &&
                  ` · ${datumMetrics.spreadMm.toFixed(1)} mm`}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span
                  className={`block text-sm font-semibold ${
                    activeTarget.kind === 'datum_top'
                      ? 'text-sky-800'
                      : 'text-slate-700'
                  }`}
                >
                  Top ({unit}){activeTarget.kind === 'datum_top' ? ' · Active' : ''}
                </span>
                <input
                  type="number"
                  step="0.001"
                  inputMode="decimal"
                  value={data.datumTop ?? ''}
                  onFocus={() => setTarget({ kind: 'datum_top' })}
                  onChange={(e) =>
                    persist({
                      ...data,
                      datumTop: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder="0.000"
                  className={`w-full min-h-[44px] rounded-xl border bg-white px-3 text-right text-base font-mono tabular-nums focus:outline-none ${
                    activeTarget.kind === 'datum_top'
                      ? 'border-sky-600 ring-2 ring-sky-200'
                      : 'border-slate-300'
                  }`}
                />
              </label>

              <label className="block space-y-1">
                <span
                  className={`block text-sm font-semibold ${
                    activeTarget.kind === 'datum_bottom'
                      ? 'text-sky-800'
                      : 'text-slate-700'
                  }`}
                >
                  Bottom ({unit}){activeTarget.kind === 'datum_bottom' ? ' · Active' : ''}
                </span>
                <input
                  type="number"
                  step="0.001"
                  inputMode="decimal"
                  value={data.datumBottom ?? ''}
                  onFocus={() => setTarget({ kind: 'datum_bottom' })}
                  onChange={(e) =>
                    persist({
                      ...data,
                      datumBottom: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder="0.000"
                  className={`w-full min-h-[44px] rounded-xl border bg-white px-3 text-right text-base font-mono tabular-nums focus:outline-none ${
                    activeTarget.kind === 'datum_bottom'
                      ? 'border-sky-600 ring-2 ring-sky-200'
                      : 'border-slate-300'
                  }`}
                />
              </label>
            </div>

            {datumMetrics.isOver500Mm && datumMetrics.spreadMm !== null && (
              <div className="flex items-center gap-2 text-sm font-semibold text-rose-800">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Error: Datum Top–Bottom spread is {datumMetrics.spreadMm.toFixed(1)} mm (&gt; 500 mm limit)
                </span>
              </div>
            )}
          </div>

          {/* Magnets Top & Bottom */}
          {magnetRows.map((m, idx) => {
            const isTopActive =
              activeTarget.kind === 'magnet_top' && activeTarget.index === idx;
            const isBottomActive =
              activeTarget.kind === 'magnet_bottom' && activeTarget.index === idx;
            const isActiveRow = isTopActive || isBottomActive;

            return (
              <div
                key={m.id}
                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                  m.isOver500Mm
                    ? 'border-rose-400 bg-rose-50/70'
                    : isActiveRow
                    ? 'border-sky-600 bg-sky-50/30'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <input
                      type="text"
                      value={m.label}
                      onChange={(e) =>
                        persist({
                          ...data,
                          magnets: data.magnets.map((item) =>
                            item.id === m.id ? { ...item, label: e.target.value } : item
                          ),
                        })
                      }
                      aria-label={`Magnet ${idx + 1} label`}
                      className="w-24 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-base sm:text-sm font-bold text-slate-900"
                    />
                    <div className="text-sm text-slate-600 font-mono tabular-nums">
                      Center:{' '}
                      <strong className="text-slate-900">
                        {m.center !== null ? `${m.center.toFixed(3)} ${unit}` : '—'}
                      </strong>
                      {m.spreadMm !== null && ` · ${m.spreadMm.toFixed(1)} mm`}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      persist({
                        ...data,
                        magnets: data.magnets.filter((item) => item.id !== m.id),
                      })
                    }
                    disabled={data.magnets.length <= 1}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-30"
                    aria-label={`Remove ${m.label}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span
                      className={`block text-sm font-semibold ${
                        isTopActive ? 'text-sky-800' : 'text-slate-700'
                      }`}
                    >
                      Top ({unit}){isTopActive ? ' · Active' : ''}
                    </span>
                    <input
                      type="number"
                      step="0.001"
                      inputMode="decimal"
                      value={m.top ?? ''}
                      onFocus={() => setTarget({ kind: 'magnet_top', index: idx })}
                      onChange={(e) =>
                        persist({
                          ...data,
                          magnets: data.magnets.map((item) =>
                            item.id === m.id
                              ? {
                                  ...item,
                                  top: e.target.value ? Number(e.target.value) : null,
                                }
                              : item
                          ),
                        })
                      }
                      placeholder="0.000"
                      className={`w-full min-h-[44px] rounded-xl border bg-white px-3 text-right text-base font-mono tabular-nums focus:outline-none ${
                        isTopActive
                          ? 'border-sky-600 ring-2 ring-sky-200'
                          : 'border-slate-300'
                      }`}
                    />
                  </label>

                  <label className="block space-y-1">
                    <span
                      className={`block text-sm font-semibold ${
                        isBottomActive ? 'text-sky-800' : 'text-slate-700'
                      }`}
                    >
                      Bottom ({unit}){isBottomActive ? ' · Active' : ''}
                    </span>
                    <input
                      type="number"
                      step="0.001"
                      inputMode="decimal"
                      value={m.bottom ?? ''}
                      onFocus={() => setTarget({ kind: 'magnet_bottom', index: idx })}
                      onChange={(e) =>
                        persist({
                          ...data,
                          magnets: data.magnets.map((item) =>
                            item.id === m.id
                              ? {
                                  ...item,
                                  bottom: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                                }
                              : item
                          ),
                        })
                      }
                      placeholder="0.000"
                      className={`w-full min-h-[44px] rounded-xl border bg-white px-3 text-right text-base font-mono tabular-nums focus:outline-none ${
                        isBottomActive
                          ? 'border-sky-600 ring-2 ring-sky-200'
                          : 'border-slate-300'
                      }`}
                    />
                  </label>
                </div>

                {m.isOver500Mm && m.spreadMm !== null && (
                  <div className="flex items-center gap-2 text-sm font-semibold text-rose-800">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Error: {m.label} Top–Bottom spread is {m.spreadMm.toFixed(1)} mm (&gt; 500 mm limit)
                    </span>
                  </div>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() =>
              persist({
                ...data,
                magnets: [
                  ...data.magnets,
                  {
                    id: crypto.randomUUID(),
                    label: formatMagnetCode(data.magnets.length),
                    top: null,
                    bottom: null,
                  },
                ],
              })
            }
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Add {formatMagnetCode(data.magnets.length)}</span>
          </button>
        </div>
      </div>

      {/* Calculated Sequential Distances Table */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Calculated Center-to-Center Distances
        </h2>
        {distanceChain.length === 0 ? (
          <p className="text-sm text-slate-500">
            Enter Casing Depth, Datum Top/Bottom, and Magnet Top/Bottom depths above to calculate center positions and distances from the bottom of the casing.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {distanceChain.map((seg, i) => (
              <div
                key={`${seg.from}-${seg.to}`}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm"
              >
                <span className="font-medium text-slate-700">
                  {i + 1}. {seg.from} ↔ {seg.to}
                </span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {seg.distance.toFixed(3)} {unit}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Zoomable IPX Sketch + Export Picture / PDF */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              IPX Installation Sketch · {borehole.name}
            </h2>
            <p className="text-sm text-slate-500">
              Zoomable center schematic showing distances from Bottom of Casing → Datum → Magnets
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setZoom((z) => z - 0.5)}
              disabled={zoom <= MIN_SCHEMATIC_ZOOM}
              aria-label="Zoom out IPX sketch"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <input
              type="range"
              min={MIN_SCHEMATIC_ZOOM}
              max={MAX_SCHEMATIC_ZOOM}
              step={0.25}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              aria-label="IPX sketch zoom level"
              className="w-24 sm:w-28 accent-sky-600 cursor-pointer"
            />
            <span className="w-12 text-center text-sm font-mono tabular-nums font-semibold text-slate-700">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => z + 0.5)}
              disabled={zoom >= MAX_SCHEMATIC_ZOOM}
              aria-label="Zoom in IPX sketch"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={resetZoom}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleExportPng}
              disabled={isExporting}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <ImageIcon className="w-4 h-4 text-sky-700" aria-hidden="true" />
              <span>Picture</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExporting}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        <div
          ref={viewportRef}
          data-no-swipe="true"
          style={{ touchAction: 'pan-x pan-y' }}
          className="max-h-[560px] overflow-auto rounded-xl border border-slate-200 bg-white"
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full min-w-[720px] h-auto select-none"
            role="img"
            aria-label={`IPX installation sketch for ${borehole.name}`}
          >
            <rect x="0" y="0" width={svgWidth} height="48" fill="#F8FAFC" />
            <line x1="0" y1="48" x2={svgWidth} y2="48" stroke="#CBD5E1" strokeWidth="1" />
            <text
              x="20"
              y="21"
              fill="#0F172A"
              fontSize="13.5"
              fontWeight="700"
              fontFamily="Arial, Helvetica, sans-serif"
            >
              IPX Installation Sketch - {borehole.name} ({project.name})
            </text>
            <text
              x="20"
              y="38"
              fill="#475569"
              fontSize="10"
              fontFamily="Courier New, Consolas, monospace"
            >
              Casing Bottom: {data.casingDepth !== null ? `${data.casingDepth.toFixed(3)} ${unit}` : '-'} | Centers calculated from Top &amp; Bottom
            </text>

            <text
              x="98"
              y={topPad + 4}
              textAnchor="end"
              fill="#64748B"
              fontSize="10"
              fontFamily="Courier New, Consolas, monospace"
            >
              0.000 {unit} (TOC)
            </text>
            <line x1="104" y1={topPad} x2="128" y2={topPad} stroke="#94A3B8" strokeWidth="1.2" />

            <rect
              x="128"
              y={topPad}
              width="20"
              height={Math.max(bottomCasingY - topPad, 16)}
              fill="#F1F5F9"
              stroke="#0F172A"
              strokeWidth="1.6"
            />
            <line
              x1="112"
              y1={bottomCasingY}
              x2="164"
              y2={bottomCasingY}
              stroke="#0F172A"
              strokeWidth="1.8"
            />

            {rightCallouts.map((pt) => {
              if (pt.kind === 'casing_bottom') {
                return (
                  <g key={pt.key}>
                    <polyline
                      points={`164,${pt.trueY} 194,${pt.displayY} 222,${pt.displayY}`}
                      fill="none"
                      stroke="#334155"
                      strokeWidth="1.3"
                    />
                    <text
                      x="228"
                      y={pt.displayY + 4}
                      fill="#1E293B"
                      fontSize="10.5"
                      fontWeight="700"
                      fontFamily="Courier New, Consolas, monospace"
                    >
                      Bottom of Casing: {pt.depth !== null ? `${pt.depth.toFixed(3)} ${unit}` : '-'}
                    </text>
                  </g>
                );
              }

              return (
                <g key={pt.key}>
                  <polyline
                    points={`156,${pt.trueY} 194,${pt.displayY} 222,${pt.displayY}`}
                    fill="none"
                    stroke={pt.isError ? '#DC2626' : pt.kind === 'datum' ? '#0F766E' : '#0284C7'}
                    strokeWidth="1.2"
                    strokeDasharray="2 2"
                  />
                  {pt.kind === 'datum' ? (
                    <polygon
                      points={`138,${pt.trueY - 7} 154,${pt.trueY} 138,${pt.trueY + 7} 122,${pt.trueY}`}
                      fill={pt.isError ? '#DC2626' : '#0F766E'}
                    />
                  ) : (
                    <rect
                      x="122"
                      y={pt.trueY - 5}
                      width="32"
                      height="10"
                      rx="2"
                      fill={pt.isError ? '#DC2626' : '#0284C7'}
                    />
                  )}
                  <text
                    x="228"
                    y={pt.displayY + 4}
                    fill={pt.isError ? '#B91C1C' : '#0F172A'}
                    fontSize="10.5"
                    fontWeight="600"
                    fontFamily="Courier New, Consolas, monospace"
                  >
                    {pt.label} Center: {pt.depth !== null ? `${pt.depth.toFixed(3)} ${unit}` : '-'}
                    {pt.isError ? ' (ERROR >500mm)' : ''}
                  </text>
                </g>
              );
            })}

            <rect
              x="590"
              y={topPad}
              width="370"
              height={distanceBoxHeight}
              fill="#F8FAFC"
              stroke="#CBD5E1"
              rx="6"
            />
            <text
              x="606"
              y={topPad + 22}
              fill="#0F172A"
              fontSize="11"
              fontWeight="700"
              fontFamily="Arial, Helvetica, sans-serif"
            >
              Sequential Center-to-Center Distances ({unit})
            </text>
            <line
              x1="606"
              y1={topPad + 30}
              x2="944"
              y2={topPad + 30}
              stroke="#E2E8F0"
              strokeWidth="1"
            />
            {distanceChain.map((seg, i) => (
              <g key={`${seg.from}-${seg.to}`}>
                <text
                  x="606"
                  y={topPad + 50 + i * 24}
                  fill="#334155"
                  fontSize="10"
                  fontFamily="Courier New, Consolas, monospace"
                >
                  {i + 1}. {seg.from.replace(' Center', '')} -&gt; {seg.to.replace(' Center', '')}
                </text>
                <text
                  x="944"
                  y={topPad + 50 + i * 24}
                  textAnchor="end"
                  fill="#0F172A"
                  fontSize="10"
                  fontWeight="700"
                  fontFamily="Courier New, Consolas, monospace"
                >
                  {seg.distance.toFixed(3)} {unit}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </section>
    </div>
  );
}
