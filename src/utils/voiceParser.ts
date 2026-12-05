export type VoiceCommand =
  | { type: 'set_casing'; value: number }
  | { type: 'set_datum'; value: number }
  | { type: 'set_magnet'; index: number; value: number }
  | { type: 'set_current'; value: number }
  | { type: 'skip' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'add_magnet' }
  | { type: 'clear' }
  | { type: 'save' }
  | { type: 'unknown'; raw: string };

const NUMBER_WORDS: Record<string, string> = {
  zero: '0',
  oh: '0',
  o: '0',
  one: '1',
  won: '1',
  two: '2',
  to: '2',
  too: '2',
  three: '3',
  tree: '3',
  four: '4',
  for: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  ate: '8',
  nine: '9',
  ten: '10',
  eleven: '11',
  twelve: '12',
  thirteen: '13',
  fourteen: '14',
  fifteen: '15',
  sixteen: '16',
  seventeen: '17',
  eighteen: '18',
  nineteen: '19',
  twenty: '20',
  thirty: '30',
  forty: '40',
  fifty: '50',
  sixty: '60',
  seventy: '70',
  eighty: '80',
  ninety: '90',
};

const ORDINAL_INDEX: Record<string, number> = {
  '1': 1,
  one: 1,
  first: 1,
  '2': 2,
  two: 2,
  second: 2,
  '3': 3,
  three: 3,
  third: 3,
  '4': 4,
  four: 4,
  fourth: 4,
  '5': 5,
  five: 5,
  fifth: 5,
  '6': 6,
  six: 6,
  sixth: 6,
  '7': 7,
  seven: 7,
  seventh: 7,
  '8': 8,
  eight: 8,
  eighth: 8,
  '9': 9,
  nine: 9,
  ninth: 9,
  '10': 10,
  ten: 10,
  tenth: 10,
  '11': 11,
  eleven: 11,
  '12': 12,
  twelve: 12,
  '13': 13,
  thirteen: 13,
  '14': 14,
  fourteen: 14,
  '15': 15,
  fifteen: 15,
};

export function parseSpokenFloat(text: string): number | null {
  const cleaned = text
    .toLowerCase()
    .replace(/meters?|metres?|feet|foot|\bm\b|\bft\b/g, ' ')
    .replace(/,/g, '.')
    .replace(/\b(point|dot|decimal)\b/g, ' . ')
    .trim();

  // Direct numeric match first (handles "12.450", ".45", "-1.25")
  const directMatch = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (directMatch && !/[a-z]/.test(cleaned.replace(/\./g, ''))) {
    const num = parseFloat(directMatch[0]);
    return Number.isFinite(num) ? num : null;
  }

  // Convert number words token by token
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  let negative = false;
  let resultStr = '';
  let hasDecimal = false;
  let intAcc: number | null = null;

  for (const token of tokens) {
    if (token === 'minus' || token === 'negative') {
      negative = true;
      continue;
    }
    if (token === '.') {
      if (intAcc !== null) {
        resultStr += String(intAcc);
        intAcc = null;
      } else if (resultStr === '') {
        resultStr = '0';
      }
      if (!hasDecimal) {
        resultStr += '.';
        hasDecimal = true;
      }
      continue;
    }

    if (/^-?\d+(\.\d+)?$/.test(token)) {
      if (intAcc !== null) {
        resultStr += String(intAcc);
        intAcc = null;
      }
      if (token.includes('.')) {
        hasDecimal = true;
      }
      resultStr += token;
      continue;
    }

    const mapped = NUMBER_WORDS[token];
    if (mapped !== undefined) {
      const val = parseInt(mapped, 10);
      if (hasDecimal) {
        resultStr += mapped;
      } else if (intAcc === null) {
        intAcc = val;
      } else if (intAcc >= 20 && intAcc % 10 === 0 && val < 10) {
        intAcc += val;
      } else {
        resultStr += String(intAcc);
        intAcc = val;
      }
    }
  }

  if (intAcc !== null) {
    resultStr += String(intAcc);
  }

  if (!resultStr || resultStr === '.') {
    // Last fallback: find any embedded number in raw text
    const fallback = cleaned.match(/-?\d+(?:\.\d+)?/);
    if (fallback) {
      const n = parseFloat(fallback[0]);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  const parsed = parseFloat((negative ? '-' : '') + resultStr);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseVoiceUtterance(transcript: string): VoiceCommand {
  const raw = transcript.trim();
  const lower = raw.toLowerCase();

  if (!lower) return { type: 'unknown', raw };

  // Navigation & action commands
  if (/^(skip|skip casing|no casing)\b/.test(lower)) {
    return { type: 'skip' };
  }
  if (/^(add magnet|new magnet)\b/.test(lower)) {
    return { type: 'add_magnet' };
  }
  if (/^(next|next field|next magnet|continue)\b/.test(lower)) {
    return { type: 'next' };
  }
  if (/^(back|previous|prev|go back)\b/.test(lower)) {
    return { type: 'previous' };
  }
  if (/^(clear|undo|erase|reset field)\b/.test(lower)) {
    return { type: 'clear' };
  }
  if (/^(save|save reading|save readings|finish|finish reading|finish readings|done|submit|record|stop|stop reading|stop readings|end reading|end readings)\b/.test(lower)) {
    return { type: 'save' };
  }

  // Targeted Casing Depth: "casing 1.245", "casing depth is 1.245"
  const casingMatch = lower.match(/^(?:casing(?:\s+depth)?|collar|toc)\s*(?:is|at|=|:)?\s*(.+)$/);
  if (casingMatch) {
    const val = parseSpokenFloat(casingMatch[1]);
    if (val !== null) {
      return { type: 'set_casing', value: val };
    }
  }

  // Targeted Datum: "datum 24.650", "datum is 24.650"
  const datumMatch = lower.match(/^(?:datum|base\s*datum|reference)\s*(?:is|at|=|:)?\s*(.+)$/);
  if (datumMatch) {
    const val = parseSpokenFloat(datumMatch[1]);
    if (val !== null) {
      return { type: 'set_datum', value: val };
    }
  }

  // Targeted Magnet: "m01 4.520", "m 02 9.815", "magnet 2 4.520", "ring 1 3.12"
  const compactMMatch = lower.match(/^m\s*0*([1-9]\d?)\s*(?:is|at|=|:)?\s*(.+)$/);
  if (compactMMatch) {
    const index = Number(compactMMatch[1]);
    const val = parseSpokenFloat(compactMMatch[2]);
    if (Number.isFinite(index) && index >= 1 && val !== null) {
      return { type: 'set_magnet', index, value: val };
    }
  }

  const magnetMatch = lower.match(
    /^(?:magnet|ring|target|m)\s+([a-z0-9]+)\s*(?:is|at|=|:)?\s*(.+)$/
  );
  if (magnetMatch) {
    const idxToken = magnetMatch[1].replace(/^0+/, '') || magnetMatch[1];
    const index =
      ORDINAL_INDEX[idxToken] ??
      (Number.isInteger(Number(idxToken)) ? Number(idxToken) : NaN);
    const val = parseSpokenFloat(magnetMatch[2]);
    if (Number.isFinite(index) && index >= 1 && val !== null) {
      return { type: 'set_magnet', index, value: val };
    }
  }

  // Plain numeric utterance -> set currently focused field
  const numericVal = parseSpokenFloat(lower);
  if (numericVal !== null) {
    return { type: 'set_current', value: numericVal };
  }

  return { type: 'unknown', raw };
}

export type InstallationVoiceCommand =
  | { type: 'set_borehole_name'; value: string }
  | { type: 'set_borehole_depth'; value: number }
  | { type: 'set_ground_level'; value: number }
  | { type: 'set_toc_above_gl'; value: number }
  | { type: 'set_casing_bottom'; value: number }
  | { type: 'set_coordinates'; value: string }
  | { type: 'set_easting'; value: string }
  | { type: 'set_northing'; value: string }
  | { type: 'set_latitude'; value: string }
  | { type: 'set_longitude'; value: string }
  | { type: 'set_w3w'; value: string }
  | { type: 'set_datum'; value: number }
  | { type: 'set_magnet'; index: number; value: number }
  | { type: 'add_strata'; fromDepth: number; toDepth: number; description: string }
  | { type: 'save' }
  | { type: 'unknown'; raw: string };

export function parseInstallationVoiceCommand(
  transcript: string
): InstallationVoiceCommand {
  const raw = transcript.trim();
  const lower = raw.toLowerCase();
  if (!lower) return { type: 'unknown', raw };

  if (/^(stop|stop reading|stop readings|finish|save|done)\b/.test(lower)) {
    return { type: 'save' };
  }

  const bhDepthMatch = lower.match(
    /^(?:borehole\s+depth|total\s+depth|depth)\s*(?:is|at|=|:)?\s*(.+)$/
  );
  if (bhDepthMatch) {
    const val = parseSpokenFloat(bhDepthMatch[1]);
    if (val !== null) return { type: 'set_borehole_depth', value: val };
  }

  const bhNameMatch = raw.match(/^(?:borehole\s*(?:name)?|hole)\s*(?:is|:)?\s*(.+)$/i);
  if (bhNameMatch && bhNameMatch[1].trim()) {
    return { type: 'set_borehole_name', value: bhNameMatch[1].trim() };
  }

  const glMatch = lower.match(
    /^(?:ground\s+level|gl|elevation)\s*(?:is|at|=|:)?\s*(.+)$/
  );
  if (glMatch) {
    const val = parseSpokenFloat(glMatch[1]);
    if (val !== null) return { type: 'set_ground_level', value: val };
  }

  const tocMatch = lower.match(
    /^(?:top\s+of\s+casing|toc|casing\s+height|stick\s*up)\s*(?:is|at|=|:)?\s*(.+)$/
  );
  if (tocMatch) {
    const val = parseSpokenFloat(tocMatch[1]);
    if (val !== null) return { type: 'set_toc_above_gl', value: val };
  }

  const casingBottomMatch = lower.match(
    /^(?:casing\s+bottom|bottom\s+of\s+casing|casing\s+depth)\s*(?:is|at|=|:)?\s*(.+)$/
  );
  if (casingBottomMatch) {
    const val = parseSpokenFloat(casingBottomMatch[1]);
    if (val !== null) return { type: 'set_casing_bottom', value: val };
  }

  const eastingMatch = raw.match(/^(?:easting|east)\s*(?:is|at|=|:)?\s*(.+)$/i);
  if (eastingMatch && eastingMatch[1].trim()) {
    return { type: 'set_easting', value: eastingMatch[1].trim() };
  }

  const northingMatch = raw.match(/^(?:northing|north)\s*(?:is|at|=|:)?\s*(.+)$/i);
  if (northingMatch && northingMatch[1].trim()) {
    return { type: 'set_northing', value: northingMatch[1].trim() };
  }

  const latMatch = raw.match(/^(?:latitude|lat)\s*(?:is|at|=|:)?\s*(.+)$/i);
  if (latMatch && latMatch[1].trim()) {
    return { type: 'set_latitude', value: latMatch[1].trim() };
  }

  const lonMatch = raw.match(/^(?:longitude|lon|long)\s*(?:is|at|=|:)?\s*(.+)$/i);
  if (lonMatch && lonMatch[1].trim()) {
    return { type: 'set_longitude', value: lonMatch[1].trim() };
  }

  const coordMatch = raw.match(/^(?:coordinates|coords|location)\s*(?:are|is|:)?\s*(.+)$/i);
  if (coordMatch && coordMatch[1].trim()) {
    return { type: 'set_coordinates', value: coordMatch[1].trim() };
  }

  const w3wMatch = raw.match(/^(?:what\s*3\s*words|what three words|w3w)\s*(?:is|:)?\s*(.+)$/i);
  if (w3wMatch && w3wMatch[1].trim()) {
    const words = w3wMatch[1].trim().replace(/\s+/g, '.').replace(/^\.*/, '');
    return { type: 'set_w3w', value: words };
  }

  const strataMatch = raw.match(
    /^strata\s+([0-9.,]+)\s+(?:to|-)\s+([0-9.,]+)\s+(.+)$/i
  );
  if (strataMatch) {
    const fromD = parseFloat(strataMatch[1].replace(',', '.'));
    const toD = parseFloat(strataMatch[2].replace(',', '.'));
    if (Number.isFinite(fromD) && Number.isFinite(toD) && strataMatch[3].trim()) {
      return {
        type: 'add_strata',
        fromDepth: fromD,
        toDepth: toD,
        description: strataMatch[3].trim(),
      };
    }
  }

  const datumMatch = lower.match(/^(?:datum)\s*(?:is|at|=|:)?\s*(.+)$/);
  if (datumMatch) {
    const val = parseSpokenFloat(datumMatch[1]);
    if (val !== null) return { type: 'set_datum', value: val };
  }

  const magMatch = lower.match(/^(?:m\s*0*([1-9]\d?)|magnet\s+([a-z0-9]+))\s*(?:is|at|=|:)?\s*(.+)$/);
  if (magMatch) {
    const token = (magMatch[1] || magMatch[2] || '').replace(/^0+/, '');
    const index = ORDINAL_INDEX[token] ?? Number(token);
    const val = parseSpokenFloat(magMatch[3]);
    if (Number.isFinite(index) && index >= 1 && val !== null) {
      return { type: 'set_magnet', index, value: val };
    }
  }

  return { type: 'unknown', raw };
}

export type IpxVoiceCommand =
  | { type: 'set_casing'; value: number }
  | { type: 'select_casing' }
  | { type: 'select_datum' }
  | { type: 'set_datum_current'; value: number }
  | { type: 'select_magnet'; index: number }
  | { type: 'set_magnet_current'; index: number; value: number }
  | { type: 'select_part'; part: 'top' | 'bottom' }
  | { type: 'select_datum_part'; part: 'top' | 'bottom' }
  | { type: 'select_magnet_part'; index: number; part: 'top' | 'bottom' }
  | { type: 'set_active_part_value'; part: 'top' | 'bottom'; value: number }
  | { type: 'set_datum_part'; part: 'top' | 'bottom'; value: number }
  | { type: 'set_magnet_part'; index: number; part: 'top' | 'bottom'; value: number }
  | { type: 'set_current'; value: number }
  | { type: 'add_magnet' }
  | { type: 'skip' }
  | { type: 'skip_casing' }
  | { type: 'skip_datum' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'clear' }
  | { type: 'save' }
  | { type: 'unknown'; raw: string };

function parseMagnetIndexToken(rawToken: string): number {
  const cleaned = rawToken.toLowerCase().replace(/^0+/, '') || rawToken.toLowerCase();
  const idx = ORDINAL_INDEX[cleaned] ?? Number(cleaned);
  return Number.isInteger(idx) && idx >= 1 ? idx : NaN;
}

function normalizeIpxTranscript(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/([a-z])-([a-z])/g, '$1 $2')
    .replace(/[?!;:,"'()[\]]+/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:please|okay|ok|now)\s+/g, '')
    .trim();
}

const IPX_FILLER_WORDS =
  /\b(?:go\s+to|move\s+to|switch\s+to|select|choose|focus|set|record|enter|put|the|this|that|it|my|a|an|of|for|in|into|on|to|at|is|equals|reading|readings|value|values|depth|depths|field|box|magnet)\b/g;

export function parseIpxVoiceCommand(transcript: string): IpxVoiceCommand {
  const raw = transcript.trim();
  const lower = normalizeIpxTranscript(raw);
  if (!lower) return { type: 'unknown', raw };

  // 1. Navigation & session control commands (matching MagEx Readings + IPX specifics)
  if (/^(?:skip\s+casing|no\s+casing)\b/.test(lower)) {
    return { type: 'skip_casing' };
  }
  if (/^skip\s+(?:datum|data)\b/.test(lower)) {
    return { type: 'skip_datum' };
  }
  if (/^skip(?:\s+(?:this|field|reading|magnet|top|bottom|it))?$/.test(lower)) {
    return { type: 'skip' };
  }
  if (/^(?:add\s+magnet|new\s+magnet)\b/.test(lower)) {
    return { type: 'add_magnet' };
  }
  if (/^(?:next(?:\s+(?:field|magnet|reading))?|continue)$/.test(lower)) {
    return { type: 'next' };
  }
  if (/^(?:go\s+back|back|previous(?:\s+field)?|prev)$/.test(lower)) {
    return { type: 'previous' };
  }
  if (/^(?:clear|undo|erase|reset(?:\s+field)?)$/.test(lower)) {
    return { type: 'clear' };
  }
  if (
    /^(?:save(?:\s+(?:reading|readings|sketch|ipx))?|finish(?:\s+(?:reading|readings|sketch))?|stop(?:\s+(?:reading|readings|listening|voice))?|end(?:\s+(?:reading|readings))?|done|submit|record(?:\s+readings?)?)$/.test(
      lower
    )
  ) {
    return { type: 'save' };
  }

  // 2. Casing bottom depth MUST be checked before generic "bottom"
  const casingSelectPattern =
    /^(?:(?:go\s+to|select|focus|set)\s+)?(?:bottom\s+of\s+(?:the\s+)?casing|casing(?:\s+bottom|\s+depth)?|collar)$/;
  if (casingSelectPattern.test(lower)) {
    return { type: 'select_casing' };
  }
  const casingValMatch = lower.match(
    /^(?:(?:set|record|enter)\s+)?(?:bottom\s+of\s+(?:the\s+)?casing|casing(?:\s+bottom|\s+depth)?|collar)\s*(?:is|at|=)?\s+(.+)$/
  );
  if (casingValMatch) {
    const val = parseSpokenFloat(casingValMatch[1]);
    if (val !== null) return { type: 'set_casing', value: val };
    return { type: 'unknown', raw };
  }

  // 3. Datum commands (including common Android STT variants like "data" / "dayton")
  const datumKeywordRe = /\b(?:datum|data|dayton|date\s+on|date\s+um)\b/;
  if (datumKeywordRe.test(lower)) {
    const partMatch = lower.match(/\b(top|bottom)\b/);
    const restAfterClean = lower
      .replace(datumKeywordRe, ' ')
      .replace(/\b(top|bottom)\b/g, ' ')
      .replace(IPX_FILLER_WORDS, ' ')
      .replace(/=/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (partMatch) {
      const part = partMatch[1] as 'top' | 'bottom';
      if (!restAfterClean) {
        return { type: 'select_datum_part', part };
      }
      const val = parseSpokenFloat(restAfterClean);
      if (val !== null) {
        return { type: 'set_datum_part', part, value: val };
      }
      return { type: 'unknown', raw };
    }

    if (!restAfterClean) {
      return { type: 'select_datum' };
    }
    const val = parseSpokenFloat(restAfterClean);
    if (val !== null) {
      return { type: 'set_datum_current', value: val };
    }
    return { type: 'unknown', raw };
  }

  // 4. Magnet commands: "M01 bottom", "M01 bottom 4.65", "bottom of magnet 2 9.10", "M02 4.50"
  const magTokenRe =
    /\b(?:(?:m|em)\s*(?:0\s*)?([1-9]\d?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)|magnet\s+([a-z0-9]+))\b/;
  const magTokenMatch = lower.match(magTokenRe);
  if (magTokenMatch) {
    const idx = parseMagnetIndexToken(magTokenMatch[1] || magTokenMatch[2] || '');
    if (Number.isFinite(idx)) {
      const partMatch = lower.match(/\b(top|bottom)\b/);
      const restAfterClean = lower
        .replace(magTokenRe, ' ')
        .replace(/\b(top|bottom)\b/g, ' ')
        .replace(IPX_FILLER_WORDS, ' ')
        .replace(/=/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (partMatch) {
        const part = partMatch[1] as 'top' | 'bottom';
        if (!restAfterClean) {
          return { type: 'select_magnet_part', index: idx, part };
        }
        const val = parseSpokenFloat(restAfterClean);
        if (val !== null) {
          return { type: 'set_magnet_part', index: idx, part, value: val };
        }
        return { type: 'unknown', raw };
      }

      if (!restAfterClean) {
        return { type: 'select_magnet', index: idx };
      }
      const val = parseSpokenFloat(restAfterClean);
      if (val !== null) {
        return { type: 'set_magnet_current', index: idx, value: val };
      }
      return { type: 'unknown', raw };
    }
  }

  // 5. Standalone "top" / "bottom" targeting for active Datum/Magnet:
  // Handles "bottom", "top", "bottom 4.65", "4.65 bottom", "set bottom to 4.65", etc.
  // CRITICAL: Any phrase containing "top" or "bottom" NEVER falls through to set_current.
  const genericPartMatch = lower.match(/\b(top|bottom)\b/);
  if (genericPartMatch) {
    const part = genericPartMatch[1] as 'top' | 'bottom';
    const restAfterClean = lower
      .replace(/\b(top|bottom)\b/g, ' ')
      .replace(IPX_FILLER_WORDS, ' ')
      .replace(/=/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!restAfterClean) {
      return { type: 'select_part', part };
    }
    const val = parseSpokenFloat(restAfterClean);
    if (val !== null) {
      return { type: 'set_active_part_value', part, value: val };
    }
    return { type: 'unknown', raw };
  }

  // 6. Pure numeric utterance -> write to whichever field (top or bottom) is currently active
  const plainVal = parseSpokenFloat(lower);
  if (plainVal !== null) {
    return { type: 'set_current', value: plainVal };
  }

  return { type: 'unknown', raw };
}

