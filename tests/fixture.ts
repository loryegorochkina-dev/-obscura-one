import crypto from 'node:crypto';
import type {SuiteConfig} from '../src/core/config.ts';
import type {TranslatorQuotaStore,UsageAndQuotaSnapshot} from '../src/core/postgres_store.ts';
import {AppError,QuotaExceededError} from '../src/core/errors_and_retry.ts';
// EXPLICIT TEST DOUBLE ONLY. Never imported by production entrypoint.
export class FixtureQuotaStore implements TranslatorQuotaStore {
  readonly calls=new Map<string,{id:number,status:'pending'|'succeeded'|'failed'}>();
  private readonly limit:number;private readonly maxAttempts:number;
  constructor(limit=2,maxAttempts=6){this.limit=limit;this.maxAttempts=maxAttempts;}
  async ready(){}
  async reserve(id:number,rid:string){const key=`${id}:${rid}`;if(this.calls.has(key))throw new AppError(409,'duplicate_request','Duplicate');const own=[...this.calls.values()].filter(x=>x.id===id);if(own.some(x=>x.status==='pending'))throw new AppError(409,'request_in_progress','In progress');if(own.filter(x=>x.status==='succeeded').length>=this.limit||own.length>=this.maxAttempts)throw new QuotaExceededError();this.calls.set(key,{id,status:'pending'});}
  async finish(id:number,rid:string,succeeded:boolean):Promise<UsageAndQuotaSnapshot>{const row=this.calls.get(`${id}:${rid}`);if(!row||row.status!=='pending')throw new Error('not pending');row.status=succeeded?'succeeded':'failed';return {remainingFreeToday:this.limit-[...this.calls.values()].filter(x=>x.id===id&&x.status==='succeeded').length,remainingPackCredits:0,hasPaidPass:false};}
}
export const token='123456:LOCAL_TEST_ONLY';
export function sign(id=101,stamp=Math.floor(Date.now()/1000),extra:Record<string,string>={}){const p=new URLSearchParams({auth_date:String(stamp),user:JSON.stringify({id}),query_id:'local-fixture',...extra});const d=[...p].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${k}=${v}`).join('\n');p.set('hash',crypto.createHmac('sha256',crypto.createHmac('sha256','WebAppData').update(token).digest()).update(d).digest('hex'));return p.toString();}
export function config(base:string):SuiteConfig{return {host:'127.0.0.1',port:0,databaseUrl:'postgres://not-used-in-fixture',botToken:token,allowedUsers:new Set([101,102]),llmApiKey:'local-fixture-key',llmBaseUrl:base,llmModel:'fixture-model',llmTimeoutMs:600,initDataMaxAgeSeconds:3600,freeDailyQuota:2,maxDailyAttempts:6};}
export const sampleAudit={translated_en:'I cannot complete the additional work for free. The fee is $500.',tone_evaluation:'Спокойный деловой тон.',logic_check:{status:'ok',notes:[]},syntax_notes:['Сохранено отрицание.'],back_translation_ru:'Я не могу выполнить дополнительную работу бесплатно. Стоимость — 500 долларов.'};
