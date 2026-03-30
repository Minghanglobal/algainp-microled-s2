# AlGaInP/GaAs MicroLED Epitaxy Simulator

Interactive bandgap structure designer and IQE simulator for sub-5μm AlGaInP/GaAs red microLEDs targeting AR display applications.

![AlGaInP Simulator](https://img.shields.io/badge/React-18-61dafb?logo=react) ![Vite](https://img.shields.io/badge/Vite-5-646cff?logo=vite) ![License](https://img.shields.io/badge/License-MIT-green)

## Features

- **Band Diagram Visualization** — Real-time energy band profiles across the n-cladding → MQW → p-cladding structure with quantum confinement energy calculations
- **IQE vs Current Density** — ABC + electron-leakage model predicting efficiency droop and identifying dominant loss mechanisms
- **Size-Dependent Scaling** — Peak IQE vs chip size analysis driven by surface recombination velocity (SRV), with passivation strategy comparison
- **Epitaxial Stack Designer** — Full layer-by-layer specification with tunable compositions, thicknesses, and doping levels
- **Preset Configurations** — Baseline, optimized, and aggressive designs for instant comparison

## Physics Models

| Model | Description |
|---|---|
| Bandgap | E_g(x) = 1.91 + 0.61x eV (direct Γ), crossover at x ≈ 0.53 |
| Band offsets | ΔEc/ΔEg = 70/30 rule for GaInP/AlGaInP heterojunctions |
| QW confinement | Infinite square well approximation with composition-dependent effective masses |
| IQE | R_total = An + Bn² + Cn³ + J_leak, with size-dependent SRH via P/A ratio |
| Surface recombination | SRV-driven model: A_eff = A_bulk + SRV × 4/L for square pixel of side L |

## Quick Start

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or higher)
- [Git](https://git-scm.com/)
- A [GitHub](https://github.com/) account

### 1. Clone and run locally

```bash
git clone https://github.com/Minghanglobal/algainp-microled-s1.git
cd algainp-microled-s1
npm install
npm run dev
```

Open http://localhost:5173 in your browser.

### 2. Deploy to GitHub Pages (free hosting)

#### Step A — Create a GitHub repository

1. Go to https://github.com/new
2. Name it `algainp-microled-s1`
3. Set it to **Public**
4. Do NOT initialize with README (you already have one)
5. Click **Create repository**

#### Step B — Push your code

```bash
cd algainp-microled-s1

git init
git add .
git commit -m "Initial commit: AlGaInP/GaAs MicroLED epitaxy simulator"
git branch -M main
git remote add origin https://github.com/Minghanglobal/algainp-microled-s1.git
git push -u origin main
```

#### Step C — Deploy to GitHub Pages

```bash
npm run build
npm run deploy
```

This builds the project and publishes to a `gh-pages` branch automatically.

#### Step D — Enable GitHub Pages

1. Go to your repo on GitHub → **Settings** → **Pages**
2. Under "Source", select **Deploy from a branch**
3. Select branch: `gh-pages`, folder: `/ (root)`
4. Click **Save**
5. Wait 1–2 minutes, then visit:

```
https://Minghanglobal.github.io/algainp-microled-s1/
```

### 3. Update and redeploy

After making changes:

```bash
git add .
git commit -m "Update: description of changes"
git push origin main
npm run build
npm run deploy
```

## Important: Update the base path

In `vite.config.js`, the `base` field must match your GitHub repo name:

```js
base: '/algainp-microled-s1/',  // ← must match your repo name exactly
```

If you name your repo differently, update this value accordingly.

## Project Structure

```
algainp-microled-s1/
├── index.html              # Entry HTML
├── package.json            # Dependencies & scripts
├── vite.config.js          # Vite config (base path for GH Pages)
├── tailwind.config.js      # Tailwind CSS config
├── postcss.config.js       # PostCSS config
├── .gitignore
├── README.md
└── src/
    ├── main.jsx            # React entry point
    ├── index.css           # Global styles + Tailwind
    └── App.jsx             # Main simulator component
```

## Resume Integration

Add this to your resume under **Technical Projects**:

> **AlGaInP/GaAs Epitaxy Bandgap Optimization for Sub-5μm Red MicroLEDs**
> [Live Demo](https://Minghanglobal.github.io/algainp-microled-s1/) | [Source Code](https://github.com/Minghanglobal/algainp-microled-s1)
> - Designed and simulated MQW epitaxial structures using ABC + electron-leakage models to optimize IQE for ultra-small red microLEDs targeting AR displays
> - Analyzed size-dependent efficiency collapse driven by sidewall SRV (~6×10⁴ cm/s), evaluated ALD HfO₂ and combined passivation strategies
> - Optimized 3-QW design with Al₀.₄₅ barriers and heavy p-doping to minimize electron overflow droop

## Key References

- Vurgaftman et al., J. Appl. Phys. 89, 5815 (2001) — III-V band parameters
- Wang et al., Discover Nano (2025) — MQW pair number optimization for AlGaInP microLEDs
- Oh et al., Sci. Rep. (2021) — Chemical solution treatment for AlGaInP red μ-LED EQE enhancement
- Wong et al., Nature Electronics (2025) — Hole-dominant AlInP/GaInP DQW for monolithic red microLED displays

## License

MIT
