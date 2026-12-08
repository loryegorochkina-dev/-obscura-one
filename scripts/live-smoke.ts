import fs from 'node:fs';
import {loadSuiteConfig} from '../src/core/config.ts';
import {OpenAiCompatibleLlmClient} from '../src/core/llm_client.ts';
import {normalizeTranslatorTone,runTranslatorEngine} from '../src/intelligence/translator_engine.ts';

// Real calls to configured LLM may incur cost. No call without explicit opt-in.
async function main(){
  if(process.env.TMA_LIVE_SMOKE!=='1')throw new Error('LIVE_SMOKE_NOT_AUTHORIZED');
  const count=Number(process.env.TMA_SMOKE_CASES??'1');
  if(!Number.isInteger(count)||count<1||count>12)throw new Error('TMA_SMOKE_CASES must be 1..12');
  const config=loadSuiteConfig();
  const seed=JSON.parse(fs.readFileSync(new URL('../tests/evaluation_seed.json',import.meta.url),'utf8')) as {cases:{id:string;source_ru:string;tone:string;preserve:string[]}[]};
  const llm=new OpenAiCompatibleLlmClient({apiKey:config.llmApiKey,baseUrl:config.llmBaseUrl,model:config.llmModel,timeoutMs:config.llmTimeoutMs});
  let failures=0;
  for(const c of seed.cases.slice(0,count)){
    const start=performance.now();
    try{
      const audit=await runTranslatorEngine(llm,{draftRu:c.source_ru,tone:normalizeTranslatorTone(c.tone),modifier:'normal'});
      console.log(JSON.stringify({case_id:c.id,transport:'PASS',contract:'PASS',semantic_quality:'REQUIRES_HUMAN_REVIEW',elapsed_ms:Math.round(performance.now()-start),source:c.source_ru,preserve:c.preserve,output:audit}));
    }catch{failures++;console.error(JSON.stringify({case_id:c.id,transport_or_contract:'FAIL',elapsed_ms:Math.round(performance.now()-start)}));}
  }
  if(failures)process.exitCode=1;
}
main().catch(()=>{console.error('Live smoke refused: explicit TMA_LIVE_SMOKE=1 and real configuration required. No secret values printed.');process.exitCode=1;});
