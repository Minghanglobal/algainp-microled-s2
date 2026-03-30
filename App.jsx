import { useState, useMemo, useCallback, useEffect, useRef } from "react";

// ─── Physics Engine ───────────────────────────────────────────────────────────
const PHYSICS = {
  // Bandgap: Eg(x) = 1.91 + 0.61x (direct), crossover at x≈0.53
  bandgapDirect: (x) => 1.91 + 0.61 * x,
  bandgapIndirect: (x) => 2.26 + 0.09 * x,
  bandgap: (x) => Math.min(1.91 + 0.61 * x, 2.26 + 0.09 * x),
  // Wavelength from bandgap
  wavelengthFromEg: (Eg) => 1239.8 / Eg,
  // QW confinement energy (infinite well approx, meV)
  confinementE: (Lw_nm, meff) => {
    const Lw = Lw_nm * 1e-9;
    const hbar = 1.0546e-34;
    const m0 = 9.109e-31;
    const eV = 1.602e-19;
    return ((Math.PI * hbar) ** 2 / (2 * meff * m0 * Lw ** 2)) / eV * 1000;
  },
  // Band offsets: ΔEc ≈ 0.7 ΔEg
  bandOffsets: (xWell, xBarrier) => {
    const dEg = PHYSICS.bandgap(xBarrier) - PHYSICS.bandgap(xWell);
    return { dEc: 0.7 * dEg, dEv: 0.3 * dEg, dEg };
  },
  // Surface recombination: effective A coefficient
  effectiveA: (A_bulk, SRV, chipSize_um) => {
    const P = 4 * chipSize_um; // perimeter
    const Area = chipSize_um ** 2;
    return A_bulk + SRV * 1e2 * (P / Area) / (chipSize_um * 1e-4);
  },
  // ABC+Leakage IQE model
  iqeVsJ: (params) => {
    const { A, B, C, leakageFactor, chipSize, SRV, nQW, wellWidth } = params;
    const d = nQW * wellWidth * 1e-7; // active region thickness in cm
    const q = 1.602e-19;
    const points = [];
    for (let logJ = -2; logJ <= 3.5; logJ += 0.05) {
      const J = Math.pow(10, logJ); // A/cm²
      const n = Math.sqrt(J / (q * d * B)); // carrier density approx
      const Aeff = A + SRV * 4 / (chipSize * 1e-4); // size-dependent SRH
      const Rrad = B * n * n;
      const Rsrh = Aeff * n;
      const Rauger = C * n * n * n;
      const Rleak = leakageFactor * n * Math.exp(-0.2 / 0.026); // thermal leakage
      const Rtotal = Rrad + Rsrh + Rauger + Rleak;
      const iqe = Math.min(Rrad / Rtotal, 1.0);
      points.push({ J, iqe: iqe * 100, logJ });
    }
    return points;
  },
  // Size-dependent peak IQE
  peakIqeVsSize: (params) => {
    const sizes = [1, 2, 3, 4, 5, 7, 10, 15, 20, 30, 50, 75, 100];
    return sizes.map(s => {
      const data = PHYSICS.iqeVsJ({ ...params, chipSize: s });
      const peak = Math.max(...data.map(d => d.iqe));
      return { size: s, peakIqe: peak };
    });
  }
};

// ─── Color utilities ──────────────────────────────────────────────────────────
const wavelengthToColor = (nm) => {
  if (nm < 540) return "#8BC34A";
  if (nm < 580) return "#FFD600";
  if (nm < 600) return "#FF9800";
  if (nm < 630) return "#F44336";
  return "#B71C1C";
};

// ─── SVG Band Diagram Component ──────────────────────────────────────────────
function BandDiagram({ layers, wellWidth, nQW, barrierAl, wellAl, cladAl }) {
  const W = 520, H = 260, pad = { t: 25, b: 30, l: 50, r: 20 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;

  // Build band profile
  const segments = useMemo(() => {
    const segs = [];
    const addSeg = (x0, x1, ecTop, evBot) => {
      segs.push({ x0, x1, ecTop, evBot });
    };

    // Energy scale: 0 = valence band of GaInP, up = conduction band
    const EgWell = PHYSICS.bandgap(wellAl);
    const EgBarrier = PHYSICS.bandgap(barrierAl);
    const EgClad = PHYSICS.bandgap(cladAl);
    const { dEc: dEc_cb, dEv: dEv_cb } = PHYSICS.bandOffsets(wellAl, barrierAl);
    const { dEc: dEc_cc, dEv: dEv_cc } = PHYSICS.bandOffsets(wellAl, cladAl);

    // Reference: well Ev = 0, well Ec = EgWell
    const wellEv = 0;
    const wellEc = EgWell;
    const barrierEv = wellEv - dEv_cb;
    const barrierEc = wellEc + dEc_cb;
    const cladEv = wellEv - dEv_cc;
    const cladEc = wellEc + dEc_cc;

    let x = 0;
    const totalWidth = 100;
    const cladWidth = 20;
    const spacerWidth = 8;
    const qwRegionWidth = totalWidth - 2 * cladWidth - 2 * spacerWidth;
    const singleWellW = qwRegionWidth / (nQW * 2 + 1);

    // n-cladding
    addSeg(x, x + cladWidth, cladEc, cladEv);
    x += cladWidth;
    // spacer (same as barrier)
    addSeg(x, x + spacerWidth, barrierEc, barrierEv);
    x += spacerWidth;
    // MQW
    for (let i = 0; i < nQW; i++) {
      // barrier
      if (i > 0) {
        addSeg(x, x + singleWellW, barrierEc, barrierEv);
        x += singleWellW;
      }
      // well
      addSeg(x, x + singleWellW, wellEc, wellEv);
      x += singleWellW;
    }
    // final barrier
    addSeg(x, x + singleWellW, barrierEc, barrierEv);
    x += singleWellW;
    // spacer
    const remaining = totalWidth - cladWidth - x;
    addSeg(x, x + (remaining > spacerWidth ? spacerWidth : remaining), barrierEc, barrierEv);
    x += spacerWidth;
    // p-cladding
    addSeg(x, totalWidth, cladEc, cladEv);

    return segs;
  }, [wellAl, barrierAl, cladAl, nQW]);

  // Find energy range
  const allEc = segments.map(s => s.ecTop);
  const allEv = segments.map(s => s.evBot);
  const eMax = Math.max(...allEc) + 0.15;
  const eMin = Math.min(...allEv) - 0.15;

  const xScale = (v) => pad.l + (v / 100) * plotW;
  const yScale = (e) => pad.t + plotH - ((e - eMin) / (eMax - eMin)) * plotH;

  // Build path strings
  const ecPath = segments.map((s, i) => {
    const x0 = xScale(s.x0), x1 = xScale(s.x1), y = yScale(s.ecTop);
    return `${i === 0 ? "M" : "L"}${x0},${y} L${x1},${y}`;
  }).join(" ");

  const evPath = segments.map((s, i) => {
    const x0 = xScale(s.x0), x1 = xScale(s.x1), y = yScale(s.evBot);
    return `${i === 0 ? "M" : "L"}${x0},${y} L${x1},${y}`;
  }).join(" ");

  // QW confinement levels
  const EgWell = PHYSICS.bandgap(wellAl);
  const e1 = PHYSICS.confinementE(wellWidth, 0.088) / 1000; // eV
  const hh1 = PHYSICS.confinementE(wellWidth, 0.7) / 1000;
  const transitionE = EgWell + e1 + hh1;
  const emissionWl = PHYSICS.wavelengthFromEg(transitionE);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ maxHeight: 260 }}>
      <defs>
        <linearGradient id="ecGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.04" />
        </linearGradient>
        <linearGradient id="evGrad" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stopColor="#f87171" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#f87171" stopOpacity="0.04" />
        </linearGradient>
      </defs>
      {/* Grid */}
      {[0, 0.5, 1.0, 1.5, 2.0, 2.5].filter(e => e >= eMin && e <= eMax).map(e => (
        <g key={e}>
          <line x1={pad.l} y1={yScale(e)} x2={W - pad.r} y2={yScale(e)} stroke="#334155" strokeWidth="0.5" strokeDasharray="3,3" />
          <text x={pad.l - 5} y={yScale(e) + 3} textAnchor="end" fill="#94a3b8" fontSize="9" fontFamily="'JetBrains Mono', monospace">{e.toFixed(1)}</text>
        </g>
      ))}
      {/* Axis labels */}
      <text x={pad.l - 5} y={pad.t - 8} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="'JetBrains Mono', monospace">Energy (eV)</text>

      {/* Band paths */}
      <path d={ecPath} fill="none" stroke="#60a5fa" strokeWidth="2" />
      <path d={evPath} fill="none" stroke="#f87171" strokeWidth="2" />

      {/* Labels */}
      <text x={xScale(3)} y={yScale(PHYSICS.bandgap(cladAl)) - 8} fill="#60a5fa" fontSize="8" fontWeight="600" fontFamily="'JetBrains Mono', monospace">Ec</text>
      <text x={xScale(3)} y={yScale(-PHYSICS.bandOffsets(wellAl, cladAl).dEv) + 12} fill="#f87171" fontSize="8" fontWeight="600" fontFamily="'JetBrains Mono', monospace">Ev</text>

      {/* Region labels */}
      <text x={xScale(10)} y={H - 5} textAnchor="middle" fill="#94a3b8" fontSize="7" fontFamily="'JetBrains Mono', monospace">n-Clad</text>
      <text x={xScale(50)} y={H - 5} textAnchor="middle" fill="#fbbf24" fontSize="7" fontWeight="600" fontFamily="'JetBrains Mono', monospace">MQW Active</text>
      <text x={xScale(90)} y={H - 5} textAnchor="middle" fill="#94a3b8" fontSize="7" fontFamily="'JetBrains Mono', monospace">p-Clad</text>

      {/* Emission annotation */}
      <rect x={W - pad.r - 130} y={pad.t + 2} width={125} height={36} rx="4" fill="#0f172a" stroke="#334155" strokeWidth="0.5" />
      <circle cx={W - pad.r - 118} cy={pad.t + 14} r="4" fill={wavelengthToColor(emissionWl)} />
      <text x={W - pad.r - 110} y={pad.t + 17} fill="#e2e8f0" fontSize="9" fontWeight="600" fontFamily="'JetBrains Mono', monospace">λ = {emissionWl.toFixed(1)} nm</text>
      <text x={W - pad.r - 118} y={pad.t + 31} fill="#94a3b8" fontSize="8" fontFamily="'JetBrains Mono', monospace">E₁-HH₁ = {(transitionE * 1000).toFixed(0)} meV</text>
    </svg>
  );
}

// ─── Chart Component ──────────────────────────────────────────────────────────
function MiniChart({ data, xKey, yKey, xLabel, yLabel, logX, color, highlight, width = 260, height = 180 }) {
  const pad = { t: 20, b: 30, l: 45, r: 15 };
  const pW = width - pad.l - pad.r;
  const pH = height - pad.t - pad.b;

  const xVals = data.map(d => d[xKey]);
  const yVals = data.map(d => d[yKey]);

  const xMin = logX ? Math.log10(Math.max(0.01, Math.min(...xVals))) : Math.min(...xVals);
  const xMax = logX ? Math.log10(Math.max(...xVals)) : Math.max(...xVals);
  const yMin = 0;
  const yMax = Math.ceil(Math.max(...yVals) / 10) * 10 || 100;

  const sx = (v) => pad.l + ((logX ? Math.log10(Math.max(0.01, v)) : v) - xMin) / (xMax - xMin) * pW;
  const sy = (v) => pad.t + pH - ((v - yMin) / (yMax - yMin)) * pH;

  const pathD = data.map((d, i) => `${i === 0 ? "M" : "L"}${sx(d[xKey]).toFixed(1)},${sy(d[yKey]).toFixed(1)}`).join(" ");
  const areaD = pathD + ` L${sx(data[data.length - 1][xKey]).toFixed(1)},${sy(0).toFixed(1)} L${sx(data[0][xKey]).toFixed(1)},${sy(0).toFixed(1)} Z`;

  // Peak point
  const peakIdx = yVals.indexOf(Math.max(...yVals));
  const peakD = data[peakIdx];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full">
      <defs>
        <linearGradient id={`area-${color}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {/* Y grid */}
      {[0, 25, 50, 75, 100].filter(v => v <= yMax).map(v => (
        <g key={v}>
          <line x1={pad.l} y1={sy(v)} x2={width - pad.r} y2={sy(v)} stroke="#1e293b" strokeWidth="0.5" />
          <text x={pad.l - 4} y={sy(v) + 3} textAnchor="end" fill="#64748b" fontSize="8" fontFamily="'JetBrains Mono', monospace">{v}</text>
        </g>
      ))}
      {/* X axis ticks */}
      {logX ? [-2, -1, 0, 1, 2, 3].filter(v => v >= xMin && v <= xMax).map(v => (
        <g key={v}>
          <line x1={sx(Math.pow(10, v))} y1={pad.t} x2={sx(Math.pow(10, v))} y2={pad.t + pH} stroke="#1e293b" strokeWidth="0.5" />
          <text x={sx(Math.pow(10, v))} y={height - 8} textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="'JetBrains Mono', monospace">10^{v}</text>
        </g>
      )) : [1, 5, 10, 20, 50, 100].filter(v => v >= Math.min(...xVals) && v <= Math.max(...xVals)).map(v => (
        <g key={v}>
          <text x={sx(v)} y={height - 8} textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="'JetBrains Mono', monospace">{v}</text>
        </g>
      ))}
      {/* Labels */}
      <text x={pad.l} y={10} fill="#94a3b8" fontSize="8" fontFamily="'JetBrains Mono', monospace">{yLabel}</text>
      <text x={width - pad.r} y={height - 2} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="'JetBrains Mono', monospace">{xLabel}</text>
      {/* Area + line */}
      <path d={areaD} fill={`url(#area-${color})`} />
      <path d={pathD} fill="none" stroke={color} strokeWidth="1.8" />
      {/* Peak marker */}
      {peakD && (
        <>
          <circle cx={sx(peakD[xKey])} cy={sy(peakD[yKey])} r="3.5" fill={color} stroke="#0f172a" strokeWidth="1.5" />
          <text x={sx(peakD[xKey]) + 6} y={sy(peakD[yKey]) - 6} fill={color} fontSize="9" fontWeight="700" fontFamily="'JetBrains Mono', monospace">
            {peakD[yKey].toFixed(1)}%
          </text>
        </>
      )}
      {/* Highlight comparison */}
      {highlight && (
        <>
          <path d={highlight.data.map((d, i) => `${i === 0 ? "M" : "L"}${sx(d[xKey]).toFixed(1)},${sy(d[yKey]).toFixed(1)}`).join(" ")} fill="none" stroke={highlight.color} strokeWidth="1.2" strokeDasharray="4,3" />
        </>
      )}
    </svg>
  );
}

// ─── Slider Component ─────────────────────────────────────────────────────────
function Param({ label, value, onChange, min, max, step, unit, sublabel }) {
  return (
    <div className="mb-3">
      <div className="flex justify-between items-baseline mb-1">
        <span className="text-xs font-medium" style={{ color: "#cbd5e1", fontFamily: "'JetBrains Mono', monospace" }}>{label}</span>
        <span className="text-xs font-bold" style={{ color: "#fbbf24", fontFamily: "'JetBrains Mono', monospace" }}>{typeof value === 'number' ? (step < 0.1 ? value.toFixed(2) : step < 1 ? value.toFixed(1) : value) : value}{unit}</span>
      </div>
      {sublabel && <div className="text-xs mb-1" style={{ color: "#64748b", fontFamily: "'JetBrains Mono', monospace", fontSize: 9 }}>{sublabel}</div>}
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
        className="w-full h-1 rounded-full appearance-none cursor-pointer"
        style={{ background: `linear-gradient(to right, #fbbf24 0%, #fbbf24 ${(value - min) / (max - min) * 100}%, #1e293b ${(value - min) / (max - min) * 100}%, #1e293b 100%)`, accentColor: "#fbbf24" }}
      />
    </div>
  );
}

// ─── Layer Table ──────────────────────────────────────────────────────────────
function LayerStack({ params }) {
  const { nQW, wellWidth, barrierWidth, wellAl, barrierAl, cladAl, nDoping, pDoping, spacerThick, windowAl } = params;
  const layers = [
    { name: "p-GaP Window", comp: "GaP", thick: "2.0 µm", doping: `C: 3×10¹⁹`, role: "Transparent current spreading", color: "#7c3aed" },
    { name: "p-Cladding/EBL", comp: `Al₀.₅In₀.₅P`, thick: "300 nm", doping: `Mg: ${pDoping.toFixed(0)}×10¹⁸`, role: "Electron blocking", color: "#dc2626" },
    { name: "Spacer", comp: `(Al${barrierAl.toFixed(1)}Ga)InP`, thick: `${spacerThick} nm`, doping: "undoped", role: "Dopant diffusion barrier", color: "#475569" },
    { name: `MQW ×${nQW}`, comp: `GaInP / (Al${barrierAl.toFixed(1)}Ga)InP`, thick: `${wellWidth}/${barrierWidth} nm`, doping: "undoped", role: "Active region", color: "#fbbf24" },
    { name: "Spacer", comp: `(Al${barrierAl.toFixed(1)}Ga)InP`, thick: `${spacerThick} nm`, doping: "undoped", role: "Dopant diffusion barrier", color: "#475569" },
    { name: "n-Cladding", comp: `Al₀.₅In₀.₅P`, thick: "400 nm", doping: `Si: ${nDoping.toFixed(0)}×10¹⁸`, role: "Carrier confinement", color: "#2563eb" },
    { name: "n-Window", comp: `(Al${windowAl.toFixed(1)}Ga)InP`, thick: "2.5 µm", doping: "Si: 4×10¹⁸", role: "Current spreading + LEE", color: "#0891b2" },
    { name: "n-GaAs Buffer", comp: "GaAs", thick: "200 nm", doping: "Si: 2×10¹⁸", role: "Surface preparation", color: "#334155" },
    { name: "Substrate", comp: "n-GaAs (6° miscut)", thick: "350 µm", doping: "Si: 2×10¹⁸", role: "Ordering suppression", color: "#1e293b" },
  ];

  return (
    <div className="space-y-0.5">
      {layers.map((l, i) => (
        <div key={i} className="flex items-center gap-2 px-2 py-1 rounded" style={{ background: `${l.color}15`, borderLeft: `3px solid ${l.color}` }}>
          <div className="flex-1 min-w-0">
            <div className="text-xs font-semibold truncate" style={{ color: "#e2e8f0", fontFamily: "'JetBrains Mono', monospace", fontSize: 10 }}>{l.name}</div>
            <div className="text-xs truncate" style={{ color: "#64748b", fontFamily: "'JetBrains Mono', monospace", fontSize: 9 }}>{l.comp}</div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-xs" style={{ color: "#94a3b8", fontFamily: "'JetBrains Mono', monospace", fontSize: 9 }}>{l.thick}</div>
            <div className="text-xs" style={{ color: "#64748b", fontFamily: "'JetBrains Mono', monospace", fontSize: 9 }}>{l.doping}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Metric Card ──────────────────────────────────────────────────────────────
function Metric({ label, value, unit, color = "#fbbf24", sub }) {
  return (
    <div className="text-center px-2 py-2 rounded-lg" style={{ background: "#0f172a", border: "1px solid #1e293b" }}>
      <div className="text-xs mb-0.5" style={{ color: "#64748b", fontFamily: "'JetBrains Mono', monospace", fontSize: 9 }}>{label}</div>
      <div className="text-lg font-black" style={{ color, fontFamily: "'JetBrains Mono', monospace" }}>{value}<span className="text-xs font-normal ml-0.5" style={{ color: "#94a3b8" }}>{unit}</span></div>
      {sub && <div className="text-xs" style={{ color: "#475569", fontFamily: "'JetBrains Mono', monospace", fontSize: 8 }}>{sub}</div>}
    </div>
  );
}

// ─── Presets ──────────────────────────────────────────────────────────────────
const PRESETS = {
  baseline: { nQW: 5, wellWidth: 8, barrierWidth: 10, wellAl: 0, barrierAl: 0.3, cladAl: 0.5, chipSize: 5, SRV: 60000, nDoping: 2, pDoping: 1, spacerThick: 30, windowAl: 0.3, passivation: "none" },
  optimized: { nQW: 3, wellWidth: 6, barrierWidth: 8, wellAl: 0, barrierAl: 0.45, cladAl: 0.5, chipSize: 5, SRV: 8000, nDoping: 2, pDoping: 3, spacerThick: 50, windowAl: 0.6, passivation: "hfo2_ald" },
  aggressive: { nQW: 2, wellWidth: 5, barrierWidth: 6, wellAl: 0, barrierAl: 0.5, cladAl: 0.5, chipSize: 3, SRV: 3000, nDoping: 2, pDoping: 3, spacerThick: 50, windowAl: 0.6, passivation: "combined" },
};

const PASSIVATION_SRV = {
  none: 60000,
  sio2: 35000,
  hfo2_ald: 8000,
  combined: 3000,
};

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function AlGaInPSimulator() {
  const [params, setParams] = useState(PRESETS.optimized);
  const [showComparison, setShowComparison] = useState(true);
  const [activeTab, setActiveTab] = useState("design");

  const set = useCallback((key, val) => {
    setParams(p => {
      const next = { ...p, [key]: val };
      if (key === "passivation") next.SRV = PASSIVATION_SRV[val];
      return next;
    });
  }, []);

  // Physics calculations
  const EgWell = PHYSICS.bandgap(params.wellAl);
  const e1 = PHYSICS.confinementE(params.wellWidth, 0.088) / 1000;
  const hh1 = PHYSICS.confinementE(params.wellWidth, 0.7) / 1000;
  const transitionE = EgWell + e1 + hh1;
  const emissionWl = PHYSICS.wavelengthFromEg(transitionE);
  const { dEc, dEv, dEg } = PHYSICS.bandOffsets(params.wellAl, params.barrierAl);
  const { dEc: dEcClad } = PHYSICS.bandOffsets(params.wellAl, params.cladAl);

  // ABC model parameters
  const abcParams = {
    A: 5e7, B: 1e-10, C: 1e-29,
    leakageFactor: 2e5 * Math.exp(-dEcClad / 0.052), // thermal leakage scales with barrier
    chipSize: params.chipSize,
    SRV: params.SRV,
    nQW: params.nQW,
    wellWidth: params.wellWidth,
  };

  const iqeData = useMemo(() => PHYSICS.iqeVsJ(abcParams), [JSON.stringify(abcParams)]);
  const sizeData = useMemo(() => PHYSICS.peakIqeVsSize(abcParams), [JSON.stringify(abcParams)]);

  // Baseline comparison
  const baselineAbc = {
    A: 5e7, B: 1e-10, C: 1e-29,
    leakageFactor: 2e5 * Math.exp(-PHYSICS.bandOffsets(0, 0.5).dEc / 0.052),
    chipSize: PRESETS.baseline.chipSize,
    SRV: PRESETS.baseline.SRV,
    nQW: PRESETS.baseline.nQW,
    wellWidth: PRESETS.baseline.wellWidth,
  };
  const baselineIqe = useMemo(() => PHYSICS.iqeVsJ(baselineAbc), []);
  const baselineSize = useMemo(() => PHYSICS.peakIqeVsSize(baselineAbc), []);

  const peakIqe = Math.max(...iqeData.map(d => d.iqe));
  const peakJ = iqeData.find(d => d.iqe === peakIqe)?.J || 0;
  const iqeAt1 = iqeData.reduce((best, d) => Math.abs(d.J - 1) < Math.abs(best.J - 1) ? d : best, iqeData[0]).iqe;
  const baselinePeak = Math.max(...baselineIqe.map(d => d.iqe));
  const improvement = ((peakIqe - baselinePeak) / baselinePeak * 100).toFixed(0);

  const tabStyle = (t) => ({
    padding: "6px 12px",
    fontSize: 11,
    fontWeight: activeTab === t ? 700 : 500,
    color: activeTab === t ? "#fbbf24" : "#64748b",
    background: activeTab === t ? "#fbbf2415" : "transparent",
    border: "none",
    borderBottom: activeTab === t ? "2px solid #fbbf24" : "2px solid transparent",
    cursor: "pointer",
    fontFamily: "'JetBrains Mono', monospace",
    transition: "all 0.2s",
  });

  return (
    <div style={{ background: "#020617", color: "#e2e8f0", minHeight: "100vh", fontFamily: "'JetBrains Mono', monospace" }}>
      {/* Header */}
      <div style={{ background: "linear-gradient(135deg, #0f172a 0%, #020617 100%)", borderBottom: "1px solid #1e293b", padding: "16px 20px" }}>
        <div className="flex items-center gap-3 mb-2">
          <div style={{ width: 10, height: 10, borderRadius: "50%", background: wavelengthToColor(emissionWl), boxShadow: `0 0 12px ${wavelengthToColor(emissionWl)}80` }} />
          <h1 style={{ fontSize: 16, fontWeight: 800, color: "#f8fafc", letterSpacing: "-0.02em" }}>AlGaInP/GaAs MicroLED Epitaxy Designer</h1>
        </div>
        <p style={{ fontSize: 10, color: "#64748b", marginLeft: 22 }}>Bandgap structure optimization for sub-5µm red microLEDs · IQE + droop simulation</p>
      </div>

      {/* Metrics Bar */}
      <div className="grid grid-cols-5 gap-2 p-3" style={{ background: "#0a0f1a", borderBottom: "1px solid #1e293b" }}>
        <Metric label="Peak IQE" value={peakIqe.toFixed(1)} unit="%" color="#34d399" sub={`+${improvement}% vs baseline`} />
        <Metric label="Emission λ" value={emissionWl.toFixed(0)} unit="nm" color={wavelengthToColor(emissionWl)} sub={`${transitionE.toFixed(3)} eV`} />
        <Metric label="ΔEc (clad)" value={(dEcClad * 1000).toFixed(0)} unit="meV" color="#60a5fa" sub="electron barrier" />
        <Metric label="IQE @1A/cm²" value={iqeAt1.toFixed(1)} unit="%" color="#a78bfa" sub="display regime" />
        <Metric label="Chip Size" value={params.chipSize} unit="µm" color="#fb923c" sub={`P/A=${(4/params.chipSize).toFixed(1)} µm⁻¹`} />
      </div>

      <div className="flex" style={{ minHeight: "calc(100vh - 160px)" }}>
        {/* Left Panel: Controls */}
        <div className="shrink-0" style={{ width: 280, borderRight: "1px solid #1e293b", background: "#0a0f1a", overflowY: "auto", maxHeight: "calc(100vh - 160px)" }}>
          {/* Presets */}
          <div className="p-3 border-b" style={{ borderColor: "#1e293b" }}>
            <div className="text-xs font-bold mb-2" style={{ color: "#94a3b8", fontSize: 9, letterSpacing: "0.1em" }}>DESIGN PRESETS</div>
            <div className="flex gap-1.5">
              {[["baseline", "Baseline"], ["optimized", "Optimized"], ["aggressive", "Aggressive"]].map(([k, label]) => (
                <button key={k} onClick={() => setParams(PRESETS[k])}
                  className="flex-1 py-1.5 px-2 rounded text-xs font-semibold transition-all"
                  style={{
                    background: JSON.stringify(params) === JSON.stringify(PRESETS[k]) ? "#fbbf2420" : "#1e293b",
                    color: JSON.stringify(params) === JSON.stringify(PRESETS[k]) ? "#fbbf24" : "#94a3b8",
                    border: `1px solid ${JSON.stringify(params) === JSON.stringify(PRESETS[k]) ? "#fbbf2440" : "#334155"}`,
                    fontSize: 9, fontFamily: "'JetBrains Mono', monospace", cursor: "pointer"
                  }}>{label}</button>
              ))}
            </div>
          </div>

          {/* QW Parameters */}
          <div className="p-3 border-b" style={{ borderColor: "#1e293b" }}>
            <div className="text-xs font-bold mb-2" style={{ color: "#fbbf24", fontSize: 9, letterSpacing: "0.1em" }}>QUANTUM WELL DESIGN</div>
            <Param label="Number of QWs" value={params.nQW} onChange={v => set("nQW", v)} min={1} max={10} step={1} unit="" sublabel="3 QW optimal for uniform injection" />
            <Param label="Well Width" value={params.wellWidth} onChange={v => set("wellWidth", v)} min={3} max={15} step={1} unit=" nm" sublabel="Affects confinement + wavelength" />
            <Param label="Barrier Width" value={params.barrierWidth} onChange={v => set("barrierWidth", v)} min={4} max={20} step={1} unit=" nm" />
            <Param label="Barrier Al fraction" value={params.barrierAl} onChange={v => set("barrierAl", v)} min={0.1} max={0.52} step={0.01} unit="" sublabel="Higher = deeper well, max ~0.53 (Γ-X cross)" />
          </div>

          {/* Cladding + Electrical */}
          <div className="p-3 border-b" style={{ borderColor: "#1e293b" }}>
            <div className="text-xs font-bold mb-2" style={{ color: "#60a5fa", fontSize: 9, letterSpacing: "0.1em" }}>CLADDING & ELECTRICAL</div>
            <Param label="p-Doping (×10¹⁸ cm⁻³)" value={params.pDoping} onChange={v => set("pDoping", v)} min={0.5} max={5} step={0.5} unit="" sublabel="Higher reduces electron overflow" />
            <Param label="Spacer thickness" value={params.spacerThick} onChange={v => set("spacerThick", v)} min={10} max={100} step={5} unit=" nm" sublabel="Prevents Mg diffusion into QWs" />
            <Param label="n-Window Al fraction" value={params.windowAl} onChange={v => set("windowAl", v)} min={0.2} max={0.6} step={0.05} unit="" sublabel="Higher Al → lower index → better LEE" />
          </div>

          {/* Size + Passivation */}
          <div className="p-3">
            <div className="text-xs font-bold mb-2" style={{ color: "#f87171", fontSize: 9, letterSpacing: "0.1em" }}>SIZE & PASSIVATION</div>
            <Param label="Chip size" value={params.chipSize} onChange={v => set("chipSize", v)} min={1} max={50} step={1} unit=" µm" sublabel="Sub-5µm = extreme sidewall challenge" />
            <div className="mb-3">
              <div className="text-xs font-medium mb-1" style={{ color: "#cbd5e1", fontFamily: "'JetBrains Mono', monospace" }}>Passivation strategy</div>
              <div className="grid grid-cols-2 gap-1">
                {[["none", "None"], ["sio2", "SiO₂"], ["hfo2_ald", "HfO₂ ALD"], ["combined", "Combined"]].map(([k, label]) => (
                  <button key={k} onClick={() => set("passivation", k)}
                    className="py-1 px-2 rounded text-center transition-all"
                    style={{
                      background: params.passivation === k ? "#f8717120" : "#1e293b",
                      color: params.passivation === k ? "#f87171" : "#94a3b8",
                      border: `1px solid ${params.passivation === k ? "#f8717140" : "#334155"}`,
                      fontSize: 9, fontFamily: "'JetBrains Mono', monospace", cursor: "pointer"
                    }}>{label}</button>
                ))}
              </div>
              <div className="text-xs mt-1" style={{ color: "#64748b", fontSize: 9 }}>SRV: {params.SRV.toLocaleString()} cm/s</div>
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={showComparison} onChange={e => setShowComparison(e.target.checked)} style={{ accentColor: "#fbbf24" }} />
              <span className="text-xs" style={{ color: "#94a3b8", fontSize: 10 }}>Show baseline comparison</span>
            </label>
          </div>
        </div>

        {/* Right Panel: Visualizations */}
        <div className="flex-1 overflow-y-auto p-4" style={{ maxHeight: "calc(100vh - 160px)" }}>
          {/* Tabs */}
          <div className="flex gap-0 mb-4" style={{ borderBottom: "1px solid #1e293b" }}>
            {[["design", "Band Diagram + Stack"], ["performance", "IQE Performance"], ["scaling", "Size Scaling"]].map(([t, label]) => (
              <button key={t} onClick={() => setActiveTab(t)} style={tabStyle(t)}>{label}</button>
            ))}
          </div>

          {activeTab === "design" && (
            <div className="space-y-4">
              {/* Band Diagram */}
              <div className="rounded-xl p-4" style={{ background: "#0f172a", border: "1px solid #1e293b" }}>
                <div className="text-xs font-bold mb-2" style={{ color: "#94a3b8", fontSize: 10 }}>ENERGY BAND DIAGRAM</div>
                <BandDiagram
                  layers={[]} wellWidth={params.wellWidth} nQW={params.nQW}
                  barrierAl={params.barrierAl} wellAl={params.wellAl} cladAl={params.cladAl}
                />
                <div className="grid grid-cols-4 gap-2 mt-3">
                  <div className="text-center p-1.5 rounded" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 8, color: "#64748b" }}>ΔEc (barrier)</div>
                    <div style={{ fontSize: 12, color: "#60a5fa", fontWeight: 700 }}>{(dEc * 1000).toFixed(0)} meV</div>
                  </div>
                  <div className="text-center p-1.5 rounded" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 8, color: "#64748b" }}>ΔEv (barrier)</div>
                    <div style={{ fontSize: 12, color: "#f87171", fontWeight: 700 }}>{(dEv * 1000).toFixed(0)} meV</div>
                  </div>
                  <div className="text-center p-1.5 rounded" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 8, color: "#64748b" }}>E1 confinement</div>
                    <div style={{ fontSize: 12, color: "#34d399", fontWeight: 700 }}>{(e1 * 1000).toFixed(0)} meV</div>
                  </div>
                  <div className="text-center p-1.5 rounded" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 8, color: "#64748b" }}>HH1 confinement</div>
                    <div style={{ fontSize: 12, color: "#fbbf24", fontWeight: 700 }}>{(hh1 * 1000).toFixed(0)} meV</div>
                  </div>
                </div>
              </div>

              {/* Layer Stack */}
              <div className="rounded-xl p-4" style={{ background: "#0f172a", border: "1px solid #1e293b" }}>
                <div className="text-xs font-bold mb-2" style={{ color: "#94a3b8", fontSize: 10 }}>EPITAXIAL LAYER STACK (top → bottom)</div>
                <LayerStack params={params} />
              </div>
            </div>
          )}

          {activeTab === "performance" && (
            <div className="space-y-4">
              {/* IQE vs J */}
              <div className="rounded-xl p-4" style={{ background: "#0f172a", border: "1px solid #1e293b" }}>
                <div className="flex justify-between items-baseline mb-1">
                  <div className="text-xs font-bold" style={{ color: "#94a3b8", fontSize: 10 }}>IQE vs CURRENT DENSITY</div>
                  <div className="text-xs" style={{ color: "#475569", fontSize: 9 }}>ABC + leakage model · {params.chipSize}µm chip</div>
                </div>
                <MiniChart
                  data={iqeData} xKey="J" yKey="iqe" logX
                  xLabel="J (A/cm²)" yLabel="IQE (%)"
                  color="#34d399" width={520} height={240}
                  highlight={showComparison ? { data: baselineIqe, color: "#64748b" } : null}
                />
                <div className="flex gap-4 mt-2 justify-center">
                  <div className="flex items-center gap-1.5">
                    <div style={{ width: 16, height: 2, background: "#34d399" }} />
                    <span style={{ fontSize: 9, color: "#94a3b8" }}>Current design</span>
                  </div>
                  {showComparison && (
                    <div className="flex items-center gap-1.5">
                      <div style={{ width: 16, height: 2, background: "#64748b", borderTop: "1px dashed #64748b" }} />
                      <span style={{ fontSize: 9, color: "#64748b" }}>Baseline (5QW, no passivation)</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Droop Analysis */}
              <div className="rounded-xl p-4" style={{ background: "#0f172a", border: "1px solid #1e293b" }}>
                <div className="text-xs font-bold mb-3" style={{ color: "#94a3b8", fontSize: 10 }}>EFFICIENCY DROOP ANALYSIS</div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 rounded-lg" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 9, color: "#64748b", marginBottom: 4 }}>Peak IQE → IQE @100 A/cm²</div>
                    <div style={{ fontSize: 14, color: "#f87171", fontWeight: 700 }}>
                      {(peakIqe - (iqeData.find(d => d.J >= 100)?.iqe || 0)).toFixed(1)}% drop
                    </div>
                    <div style={{ fontSize: 9, color: "#475569" }}>
                      Droop = {((1 - (iqeData.find(d => d.J >= 100)?.iqe || 0) / peakIqe) * 100).toFixed(0)}%
                    </div>
                  </div>
                  <div className="p-3 rounded-lg" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 9, color: "#64748b", marginBottom: 4 }}>Dominant droop mechanism</div>
                    <div style={{ fontSize: 14, color: "#fbbf24", fontWeight: 700 }}>
                      {dEcClad < 0.18 ? "Electron leakage" : "SRH + Auger"}
                    </div>
                    <div style={{ fontSize: 9, color: "#475569" }}>
                      ΔEc(clad) = {(dEcClad * 1000).toFixed(0)} meV {dEcClad < 0.18 ? "⚠️ low" : "✓"}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 9, color: "#64748b", marginBottom: 4 }}>Sidewall impact factor</div>
                    <div style={{ fontSize: 14, color: "#a78bfa", fontWeight: 700 }}>
                      {((1 - peakIqe / Math.max(...PHYSICS.iqeVsJ({ ...abcParams, chipSize: 100 }).map(d => d.iqe))) * 100).toFixed(0)}%
                    </div>
                    <div style={{ fontSize: 9, color: "#475569" }}>
                      vs. 100µm reference
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "scaling" && (
            <div className="space-y-4">
              {/* Size-dependent IQE */}
              <div className="rounded-xl p-4" style={{ background: "#0f172a", border: "1px solid #1e293b" }}>
                <div className="flex justify-between items-baseline mb-1">
                  <div className="text-xs font-bold" style={{ color: "#94a3b8", fontSize: 10 }}>PEAK IQE vs CHIP SIZE</div>
                  <div className="text-xs" style={{ color: "#475569", fontSize: 9 }}>SRV = {params.SRV.toLocaleString()} cm/s</div>
                </div>
                <MiniChart
                  data={sizeData} xKey="size" yKey="peakIqe" logX={false}
                  xLabel="Chip size (µm)" yLabel="Peak IQE (%)"
                  color="#fb923c" width={520} height={240}
                  highlight={showComparison ? { data: baselineSize, color: "#64748b" } : null}
                />
                <div className="flex gap-4 mt-2 justify-center">
                  <div className="flex items-center gap-1.5">
                    <div style={{ width: 16, height: 2, background: "#fb923c" }} />
                    <span style={{ fontSize: 9, color: "#94a3b8" }}>Current design (SRV={params.SRV.toLocaleString()})</span>
                  </div>
                  {showComparison && (
                    <div className="flex items-center gap-1.5">
                      <div style={{ width: 16, height: 2, background: "#64748b" }} />
                      <span style={{ fontSize: 9, color: "#64748b" }}>Baseline (SRV=60,000)</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Critical dimensions */}
              <div className="rounded-xl p-4" style={{ background: "#0f172a", border: "1px solid #1e293b" }}>
                <div className="text-xs font-bold mb-3" style={{ color: "#94a3b8", fontSize: 10 }}>SIDEWALL DAMAGE ANALYSIS</div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 9, color: "#64748b", marginBottom: 4 }}>Damaged zone width</div>
                    <div style={{ fontSize: 14, color: "#f87171", fontWeight: 700 }}>~3 µm</div>
                    <div style={{ fontSize: 9, color: "#475569" }}>From dry etch (ICP-RIE)</div>
                  </div>
                  <div className="p-3 rounded-lg" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 9, color: "#64748b", marginBottom: 4 }}>Effective emitting area</div>
                    <div style={{ fontSize: 14, color: "#34d399", fontWeight: 700 }}>
                      {params.chipSize <= 6 ? "0" : ((Math.max(0, params.chipSize - 6)) ** 2 / params.chipSize ** 2 * 100).toFixed(0)}%
                    </div>
                    <div style={{ fontSize: 9, color: "#475569" }}>
                      {params.chipSize <= 6 ? "⚠️ Fully compromised" : `${Math.max(0, params.chipSize - 6).toFixed(0)}×${Math.max(0, params.chipSize - 6).toFixed(0)} µm² undamaged`}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 9, color: "#64748b", marginBottom: 4 }}>P/A ratio</div>
                    <div style={{ fontSize: 14, color: "#fbbf24", fontWeight: 700 }}>{(4 / params.chipSize).toFixed(2)} µm⁻¹</div>
                    <div style={{ fontSize: 9, color: "#475569" }}>4/L for square pixel</div>
                  </div>
                  <div className="p-3 rounded-lg" style={{ background: "#1e293b" }}>
                    <div style={{ fontSize: 9, color: "#64748b", marginBottom: 4 }}>Recommended strategy</div>
                    <div style={{ fontSize: 11, color: "#e2e8f0", fontWeight: 600, lineHeight: 1.4 }}>
                      {params.chipSize <= 5 ? "Wet etch + ALD HfO₂ + Al₂O₃ + thermal anneal" : params.chipSize <= 20 ? "ALD HfO₂ passivation" : "Standard SiO₂ sufficient"}
                    </div>
                  </div>
                </div>
              </div>

              {/* Design recommendations */}
              <div className="rounded-xl p-4" style={{ background: "linear-gradient(135deg, #0f172a, #1a0f2e)", border: "1px solid #7c3aed30" }}>
                <div className="text-xs font-bold mb-2" style={{ color: "#a78bfa", fontSize: 10 }}>KEY DESIGN RECOMMENDATIONS FOR SUB-5µm</div>
                <div className="space-y-2" style={{ fontSize: 10, color: "#cbd5e1", lineHeight: 1.6 }}>
                  <p>• <strong style={{ color: "#fbbf24" }}>3 QW pairs</strong> — uniform carrier injection at low J, avoid carrier shadowing in deep wells</p>
                  <p>• <strong style={{ color: "#fbbf24" }}>6 nm wells</strong> — stronger confinement blue-shifts to ~625 nm, increases e1-hh1 overlap</p>
                  <p>• <strong style={{ color: "#fbbf24" }}>Barrier Al ≥ 0.45</strong> — maximizes ΔEc while staying below Γ-X crossover</p>
                  <p>• <strong style={{ color: "#fbbf24" }}>Heavy p-doping (3×10¹⁸)</strong> — lowers hole quasi-Fermi level, reduces electron overflow</p>
                  <p>• <strong style={{ color: "#fbbf24" }}>50 nm undoped spacers</strong> — prevents Mg diffusion into active region</p>
                  <p>• <strong style={{ color: "#fbbf24" }}>Hole-dominant DQW</strong> — minimizes lateral electron diffusion to sidewalls (Nature 2025)</p>
                  <p>• <strong style={{ color: "#fbbf24" }}>Combined passivation</strong> — thermal anneal + (NH₄)₂S + ALD Al₂O₃/HfO₂ stack</p>
                  <p>• <strong style={{ color: "#fbbf24" }}>Wet etch mesa</strong> — eliminates ICP-RIE damage zone entirely</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}