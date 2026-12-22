import {
  StrainGaugeOrientation,
  StrainGaugeReading,
  StrainGaugeRecord,
  StrainGaugeType,
  StrainSubstrateMaterial,
} from '../types/extensometer';
import { roundPrecision, toLocalDateTimeInputValue } from './calculations';

// ============================================================================
// Verified Geotechnical & Structural Strain Gauge Catalog
// ============================================================================

export interface StrainGaugeTypeSpec {
  id: StrainGaugeType;
  label: string;
  shortLabel: string;
  sensingPrinciple: 'Vibrating Wire' | 'Electrical Resistance' | 'Fiber Optic (FBG)';
  typicalApplications: string;
  mountingMethod: string;
  defaultGaugeLengthMm: number;
  defaultGaugeFactor: number;
  defaultBatchFactor: number;
  defaultThermalCoeffGauge: number;
  defaultSubstrate: StrainSubstrateMaterial;
  rangeDescription: string;
  resolutionDescription: string;
  typicalModels: string;
  installationSteps: string[];
  checklistItems: Array<{ key: string; label: string }>;
  qaNotes: string[];
}

export const STRAIN_SUBSTRATE_SPECS: Record<
  StrainSubstrateMaterial,
  { label: string; alphaPpmPerC: number; typicalYoungsGpa: number }
> = {
  structural_steel: {
    label: 'Structural Steel (S275 / S355)',
    alphaPpmPerC: 12.2,
    typicalYoungsGpa: 205,
  },
  reinforced_concrete: {
    label: 'Reinforced Concrete (C30–C50)',
    alphaPpmPerC: 10.4,
    typicalYoungsGpa: 32,
  },
  cast_iron: {
    label: 'Cast Iron Tunnel Lining',
    alphaPpmPerC: 10.5,
    typicalYoungsGpa: 110,
  },
  masonry: {
    label: 'Brick / Stone Masonry',
    alphaPpmPerC: 6.5,
    typicalYoungsGpa: 12,
  },
  rock: {
    label: 'Competent Rock / Shotcrete',
    alphaPpmPerC: 8.5,
    typicalYoungsGpa: 25,
  },
  custom: {
    label: 'Custom Material',
    alphaPpmPerC: 11.0,
    typicalYoungsGpa: 50,
  },
};

export const STRAIN_ORIENTATION_LABELS: Record<StrainGaugeOrientation, string> = {
  axial: 'Axial (Longitudinal)',
  hoop: 'Hoop / Circumferential',
  bending_top: 'Bending — Top Flange / Extrados',
  bending_bottom: 'Bending — Bottom Flange / Intrados',
  rosette_0: 'Rosette — 0° Axis',
  rosette_45: 'Rosette — 45° Diagonal',
  rosette_90: 'Rosette — 90° Transverse',
  shear: 'Shear (±45°)',
};

export const STRAIN_GAUGE_CATALOG: Record<StrainGaugeType, StrainGaugeTypeSpec> = {
  arc_weldable_vw: {
    id: 'arc_weldable_vw',
    label: 'Arc-Weldable Vibrating Wire (VW)',
    shortLabel: 'Arc-Weldable VW',
    sensingPrinciple: 'Vibrating Wire',
    typicalApplications:
      'Steel struts/props, H-piles, sheet piles, bridge girders, steel tunnel ribs, heavy bracing.',
    mountingMethod:
      'Grind steel to bare metal, align mounting blocks using spacer bar, arc-weld end blocks (low heat, stitch welds), let cool completely, then clamp VW gauge tube and pluck coil.',
    defaultGaugeLengthMm: 150,
    defaultGaugeFactor: 3.304,
    defaultBatchFactor: 0.98,
    defaultThermalCoeffGauge: 12.2,
    defaultSubstrate: 'structural_steel',
    rangeDescription: '3,000 με (±1,500 με mid-range)',
    resolutionDescription: '1.0 με',
    typicalModels: 'Geokon 4000, RST VWSG-A, Sisgeo VK4000, Soil Instruments ST1',
    installationSteps: [
      'Grind paint, mill scale, and rust to bright bare steel (min 200 × 60 mm area).',
      'Clamp the dummy spacer bar between the two end mounting blocks and position along the member axis.',
      'Tack and fillet weld mounting blocks using low-hydrogen rods (avoid excessive heat distortion); allow steel to cool to ambient.',
      'Remove spacer bar, insert VW gauge tube, set mid-range zero frequency (~800–900 Hz) using readout unit, and tighten set screws.',
      'Attach plucking coil housing, apply corrosion protection / weatherproof cover, strain-relieve cable, and log zero Digits & Temperature.',
    ],
    checklistItems: [
      { key: 'surface_ground', label: 'Steel ground to bare bright metal & degreased' },
      { key: 'spacer_used', label: 'Alignment spacer bar used while welding blocks' },
      { key: 'cooled_before_fit', label: 'End blocks cooled to ambient before gauge clamping' },
      { key: 'mid_range_zero', label: 'Initial frequency set within mid-range (~750-950 Hz)' },
      { key: 'protective_cover', label: 'Mechanical cover & cable strain relief installed' },
    ],
    qaNotes: [
      'Never weld with the live vibrating wire gauge inside the blocks — heat damages the wire and O-rings.',
      'Install gauges in opposing pairs (e.g. Top/Bottom or Left/Right flange) on props to separate axial load from bending.',
    ],
  },
  spot_weldable_vw: {
    id: 'spot_weldable_vw',
    label: 'Spot-Weldable Vibrating Wire (VW)',
    shortLabel: 'Spot-Weldable VW',
    sensingPrinciple: 'Vibrating Wire',
    typicalApplications:
      'Thin-wall steel plates, sheet piles, reinforcement bars, confined steel flanges, lab/field retrofit.',
    mountingMethod:
      'Grind & degrease steel surface, attach stainless steel mounting flange using capacitive-discharge spot welder (40–60 J), then clip plucking coil over gauge.',
    defaultGaugeLengthMm: 50,
    defaultGaugeFactor: 0.391,
    defaultBatchFactor: 0.96,
    defaultThermalCoeffGauge: 12.2,
    defaultSubstrate: 'structural_steel',
    rangeDescription: '3,000 με',
    resolutionDescription: '0.4 με',
    typicalModels: 'Geokon 4150 / 4151, RST VWSG-S, Sisgeo VK4100',
    installationSteps: [
      'Sand/grind surface smooth to bright steel and clean thoroughly with isopropyl alcohol or acetone.',
      'Check capacitive-discharge spot welder energy on a scrap coupon (typically 40–60 W·s).',
      'Position miniature VW gauge flange flat along measurement axis and spot-weld two staggered rows along both flanges.',
      'Mount magnetic or epoxy-bonded plucking coil housing over the welded gauge.',
      'Seal edges with silicone/polysulfide mastic, route cable with tie-down pads, and record baseline Hz & °C.',
    ],
    checklistItems: [
      { key: 'surface_smooth', label: 'Surface ground smooth & solvent degreased' },
      { key: 'weld_coupon_test', label: 'Spot welder energy tested on scrap steel coupon' },
      { key: 'flange_welded', label: 'Staggered spot welds completed along both flanges' },
      { key: 'coil_seated', label: 'Plucking coil seated & verified clean readout' },
      { key: 'weather_sealed', label: 'Silicone weatherproofing & protective cap applied' },
    ],
    qaNotes: [
      'Avoid touching the gauge tube directly with the spot-weld electrode; weld strictly on the outer stainless flange tabs.',
    ],
  },
  embedment_vw: {
    id: 'embedment_vw',
    label: 'Embedment Concrete Vibrating Wire (VW)',
    shortLabel: 'Embedment VW',
    sensingPrinciple: 'Vibrating Wire',
    typicalApplications:
      'Mass concrete, raft slabs, tunnel linings, diaphragm walls, secant piles, concrete dams & bridge decks.',
    mountingMethod:
      'Tie gauge body directly to rebar cage with soft wire (or precast in mortar briquette) aligned to stress axis, protecting against direct poker vibrator impact.',
    defaultGaugeLengthMm: 150,
    defaultGaugeFactor: 3.304,
    defaultBatchFactor: 0.98,
    defaultThermalCoeffGauge: 12.2,
    defaultSubstrate: 'reinforced_concrete',
    rangeDescription: '3,000 με',
    resolutionDescription: '1.0 με',
    typicalModels: 'Geokon 4200 / 4210, RST VWSG-E, Sisgeo VK4200, Soil Instruments TES',
    installationSteps: [
      'Verify gauge frequency and thermistor resistance prior to fixing inside the rebar cage.',
      'Tie the gauge at the specified axis and depth using annealed tie wire or plastic cable ties (avoid clamping tightly across the central stainless steel tube).',
      'Optionally encapsulate in a small screened-aggregate mortar briquette for coarse-aggregate or tremie concrete pours.',
      'Route armoured cable neatly along longitudinal bars to the top breakout box with generous slack loops.',
      'Record zero readings immediately before pour, during hydration peak, and after concrete set.',
    ],
    checklistItems: [
      { key: 'pre_pour_check', label: 'Pre-pour Hz & thermistor Ω verified stable' },
      { key: 'orientation_verified', label: 'Axis alignment & depth verified on rebar cage' },
      { key: 'tube_unrestricted', label: 'Tie wires clear of central vibrating wire barrel' },
      { key: 'vibrator_protection', label: 'Concrete crew briefed on poker vibrator clearance' },
      { key: 'cable_armoured', label: 'Cable protected & labelled at concrete breakout' },
    ],
    qaNotes: [
      'Remember concrete thermal expansion α ≈ 10.4 ppm/°C differs from the steel VW wire α ≈ 12.2 ppm/°C — always apply thermal correction.',
      'During hydration curing, elevated concrete temperatures create strong thermal strain; capture the zero reading once concrete reaches initial set.',
    ],
  },
  sister_bar_vw: {
    id: 'sister_bar_vw',
    label: 'Sister Bar / Rebar Vibrating Wire (VW)',
    shortLabel: 'Sister Bar VW',
    sensingPrinciple: 'Vibrating Wire',
    typicalApplications:
      'Bored piles, diaphragm wall panels, concrete columns, bridge piers, reinforced foundation slabs.',
    mountingMethod:
      'Tie the 1.2–1.4 m deformed steel sister bar parallel to main longitudinal reinforcement with overlap laps (≥ 40d each side of central VW sensor).',
    defaultGaugeLengthMm: 150,
    defaultGaugeFactor: 0.391,
    defaultBatchFactor: 0.99,
    defaultThermalCoeffGauge: 12.2,
    defaultSubstrate: 'reinforced_concrete',
    rangeDescription: '3,000 με (2,500–3,000 με typical)',
    resolutionDescription: '0.4–1.0 με',
    typicalModels: 'Geokon 4911 / 4911A, RST VWSG-SB, Sisgeo OTSB, Soil Instruments S9',
    installationSteps: [
      'Select sister bar diameter (typically 12 mm or 16 mm high-yield deformed bar) and check baseline Hz & thermistor Ω.',
      'Tie sister bar parallel to the main longitudinal rebar using tie wire at 300 mm centres along both legs, keeping tie wires off the central sensor body.',
      'Install gauges in diametrically opposite pairs (e.g. North/South & East/West) at each monitoring elevation in piles/D-walls.',
      'Protect cables against tremie pipe and cage lowering abrasion using heavy-duty zip ties and sacrificial conduit.',
      'Log readings before cage lift, after cage seating in bentonite/water, and post-concreting.',
    ],
    checklistItems: [
      { key: 'bar_dia_checked', label: 'Sister bar diameter & length verified' },
      { key: 'tied_both_legs', label: 'Both deformed legs securely tied parallel to main rebar' },
      { key: 'sensor_clear', label: 'Central sensor housing protected from direct impact' },
      { key: 'opposite_pairs', label: 'Opposing pair orientation documented (N/S or E/W)' },
      { key: 'post_lift_check', label: 'Signal verified after cage lowering & prior to pour' },
    ],
    qaNotes: [
      'Because sister bars are bonded along their deformed steel legs, they transfer composite concrete/rebar strain cleanly even during tremie concreting.',
    ],
  },
  surface_mount_vw: {
    id: 'surface_mount_vw',
    label: 'Surface-Mount Bolted / Clamp-On VW',
    shortLabel: 'Surface-Mount VW',
    sensingPrinciple: 'Vibrating Wire',
    typicalApplications:
      'Existing concrete walls, brick/stone masonry arches, cast-iron tunnel segments, rock faces, bridge soffits.',
    mountingMethod:
      'Drill two anchor holes using drill template, epoxy-grout stainless studs, cure epoxy, bolt mounting blocks and VW gauge, then cover with protective channel.',
    defaultGaugeLengthMm: 150,
    defaultGaugeFactor: 3.304,
    defaultBatchFactor: 0.98,
    defaultThermalCoeffGauge: 12.2,
    defaultSubstrate: 'reinforced_concrete',
    rangeDescription: '3,000 με',
    resolutionDescription: '1.0 με',
    typicalModels: 'Geokon 4000 (groutable/bolted), RST VWSG-SM, Sisgeo VK4000-C',
    installationSteps: [
      'Clean substrate of loose plaster/coatings and mark measurement axis (avoid bridging unintended open cracks unless measuring joint movement).',
      'Use the manufacturer drilling jig to drill two holes to specified depth & diameter; blow out dust thoroughly.',
      'Inject structural two-part resin epoxy and insert threaded anchor studs with spacer bar attached; allow full cure.',
      'Install VW gauge tube between end blocks, adjust to mid-range reading, tighten locking screws, and attach plucking coil.',
      'Fit protective metal shroud against vandalism/thermal radiation and record zero reading.',
    ],
    checklistItems: [
      { key: 'holes_cleaned', label: 'Anchor holes drilled with jig & blown dust-free' },
      { key: 'epoxy_cured', label: 'Anchor resin fully cured with alignment bar in place' },
      { key: 'mid_range_zero', label: 'Gauge tensioned to mid-range zero frequency' },
      { key: 'shroud_fitted', label: 'Protective cover / sunshield installed over gauge' },
      { key: 'cable_conduit', label: 'Cable routed in conduit & labelled' },
    ],
    qaNotes: [
      'Exposed surface-mount gauges can experience rapid solar heating; always fit a sunshield/protective cover and log thermistor temperature.',
    ],
  },
  foil_resistance: {
    id: 'foil_resistance',
    label: 'Electrical Resistance Foil Strain Gauge',
    shortLabel: 'Foil Resistance',
    sensingPrinciple: 'Electrical Resistance',
    typicalApplications:
      'Dynamic load testing, steel frames, short-term pile load tests, structural beams, triaxial/lab specimens, bridge girders.',
    mountingMethod:
      'Abraid surface, condition & neutralize, bond foil grid with cyanoacrylate or two-part epoxy adhesive, solder lead wires in Quarter/Half/Full Wheatstone Bridge, apply multi-layer moisture barrier.',
    defaultGaugeLengthMm: 10,
    defaultGaugeFactor: 2.08,
    defaultBatchFactor: 1.0,
    defaultThermalCoeffGauge: 11.8,
    defaultSubstrate: 'structural_steel',
    rangeDescription: '±20,000 to ±50,000 με (2–5% strain)',
    resolutionDescription: '0.5–1.0 με (amplifier dependent)',
    typicalModels: 'HBM LY/XY series, Vishay Micro-Measurements CEA, Tokyo Sokki FLA/PL',
    installationSteps: [
      'Degrease, abrade with 220–400 grit silicon-carbide paper, clean with acidic conditioner, and neutralize surface.',
      'Align foil gauge onto cellophane transfer tape using burnished layout crosshairs.',
      'Apply catalyst/adhesive, press firmly with thumb pressure for 60 seconds, and peel transfer tape back at 180°.',
      'Wire into 3-wire Quarter Bridge (for leadwire compensation), Half Bridge, or Full Bridge with strain-relief bondable terminals.',
      'Verify gauge resistance (120 Ω or 350 Ω ±0.5%) and insulation resistance to ground (>1,000 MΩ), then seal with polyurethane + butyl rubber + aluminum foil tape.',
    ],
    checklistItems: [
      { key: 'surface_neutralized', label: 'Surface degreased, abraded, conditioned & neutralized' },
      { key: 'adhesive_cured', label: 'Gauge bonded bubble-free with alignment verified' },
      { key: 'resistance_verified', label: 'Bridge resistance (120Ω/350Ω) & >1000 MΩ to ground OK' },
      { key: 'three_wire_comp', label: '3-wire lead compensation or Half/Full bridge wired' },
      { key: 'moisture_sealed', label: 'Multi-layer moisture barrier & mechanical protection applied' },
    ],
    qaNotes: [
      'Always use 3-wire connection for Quarter Bridge installations to cancel leadwire resistance temperature drift.',
      'Verify insulation resistance to steel > 1,000 MΩ before sealing — moisture ingress causes rapid zero drift.',
    ],
  },
  fiber_optic_fbg: {
    id: 'fiber_optic_fbg',
    label: 'Fiber Optic (FBG) Strain Gauge',
    shortLabel: 'Fiber Optic (FBG)',
    sensingPrinciple: 'Fiber Optic (FBG)',
    typicalApplications:
      'Electrified rail tunnels (EMI-immune), long-distance multiplexed tunnel rings, bridges, composite piles, explosive/hazardous zones.',
    mountingMethod:
      'Spot-weld, epoxy-bond, or embed packaged FBG sensor along optical fiber chain; splice/connect to optical interrogator with dedicated temperature-compensation FBG.',
    defaultGaugeLengthMm: 100,
    defaultGaugeFactor: 1.2, // ~1.2 pm/ue at 1550 nm
    defaultBatchFactor: 1.0,
    defaultThermalCoeffGauge: 0.55, // silica fiber ~0.55 ppm/C (packaged depends on carrier)
    defaultSubstrate: 'reinforced_concrete',
    rangeDescription: '±2,500 to ±5,000 με',
    resolutionDescription: '0.5–1.0 με',
    typicalModels: 'HBM os3100/os3600, Micron Optics, Smartec SOFO/MuST, Luna FBG',
    installationSteps: [
      'Inspect optical connector end-faces with fiber microscope and clean with lint-free optical swabs.',
      'Mount packaged FBG carrier (spot-weld, bolt, or embed) ensuring minimum fiber bend radius (>30 mm) is never violated.',
      'Pair strain FBG(s) with an unstrained temperature-compensation FBG at the same structural zone.',
      'Connect to optical interrogator, confirm clean Bragg reflection peak (nm) and signal-to-noise ratio (dB).',
      'Record baseline Bragg wavelength λ₀ (nm) and ambient temperature T₀ (°C).',
    ],
    checklistItems: [
      { key: 'connectors_cleaned', label: 'Optical connectors inspected & cleaned' },
      { key: 'bend_radius_ok', label: 'Minimum fiber bend radius (>30 mm) maintained' },
      { key: 'temp_fbg_paired', label: 'Unstrained temperature-compensation FBG paired' },
      { key: 'bragg_peak_verified', label: 'Clean Bragg wavelength λ₀ & dB return verified' },
      { key: 'splice_protected', label: 'Splice tray / armoured conduit secured' },
    ],
    qaNotes: [
      'At 1550 nm, bare silica FBG sensitivity is ~1.2 pm/με and thermal sensitivity is ~10 pm/°C — always pair with a temperature sensor.',
    ],
  },
};

export const STRAIN_GAUGE_TYPE_LIST: StrainGaugeTypeSpec[] = [
  STRAIN_GAUGE_CATALOG.arc_weldable_vw,
  STRAIN_GAUGE_CATALOG.spot_weldable_vw,
  STRAIN_GAUGE_CATALOG.embedment_vw,
  STRAIN_GAUGE_CATALOG.sister_bar_vw,
  STRAIN_GAUGE_CATALOG.surface_mount_vw,
  STRAIN_GAUGE_CATALOG.foil_resistance,
  STRAIN_GAUGE_CATALOG.fiber_optic_fbg,
];

// ============================================================================
// Verified Microstrain, Thermal Correction & Stress Calculation Engine
// ============================================================================

export function hzToDigits(hz: number | null | undefined): number | null {
  if (hz === null || hz === undefined || !Number.isFinite(hz) || hz <= 0) return null;
  return roundPrecision((hz * hz) / 1000, 2);
}

export function digitsToHz(digits: number | null | undefined): number | null {
  if (digits === null || digits === undefined || !Number.isFinite(digits) || digits <= 0)
    return null;
  return roundPrecision(Math.sqrt(digits * 1000), 2);
}

export interface ComputedStrainReading {
  reading: StrainGaugeReading;
  effectiveDigits: number | null;
  apparentMicrostrain: number | null;
  thermalCorrectionMicrostrain: number;
  loadMicrostrain: number | null;
  stressMpa: number | null;
  deltaTempC: number | null;
  status: 'normal' | 'warning' | 'action';
}

export function computeStrainReading(
  gauge: StrainGaugeRecord,
  reading: StrainGaugeReading
): ComputedStrainReading {
  const isVw = STRAIN_GAUGE_CATALOG[gauge.gaugeType].sensingPrinciple === 'Vibrating Wire';
  const isFoil = gauge.gaugeType === 'foil_resistance';
  const isFbg = gauge.gaugeType === 'fiber_optic_fbg';

  const zeroDigits =
    gauge.zeroDigits ??
    (gauge.zeroFrequencyHz ? hzToDigits(gauge.zeroFrequencyHz) : null);

  const effectiveDigits =
    reading.rawDigits ??
    (reading.rawFrequencyHz ? hzToDigits(reading.rawFrequencyHz) : null);

  let apparentMicrostrain: number | null = null;

  if (reading.directMicrostrain !== null && reading.directMicrostrain !== undefined && Number.isFinite(reading.directMicrostrain)) {
    apparentMicrostrain = reading.directMicrostrain;
  } else if (isVw && effectiveDigits !== null && zeroDigits !== null) {
    // Verified Vibrating Wire formula: apparent ue = (R1 - R0) * G * B
    apparentMicrostrain =
      (effectiveDigits - zeroDigits) * gauge.gaugeFactor * gauge.batchFactor;
  } else if (isFoil && reading.rawBridgeMvPerV !== null && reading.rawBridgeMvPerV !== undefined && Number.isFinite(reading.rawBridgeMvPerV)) {
    // Wheatstone bridge output (mV/V) to microstrain:
    // Quarter: ue = (4000 * mV/V) / GF; Half: (2000 * mV/V) / GF; Full: (1000 * mV/V) / GF
    const factor =
      gauge.bridgeConfig === 'full'
        ? 1000
        : gauge.bridgeConfig === 'half'
        ? 2000
        : 4000;
    const gf = gauge.gaugeFactor > 0 ? gauge.gaugeFactor : 2.0;
    apparentMicrostrain = (factor * reading.rawBridgeMvPerV) / gf;
  } else if (
    isFbg &&
    reading.rawWavelengthNm !== null &&
    reading.rawWavelengthNm !== undefined &&
    gauge.zeroWavelengthNm !== null &&
    gauge.zeroWavelengthNm !== undefined
  ) {
    // Delta lambda (pm) = (lambda1 - lambda0) * 1000; ue = delta_pm / sensitivity_pm_per_ue
    const sens = gauge.gaugeFactor > 0 ? gauge.gaugeFactor : 1.2;
    apparentMicrostrain =
      ((reading.rawWavelengthNm - gauge.zeroWavelengthNm) * 1000) / sens;
  }

  const deltaTempC =
    reading.temperatureC !== null &&
    reading.temperatureC !== undefined &&
    gauge.zeroTempC !== null &&
    gauge.zeroTempC !== undefined
      ? roundPrecision(reading.temperatureC - gauge.zeroTempC, 2)
      : null;

  // Verified Thermal Correction (load-induced strain):
  // ue_load = ue_apparent + (T1 - T0) * (alpha_gauge - alpha_substrate)
  const thermalCorrectionMicrostrain =
    deltaTempC !== null
      ? roundPrecision(
          deltaTempC * (gauge.thermalCoeffGauge - gauge.thermalCoeffSubstrate),
          2
        )
      : 0;

  const loadMicrostrain =
    apparentMicrostrain !== null
      ? roundPrecision(apparentMicrostrain + thermalCorrectionMicrostrain, 1)
      : null;

  // Stress (MPa) = E (GPa) * strain (ue) * 1e-3  [since 1 GPa * 1e-6 = 1e-3 MPa]
  const stressMpa =
    loadMicrostrain !== null &&
    gauge.youngsModulusGpa !== null &&
    Number.isFinite(gauge.youngsModulusGpa)
      ? roundPrecision(gauge.youngsModulusGpa * loadMicrostrain * 1e-3, 2)
      : null;

  const absVal = loadMicrostrain !== null ? Math.abs(loadMicrostrain) : 0;
  const act = gauge.actionMicrostrain ?? null;
  const warn = gauge.warningMicrostrain ?? null;
  const status: 'normal' | 'warning' | 'action' =
    act !== null && absVal >= act
      ? 'action'
      : warn !== null && absVal >= warn
      ? 'warning'
      : 'normal';

  return {
    reading,
    effectiveDigits,
    apparentMicrostrain:
      apparentMicrostrain !== null ? roundPrecision(apparentMicrostrain, 1) : null,
    thermalCorrectionMicrostrain,
    loadMicrostrain,
    stressMpa,
    deltaTempC,
    status,
  };
}

export function sortStrainReadingsChronologically(
  readings: StrainGaugeReading[]
): StrainGaugeReading[] {
  return [...readings].sort((a, b) => {
    const ta = new Date(a.timestamp).getTime();
    const tb = new Date(b.timestamp).getTime();
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });
}

// ============================================================================
// Factory & Starter Records
// ============================================================================

export function createDefaultStrainGauge(
  gaugeType: StrainGaugeType = 'arc_weldable_vw',
  gaugeId = 'SG-01'
): StrainGaugeRecord {
  const spec = STRAIN_GAUGE_CATALOG[gaugeType];
  const sub = STRAIN_SUBSTRATE_SPECS[spec.defaultSubstrate];
  const checklist: Record<string, boolean> = {};
  for (const item of spec.checklistItems) {
    checklist[item.key] = false;
  }
  return {
    id: crypto.randomUUID(),
    gaugeId,
    gaugeType,
    manufacturer: spec.typicalModels.split(',')[0].trim(),
    model: spec.shortLabel,
    serialNumber: '',
    structuralElement: '',
    location: '',
    installationDate: toLocalDateTimeInputValue(),
    orientation: 'axial',
    substrateMaterial: spec.defaultSubstrate,
    gaugeLengthMm: spec.defaultGaugeLengthMm,
    rebarDiameterMm: gaugeType === 'sister_bar_vw' ? 16 : null,
    bridgeConfig: gaugeType === 'foil_resistance' ? 'quarter' : undefined,
    resistanceOhms: gaugeType === 'foil_resistance' ? 120 : undefined,
    gaugeFactor: spec.defaultGaugeFactor,
    batchFactor: spec.defaultBatchFactor,
    thermalCoeffGauge: spec.defaultThermalCoeffGauge,
    thermalCoeffSubstrate: sub.alphaPpmPerC,
    youngsModulusGpa: sub.typicalYoungsGpa,
    zeroFrequencyHz: spec.sensingPrinciple === 'Vibrating Wire' ? 850.0 : null,
    zeroDigits: spec.sensingPrinciple === 'Vibrating Wire' ? 722.5 : null,
    zeroWavelengthNm: gaugeType === 'fiber_optic_fbg' ? 1545.2 : null,
    zeroTempC: 15.0,
    nodeSerialNumber: '',
    nodeChannelNumber: 'CH1',
    gatewaySerialNumber: '',
    cableLengthM: 15,
    warningMicrostrain: 400,
    actionMicrostrain: 700,
    installationChecklist: checklist,
    coordinateMode: 'en',
    easting: '',
    northing: '',
    latitude: '',
    longitude: '',
    elevationMaod: null,
    readings: [],
    photos: [],
    drawings: [],
    notes: '',
    updatedAt: new Date().toISOString(),
  };
}

export function createStarterStrainGauges(): StrainGaugeRecord[] {
  const nowIso = new Date().toISOString();
  return [
    {
      ...createDefaultStrainGauge('arc_weldable_vw', 'SG-P1-TOP'),
      id: 'sg-sample-arc-01',
      manufacturer: 'Geokon',
      model: 'Model 4000 Arc-Weldable',
      serialNumber: '2504118',
      structuralElement: 'Prop P1 — Top Flange (610×12.5 CHS)',
      location: 'North Shaft Level 1 Bracing · Ch 0+145',
      installationDate: '2026-11-12T10:30',
      orientation: 'bending_top',
      substrateMaterial: 'structural_steel',
      gaugeLengthMm: 150,
      gaugeFactor: 3.304,
      batchFactor: 0.98,
      thermalCoeffGauge: 12.2,
      thermalCoeffSubstrate: 12.2,
      youngsModulusGpa: 205,
      zeroFrequencyHz: 862.5,
      zeroDigits: 743.91,
      zeroTempC: 11.4,
      nodeSerialNumber: 'LT-VW-2104',
      nodeChannelNumber: 'CH1',
      gatewaySerialNumber: 'GW-SITE-0094',
      cableLengthM: 22,
      warningMicrostrain: 350,
      actionMicrostrain: 600,
      installationChecklist: {
        surface_ground: true,
        spacer_used: true,
        cooled_before_fit: true,
        mid_range_zero: true,
        protective_cover: true,
      },
      easting: '532410.20',
      northing: '181901.55',
      elevationMaod: 44.2,
      notes: 'Paired with SG-P1-BOT on underside of prop to resolve axial compression vs bending.',
      readings: [
        {
          id: 'sgr-1',
          timestamp: '2026-11-12T14:00',
          operator: 'M. Kowalski',
          rawFrequencyHz: 862.5,
          rawDigits: 743.91,
          temperatureC: 11.4,
          notes: 'Baseline prior to prop preload',
        },
        {
          id: 'sgr-2',
          timestamp: '2026-11-19T09:00',
          operator: 'M. Kowalski',
          rawFrequencyHz: 834.2,
          rawDigits: 695.89,
          temperatureC: 9.8,
          notes: 'After hydraulic jack preload & Stage 2 excavation',
        },
        {
          id: 'sgr-3',
          timestamp: '2026-12-01T08:45',
          operator: 'A. Novak',
          rawFrequencyHz: 806.1,
          rawDigits: 649.8,
          temperatureC: 8.5,
          notes: 'Full excavation depth reached; prop in compression (-305 ue / -62.5 MPa)',
        },
      ],
      updatedAt: nowIso,
    },
    {
      ...createDefaultStrainGauge('sister_bar_vw', 'SG-DW04-12M'),
      id: 'sg-sample-sb-02',
      manufacturer: 'RST Instruments',
      model: 'VWSG-SB Sister Bar (16 mm)',
      serialNumber: 'SB-90432',
      structuralElement: 'Diaphragm Wall Panel P04 — Excavation Face (-12.0 m)',
      location: 'West Retaining Wall · Ch 0+122',
      installationDate: '2026-11-05T13:15',
      orientation: 'axial',
      substrateMaterial: 'reinforced_concrete',
      gaugeLengthMm: 150,
      rebarDiameterMm: 16,
      gaugeFactor: 0.391,
      batchFactor: 0.99,
      thermalCoeffGauge: 12.2,
      thermalCoeffSubstrate: 10.4,
      youngsModulusGpa: 32,
      zeroFrequencyHz: 2645.0,
      zeroDigits: 6996.03,
      zeroTempC: 18.2,
      nodeSerialNumber: 'LT-VW-2108',
      nodeChannelNumber: 'CH2',
      gatewaySerialNumber: 'GW-SITE-0094',
      cableLengthM: 28,
      warningMicrostrain: 300,
      actionMicrostrain: 550,
      installationChecklist: {
        bar_dia_checked: true,
        tied_both_legs: true,
        sensor_clear: true,
        opposite_pairs: true,
        post_lift_check: true,
      },
      easting: '532394.50',
      northing: '181891.10',
      elevationMaod: 35.6,
      notes: 'Tied to excavation-face main T32 reinforcement at 12.0 m bgl; thermal expansion mismatch corrected automatically.',
      readings: [
        {
          id: 'sgr-21',
          timestamp: '2026-11-09T08:00',
          operator: 'M. Kowalski',
          rawFrequencyHz: 2645.0,
          rawDigits: 6996.03,
          temperatureC: 18.2,
          notes: 'Post-cure baseline prior to adjacent excavation',
        },
        {
          id: 'sgr-22',
          timestamp: '2026-11-26T10:15',
          operator: 'A. Novak',
          rawFrequencyHz: 2688.5,
          rawDigits: 7228.03,
          temperatureC: 14.5,
          notes: 'Wall bending tension developing on excavation face',
        },
      ],
      updatedAt: nowIso,
    },
  ];
}

/**
 * Rich, isolated example dataset for previewing multi-pile / multi-depth
 * sister bar cages, D-wall panel cages, and steel prop sections without
 * touching real project records.
 */
export function createExampleStrainGaugeShowcase(): StrainGaugeRecord[] {
  const nowIso = new Date().toISOString();
  const baseProp = createStarterStrainGauges()[0];

  const pileBars: Array<{ slotId: string; code: string; label: string; ch: string; zeroHz: number; r1Hz: number; r2Hz: number }> = [
    { slotId: 'bar_n', code: 'N', label: 'North Bar (0°)', ch: 'CH1', zeroHz: 2642.0, r1Hz: 2618.4, r2Hz: 2594.2 },
    { slotId: 'bar_e', code: 'E', label: 'East Bar (90°)', ch: 'CH2', zeroHz: 2658.5, r1Hz: 2645.1, r2Hz: 2630.8 },
    { slotId: 'bar_s', code: 'S', label: 'South Bar (180°)', ch: 'CH3', zeroHz: 2635.0, r1Hz: 2622.6, r2Hz: 2611.9 },
    { slotId: 'bar_w', code: 'W', label: 'West Bar (270°)', ch: 'CH4', zeroHz: 2661.2, r1Hz: 2649.0, r2Hz: 2636.4 },
  ];

  const buildPileRing = (
    depthM: number,
    nodeSerial: string,
    snPrefix: string,
    offsetHz: number
  ): StrainGaugeRecord[] =>
    pileBars.map((b, i) => {
      const zHz = Number((b.zeroHz + offsetHz).toFixed(1));
      const r1Hz = Number((b.r1Hz + offsetHz).toFixed(1));
      const r2Hz = Number((b.r2Hz + offsetHz).toFixed(1));
      return {
        ...createDefaultStrainGauge('sister_bar_vw', `SB-P01-${b.code}-${depthM}m`),
        id: `sg-example-p01-${depthM}-${b.code.toLowerCase()}`,
        manufacturer: 'RST Instruments',
        model: 'VWSG-SB Sister Bar (16 mm)',
        serialNumber: `${snPrefix}${String(i + 1).padStart(2, '0')}`,
        structuralElement: 'Pile P-01',
        location: `${b.label} @ ${depthM} m`,
        installationDate: '2026-11-10T09:30',
        orientation: 'axial',
        substrateMaterial: 'reinforced_concrete',
        gaugeLengthMm: 150,
        rebarDiameterMm: 16,
        gaugeFactor: 0.391,
        batchFactor: 0.99,
        thermalCoeffGauge: 12.2,
        thermalCoeffSubstrate: 10.4,
        youngsModulusGpa: 32,
        zeroFrequencyHz: zHz,
        zeroDigits: hzToDigits(zHz),
        zeroTempC: 16.5,
        nodeSerialNumber: nodeSerial,
        nodeChannelNumber: b.ch,
        gatewaySerialNumber: 'GW-DEMO-01',
        cableLengthM: 18 + depthM,
        warningMicrostrain: 350,
        actionMicrostrain: 600,
        installationChecklist: {
          bar_dia_checked: true,
          tied_both_legs: true,
          sensor_clear: true,
          opposite_pairs: true,
          post_lift_check: true,
        },
        sketchPlacement: {
          sketchKind: 'pile_cage_profile',
          slotId: b.slotId,
          slotLabel: b.label,
          depthOrStationM: depthM,
          cageDepthOrLengthM: 20,
          cageDiameterOrWidthMm: 1000,
        },
        notes: `Example sister bar at ${depthM}.0 m bgl on Pile P-01 (${b.label}).`,
        readings: [
          {
            id: `ex-r0-${depthM}-${i}`,
            timestamp: '2026-11-14T08:30',
            operator: 'Demo User',
            rawFrequencyHz: zHz,
            rawDigits: hzToDigits(zHz),
            temperatureC: 16.5,
            notes: 'Post-cure baseline reading',
          },
          {
            id: `ex-r1-${depthM}-${i}`,
            timestamp: '2026-11-24T10:00',
            operator: 'Demo User',
            rawFrequencyHz: r1Hz,
            rawDigits: hzToDigits(r1Hz),
            temperatureC: 14.2,
            notes: 'Stage 1 excavation',
          },
          {
            id: `ex-r2-${depthM}-${i}`,
            timestamp: '2026-12-08T09:15',
            operator: 'Demo User',
            rawFrequencyHz: r2Hz,
            rawDigits: hzToDigits(r2Hz),
            temperatureC: 12.8,
            notes: 'Stage 2 excavation',
          },
        ],
        updatedAt: nowIso,
      };
    });

  const dwallSlots: Array<{ slotId: string; code: string; label: string; ch: string; zeroHz: number; r1Hz: number }> = [
    { slotId: 'exc_l', code: 'EXCL', label: 'Excavation Face — Left', ch: 'CH1', zeroHz: 2648.0, r1Hz: 2682.4 },
    { slotId: 'exc_r', code: 'EXCR', label: 'Excavation Face — Right', ch: 'CH2', zeroHz: 2652.0, r1Hz: 2685.1 },
    { slotId: 'ret_l', code: 'RETL', label: 'Retained Face — Left', ch: 'CH3', zeroHz: 2641.5, r1Hz: 2608.2 },
    { slotId: 'ret_r', code: 'RETR', label: 'Retained Face — Right', ch: 'CH4', zeroHz: 2644.0, r1Hz: 2612.8 },
  ];

  const dwallGauges: StrainGaugeRecord[] = dwallSlots.map((s, i) => ({
    ...createDefaultStrainGauge('sister_bar_vw', `SB-DW1-${s.code}-8m`),
    id: `sg-example-dw1-${s.code.toLowerCase()}`,
    manufacturer: 'Geokon',
    model: 'Model 4911 Rebar Strain Meter',
    serialNumber: `DW80${i + 1}`,
    structuralElement: 'D-Wall Panel W-01',
    location: `${s.label} @ 8 m`,
    installationDate: '2026-11-08T11:00',
    orientation: 'axial',
    substrateMaterial: 'reinforced_concrete',
    gaugeLengthMm: 150,
    rebarDiameterMm: 20,
    gaugeFactor: 0.391,
    batchFactor: 0.99,
    thermalCoeffGauge: 12.2,
    thermalCoeffSubstrate: 10.4,
    youngsModulusGpa: 32,
    zeroFrequencyHz: s.zeroHz,
    zeroDigits: hzToDigits(s.zeroHz),
    zeroTempC: 17.5,
    nodeSerialNumber: 'WV-NODE-410',
    nodeChannelNumber: s.ch,
    gatewaySerialNumber: 'GW-DEMO-01',
    cableLengthM: 26,
    warningMicrostrain: 300,
    actionMicrostrain: 550,
    installationChecklist: {
      bar_dia_checked: true,
      tied_both_legs: true,
      sensor_clear: true,
      opposite_pairs: true,
      post_lift_check: true,
    },
    sketchPlacement: {
      sketchKind: 'dwall_cage_profile',
      slotId: s.slotId,
      slotLabel: s.label,
      depthOrStationM: 8,
      cageDepthOrLengthM: 18,
      cageDiameterOrWidthMm: 2800,
    },
    notes: 'Example D-wall panel cage sister bar at 8.0 m bgl.',
    readings: [
      {
        id: `ex-dw-r0-${i}`,
        timestamp: '2026-11-12T08:00',
        operator: 'Demo User',
        rawFrequencyHz: s.zeroHz,
        rawDigits: hzToDigits(s.zeroHz),
        temperatureC: 17.5,
        notes: 'Baseline post-cure',
      },
      {
        id: `ex-dw-r1-${i}`,
        timestamp: '2026-12-03T10:30',
        operator: 'Demo User',
        rawFrequencyHz: s.r1Hz,
        rawDigits: hzToDigits(s.r1Hz),
        temperatureC: 14.9,
        notes: 'Bending developing across panel',
      },
    ],
    updatedAt: nowIso,
  }));

  const propTop: StrainGaugeRecord = {
    ...baseProp,
    id: 'sg-example-prop-top',
    structuralElement: 'Prop P1',
    location: 'Top Flange — Center',
    sketchPlacement: {
      sketchKind: 'steel_prop_section',
      slotId: 'tf_c',
      slotLabel: 'Top Flange — Center',
      depthOrStationM: 2.0,
    },
  };

  return [
    ...buildPileRing(3, 'WV-NODE-401', 'SB30', 0),
    ...buildPileRing(6, 'WV-NODE-402', 'SB60', 12.5),
    ...dwallGauges,
    propTop,
  ];
}
