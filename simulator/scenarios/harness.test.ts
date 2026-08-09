import { describe, expect, it } from 'vitest';
import engines from './engines-v1.json';
import scenarios from './scenarios-v1.json';
import { validateCatalogs } from './schema';
import { runMonteCarlo, totalUnits } from '../waar-sim/src/engine';
import type { Army as PublicArmy, CombatInput } from '../waar-sim/src/model';
import { simulate } from '../waar-lab/src/model';
import { inferredPreset } from '../waar-lab/src/presets';
import type { Army as LabArmy } from '../waar-lab/src/types';

type Summary = { winnerRate:number; ratio:number; meanAttackerLosses:number; meanDefenderLosses:number; meanAttackerCost:number; meanDefenderCost:number; sampleAttackerLosses:PublicArmy; sampleDefenderLosses:PublicArmy };
const average=(values:number[])=>values.reduce((sum,value)=>sum+value,0)/values.length;

function runPublic(scenario:any, engine:any):Summary {
  const input:CombatInput={attacker:scenario.attacker,defender:scenario.defender,attackerMorale:1,defenderMorale:1,attackerBonus:1,defenderBonus:1,weather:scenario.weather};
  const run=runMonteCarlo(input,scenario.seed,scenario.iterations,engine.overrides);
  return {winnerRate:average(run.results.map(result=>Number(result.winner==='a'))),ratio:average(run.results.map(result=>result.ratio)),meanAttackerLosses:average(run.results.map(result=>totalUnits(result.attackerLosses))),meanDefenderLosses:average(run.results.map(result=>totalUnits(result.defenderLosses))),meanAttackerCost:average(run.results.map(result=>result.attackerInfirmaryCost)),meanDefenderCost:average(run.results.map(result=>result.defenderInfirmaryCost)),sampleAttackerLosses:run.results[0].attackerLosses,sampleDefenderLosses:run.results[0].defenderLosses};
}
function runLab(scenario:any,engine:any):Summary {if(scenario.weather!=='clear')throw new Error('Le Lab reconstruit ne modélise pas encore la météo');const config={...structuredClone(inferredPreset),...engine.overrides};const result=simulate(scenario.attacker as LabArmy,scenario.defender as LabArmy,config,scenario.iterations,scenario.seed);return{winnerRate:result.wins,ratio:result.ratio,meanAttackerLosses:result.meanA,meanDefenderLosses:result.meanB,meanAttackerCost:result.costA,meanDefenderCost:result.costB,sampleAttackerLosses:result.sampleA,sampleDefenderLosses:result.sampleB};}
function expectSummary(actual:Summary,expected:any){for(const key of ['winnerRate','ratio','meanAttackerLosses','meanDefenderLosses','meanAttackerCost','meanDefenderCost']as const)expect(actual[key]).toBeCloseTo(expected[key],12);expect(actual.sampleAttackerLosses).toEqual(expected.sampleAttackerLosses);expect(actual.sampleDefenderLosses).toEqual(expected.sampleDefenderLosses);}

describe('versioned reproducible scenarios',()=>{
  it('validates the catalog structure',()=>expect(()=>validateCatalogs(engines,scenarios)).not.toThrow());
  for(const scenario of scenarios.scenarios)for(const engine of engines.engines)it(`${scenario.id} / ${engine.id}`,()=>{const actual=engine.adapter==='waar-sim'?runPublic(scenario,engine):runLab(scenario,engine);expectSummary(actual,scenario.expected[engine.id as keyof typeof scenario.expected]);});
});
