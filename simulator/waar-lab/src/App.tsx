import { useEffect, useMemo, useState } from "react";
import { armySize, attackPower, clamp, defensePower, normalizeConfig, simulate } from "./model";
import { inferredPreset, initialAttacker, initialDefender, neutralMatrix, presets, zeroMatrix } from "./presets";
import type { Army, EngineConfig, Matrix, SimulationResult } from "./types";
import { UNIT_KEYS } from "./types";

const STORAGE_KEY = "waar-combat-lab:v1";
const formatter = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
type Tab = "simulation" | "engine" | "units" | "counter" | "extraball" | "compare";

function loadConfig() {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (stored) {
    try {
      return normalizeConfig(JSON.parse(stored));
    } catch {
      // Unreadable browser state falls back to the canonical preset.
    }
  }
  return structuredClone(inferredPreset);
}

interface NumberFieldProps {
  value: number;
  onChange: (value: number) => void;
  step?: number;
  min?: number;
  suffix?: string;
}

function NumberField({ value, onChange, step = 1, min = 0, suffix }: NumberFieldProps) {
  return (
    <div className="number-field">
      <input type="number" value={value} min={min} step={step} onChange={(event) => onChange(Number(event.target.value) || 0)} />
      {suffix && <span>{suffix}</span>}
    </div>
  );
}

function MatrixEditor({
  title,
  note,
  value,
  onChange,
  percent = false,
}: {
  title: string;
  note: string;
  value: Matrix;
  onChange: (matrix: Matrix) => void;
  percent?: boolean;
}) {
  return (
    <section className="matrix-card">
      <div className="section-title">
        <div>
          <h2>{title}</h2>
          <p>{note}</p>
        </div>
        <button className="ghost" onClick={() => onChange(percent ? zeroMatrix() : neutralMatrix())}>Réinitialiser</button>
      </div>
      <div className="matrix-scroll">
        <table className="matrix">
          <thead>
            <tr>
              <th>Attaquant ↓ / Défenseur →</th>
              {UNIT_KEYS.map((unit) => <th key={unit}>{inferredPreset.units[unit].name}</th>)}
            </tr>
          </thead>
          <tbody>
            {UNIT_KEYS.map((row) => (
              <tr key={row}>
                <th>{inferredPreset.units[row].name}</th>
                {UNIT_KEYS.map((column) => (
                  <td key={column}>
                    <NumberField
                      value={value[row][column]}
                      step={percent ? 1 : 0.05}
                      suffix={percent ? "%" : "×"}
                      onChange={(nextValue) => {
                        const next = structuredClone(value);
                        next[row][column] = nextValue;
                        onChange(next);
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Metric({ label, value, sub, accent = false }: { label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className={`metric ${accent ? "accent" : ""}`}>
      <span>{label}</span><strong>{value}</strong>{sub && <small>{sub}</small>}
    </div>
  );
}

function Results({ result, config }: { result: SimulationResult; config: EngineConfig }) {
  return (
    <>
      <div className="metrics">
        <Metric label="Victoires A" value={`${formatter.format(100 * result.wins)} %`} accent />
        <Metric label="Ratio A / D" value={formatter.format(result.ratio)} />
        <Metric label="Pertes moy. A" value={formatter.format(result.meanA)} sub={`P90 ${formatter.format(result.p90A)}`} />
        <Metric label="Pertes moy. B" value={formatter.format(result.meanB)} sub={`P90 ${formatter.format(result.p90B)}`} />
        <Metric label="Coût net A" value={formatter.format(result.costA)} sub="après infirmerie" />
        <Metric label="Coût net B" value={formatter.format(result.costB)} sub="après infirmerie" />
      </div>
      <div className="power-bar">
        <div style={{ width: `${clamp((result.attack / (result.attack + result.defense)) * 100, 3, 97)}%` }} />
        <span>A {formatter.format(result.attack)}</span><span>D {formatter.format(result.defense)}</span>
      </div>
      <div className="loss-grid">
        {(["A", "B"] as const).map((camp) => {
          const losses = camp === "A" ? result.sampleA : result.sampleB;
          return (
            <div key={camp}>
              <h3>Exemple de pertes · Camp {camp}</h3>
              {UNIT_KEYS.map((unit) => (
                <div className="loss-row" key={unit}>
                  <span>{config.units[unit].name}</span><strong>{formatter.format(losses[unit])}</strong>
                  <i style={{ width: `${armySize(losses) ? (losses[unit] / armySize(losses)) * 100 : 0}%` }} />
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}

function Comparison({
  current,
  baseline,
  currentName,
  baselineName,
  onRun,
}: {
  current: SimulationResult | null;
  baseline: SimulationResult | null;
  currentName: string;
  baselineName: string;
  onRun: () => void;
}) {
  if (!current || !baseline) {
    return (
      <div className="compare-empty">
        <span className="eyebrow">PROTOCOLE A/B</span>
        <h2>Même armée. Même graine.<br />Deux moteurs.</h2>
        <p>La référence est figée séparément de la variante de travail. Le test utilise exactement les mêmes scénarios aléatoires.</p>
        <button className="primary big" onClick={onRun}>Lancer la comparaison</button>
      </div>
    );
  }

  const rows: Array<[string, keyof SimulationResult, boolean]> = [
    ["Victoires A", "wins", true], ["Pertes moyennes A", "meanA", false],
    ["Pertes moyennes B", "meanB", false], ["Coût net A", "costA", false],
    ["Ratio A/D", "ratio", false], ["Puissance ExtraBall", "extra", false],
  ];
  return (
    <section className="comparison">
      <div className="section-title">
        <div><span className="eyebrow">PROTOCOLE A/B</span><h2>Impact de la variante</h2></div>
        <button className="primary" onClick={onRun}>Recalculer</button>
      </div>
      <div className="compare-head"><div /><strong>A · {baselineName}</strong><strong>B · {currentName}</strong><strong>Écart</strong></div>
      {rows.map(([label, key, percent]) => {
        const base = baseline[key] as number;
        const next = current[key] as number;
        const delta = base ? (next - base) / base : 0;
        return (
          <div className="compare-row" key={key}>
            <span>{label}</span><strong>{percent ? `${formatter.format(100 * base)} %` : formatter.format(base)}</strong>
            <strong>{percent ? `${formatter.format(100 * next)} %` : formatter.format(next)}</strong>
            <em className={delta > 0 ? "up" : delta < 0 ? "down" : ""}>{delta > 0 ? "+" : ""}{formatter.format(100 * delta)} %</em>
          </div>
        );
      })}
    </section>
  );
}

function ArmyCard({ camp, army, config, power, extra = 0, onChange }: {
  camp: "a" | "b";
  army: Army;
  config: EngineConfig;
  power: number;
  extra?: number;
  onChange: (army: Army) => void;
}) {
  return (
    <article className={`army-card ${camp}`}>
      <div className="army-head">
        <div><span>CAMP {camp.toUpperCase()}</span><h2>{camp === "a" ? "Force d’attaque" : "Force de défense"}</h2></div>
        <strong>{formatter.format(power)}</strong>
      </div>
      <div className="army-grid">
        {UNIT_KEYS.map((unit) => (
          <label key={unit}>
            <span>{config.units[unit].name}</span>
            <NumberField value={army[unit]} onChange={(value) => onChange({ ...army, [unit]: Math.max(0, Math.floor(value)) })} />
          </label>
        ))}
      </div>
      <div className="army-foot"><span>{formatter.format(armySize(army))} unités</span>{camp === "a" && <span>dont {formatter.format(extra)} pts ExtraBall</span>}</div>
    </article>
  );
}

export default function App() {
  const [config, setConfig] = useState<EngineConfig>(loadConfig);
  const [baselineConfig, setBaselineConfig] = useState<EngineConfig>(() => structuredClone(inferredPreset));
  const [attacker, setAttacker] = useState<Army>(initialAttacker);
  const [defender, setDefender] = useState<Army>(initialDefender);
  const [tab, setTab] = useState<Tab>("simulation");
  const [iterations, setIterations] = useState(250);
  const [seed, setSeed] = useState("WAAR-LAB-001");
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [baseline, setBaseline] = useState<SimulationResult | null>(null);
  const [status, setStatus] = useState("Prêt");
  const power = useMemo(() => ({
    attack: attackPower(attacker, defender, config),
    defense: defensePower(defender, config),
  }), [attacker, defender, config]);

  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(config)), [config]);
  const updateConfig = (patch: Partial<EngineConfig>) => { setConfig((current) => ({ ...current, ...patch })); setResult(null); };
  const run = () => {
    setStatus("Calcul…");
    requestAnimationFrame(() => {
      const count = clamp(iterations, 1, 10_000);
      setResult(simulate(attacker, defender, config, count, seed));
      setBaseline(simulate(attacker, defender, baselineConfig, count, seed));
      setStatus(`${formatter.format(count)} simulations`);
    });
  };
  const exportConfig = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${config.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const importConfig = async (file?: File) => {
    if (!file) return;
    try { setConfig(normalizeConfig(JSON.parse(await file.text()))); setStatus("Configuration importée"); }
    catch { setStatus("Fichier JSON invalide"); }
  };

  return (
    <main>
      <header className="topbar">
        <div className="brand"><div className="mark">W</div><div><strong>WAAR</strong><span>COMBAT LAB</span></div></div>
        <div className="top-actions">
          <span className="status-dot"><i />{status}</span>
          <button className="ghost" onClick={exportConfig}>Exporter JSON</button>
          <label className="ghost file">Importer<input type="file" accept="application/json" onChange={(event) => void importConfig(event.target.files?.[0])} /></label>
          <button className="primary" onClick={run}>Lancer le test</button>
        </div>
      </header>
      <div className="hero">
        <div><h1>Waar Engine Lab</h1></div>
        <div className="formula-card">
          <span>RÉSOLUTION ACTIVE</span>{config.lossModel === "symfony-current" ? <>
          <code>p(r≤1) = r × 0,022 / 1,7</code>
          <code>p(r&gt;1) = min(−1/(r+7)+0,147; 0,07) / 1,7</code>
          </> : <><code>g = max(r, 1 / r)</code>
          <code>pertes gagnant = k / g<sup>{config.winnerExponent}</sup></code>
          <code>pertes perdant = k × g<sup>{config.loserExponent}</sup></code></>}
          <small>{config.logisticOutcome ? "Issue probabiliste (courbe logistique)" : "Issue déterministe au seuil r > 1"}</small>
        </div>
      </div>
      <nav className="tabs">
        {([ ["simulation", "Simulation"], ["engine", "Moteur"], ["units", "Unités"], ["counter", "Matrice de contres"], ["extraball", "ExtraBall"], ["compare", "Comparaison A/B"] ] as Array<[Tab, string]>).map(([key, label]) =>
          <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>)}
      </nav>

      {tab === "simulation" && <div className="workspace">
        <section className="armies">
          <ArmyCard camp="a" army={attacker} config={config} power={power.attack.total} extra={power.attack.extra} onChange={setAttacker} />
          <ArmyCard camp="b" army={defender} config={config} power={power.defense} onChange={setDefender} />
          <div className="sim-controls">
            <label>Itérations<NumberField value={iterations} min={1} onChange={(value) => setIterations(clamp(value, 1, 10_000))} /></label>
            <label>Graine reproductible<input value={seed} onChange={(event) => setSeed(event.target.value)} /></label>
            <button className="ghost" onClick={() => setDefender(structuredClone(attacker))}>Copier A → B</button>
            <button className="primary big" onClick={run}>Simuler {formatter.format(iterations)} combats</button>
          </div>
        </section>
        <section className="results">
          <div className="section-title"><div><span className="eyebrow">SORTIE DU MODÈLE</span><h2>Résultats</h2></div>
            {result && <span className={`verdict ${result.wins >= 0.5 ? "win" : "loss"}`}>{result.wins >= 0.5 ? "Avantage A" : "Avantage B"}</span>}
          </div>
          {result ? <Results result={result} config={config} /> : <div className="empty"><div className="orbit">W</div><h3>Le terrain attend.</h3><p>Lance une série pour mesurer le taux de victoire, les pertes et le coût économique.</p></div>}
        </section>
      </div>}

      {tab === "engine" && <div className="settings-grid">
        <section className="settings-card">
          <div className="section-title"><div><h2>Preset et identité</h2><p>Le preset courant reste entièrement éditable.</p></div></div>
          <label>Preset<select defaultValue="inferred" onChange={(event) => { const next = presets[event.target.value as keyof typeof presets]; setConfig(structuredClone(next)); setResult(null); setStatus(`Preset « ${next.name} » chargé`); }}>
            <option value="inferred">Moteur actuel Symfony</option><option value="neutral">Bac à sable neutre</option><option value="tactical">Prototype tactique V2</option>
          </select></label>
          <label>Nom de la variante<input value={config.name} onChange={(event) => updateConfig({ name: event.target.value })} /></label>
          <button className="ghost" onClick={() => { setBaselineConfig(structuredClone(config)); setStatus("Référence A/B mise à jour"); }}>Définir comme référence A/B</button>
        </section>
        <section className="settings-card">
          <div className="section-title"><div><h2>Puissance</h2><p>Multiplicateurs appliqués après les statistiques et matrices.</p></div></div>
          <label>Facteur attaquant<NumberField value={config.attackerFactor} step={0.01} suffix="×" onChange={(value) => updateConfig({ attackerFactor: value })} /></label>
          <label>Facteur défenseur<NumberField value={config.defenderFactor} step={0.01} suffix="×" onChange={(value) => updateConfig({ defenderFactor: value })} /></label>
          <label>Puissance d’une ExtraBall<NumberField value={config.extraBallPower} suffix="%" onChange={(value) => updateConfig({ extraBallPower: value })} /></label>
        </section>
        <section className="settings-card">
          <div className="section-title"><div><h2>Pertes</h2><p>{config.lossModel === "symfony-current" ? "Courbe exacte du CombatService Symfony." : "Loi expérimentale réciproque centrée sur la parité."}</p></div></div>
          <label>Taux à parité<NumberField value={config.parityLoss} step={0.001} suffix="%" onChange={(value) => updateConfig({ parityLoss: value })} /></label>
          <label>Exposant gagnant<NumberField value={config.winnerExponent} step={0.05} onChange={(value) => updateConfig({ winnerExponent: value })} /></label>
          <label>Exposant perdant<NumberField value={config.loserExponent} step={0.05} onChange={(value) => updateConfig({ loserExponent: value })} /></label>
          <label>Plafond de pertes<NumberField value={config.lossCap} step={0.5} suffix="%" onChange={(value) => updateConfig({ lossCap: value })} /></label>
          <label>Variance<NumberField value={config.variance} step={0.5} suffix="± %" onChange={(value) => updateConfig({ variance: value })} /></label>
          <label>Part du coût de soin<NumberField value={config.infirmary} suffix="%" onChange={(value) => updateConfig({ infirmary: clamp(value, 0, 100) })} /></label>
        </section>
        <section className="settings-card">
          <div className="section-title"><div><h2>Issue du combat</h2><p>Seuil strict actuel ou frontière probabiliste.</p></div></div>
          <label className="switch"><input type="checkbox" checked={config.logisticOutcome} onChange={(event) => updateConfig({ logisticOutcome: event.target.checked })} /><span /><div><strong>Courbe logistique</strong><small>Permet les surprises près de la parité</small></div></label>
          <label className={config.logisticOutcome ? "" : "muted"}>Raideur de la frontière<NumberField value={config.logisticSteepness} onChange={(value) => updateConfig({ logisticSteepness: value })} /></label>
          <div className="callout"><strong>Preset Symfony</strong><p>Courbe de pertes issue du CombatService : taux 0,022, pente 7, plafond 0,07 et coefficient 1,7. Victoire au seuil strict ; contres et ExtraBall neutres.</p></div>
        </section>
      </div>}

      {tab === "units" && <section className="matrix-card">
        <div className="section-title"><div><h2>Caractéristiques des unités</h2><p>Valeurs unitaires, coût de remplacement et pondération dans les pertes.</p></div></div>
        <div className="matrix-scroll"><table className="units-table"><thead><tr><th>Unité</th><th>Attaque</th><th>Défense</th><th>Coût</th><th>Exposition aux pertes</th></tr></thead><tbody>
          {UNIT_KEYS.map((unit) => <tr key={unit}><th>{config.units[unit].name}</th>{(["attack", "defense", "cost", "exposure"] as const).map((field) => <td key={field}><NumberField value={config.units[unit][field]} step={field === "exposure" ? 0.05 : 1} suffix={field === "exposure" ? "×" : undefined} onChange={(value) => { const units = structuredClone(config.units); units[unit][field] = value; updateConfig({ units }); }} /></td>)}</tr>)}
        </tbody></table></div>
        <div className="callout inline"><strong>Exposition 1×</strong><p>reproduit l’allocation proportionnelle observée. Une valeur 1,5× rend l’unité 50 % plus susceptible d’absorber une perte.</p></div>
      </section>}
      {tab === "counter" && <MatrixEditor title="Matrice de contres" note="Chaque case multiplie l’attaque de l’unité de la ligne lorsqu’elle rencontre l’unité de la colonne." value={config.counter} onChange={(counter) => updateConfig({ counter })} />}
      {tab === "extraball" && <><MatrixEditor title="Matrice d’ExtraBall" note="Probabilité, par engagement, de produire une frappe supplémentaire contre le type ciblé." value={config.extraBall} onChange={(extraBall) => updateConfig({ extraBall })} percent /><div className="callout wide-callout"><strong>Lecture d’une case</strong><p>« Lancier → Chevalier : 12 % » signifie que chaque lancier engagé contre des chevaliers a 12 % de chance de produire une frappe bonus, valorisée selon la puissance globale ExtraBall. Le Monte-Carlo tire réellement les déclenchements.</p></div></>}
      {tab === "compare" && <Comparison current={result} baseline={baseline} currentName={config.name} baselineName={baselineConfig.name} onRun={run} />}
      <footer><span>Waar Engine Lab</span><span>Preset actuel : {config.name}</span></footer>
    </main>
  );
}
