import fs from 'node:fs';import http from 'node:http';import {fileURLToPath} from 'node:url';import path from 'node:path';import {createRequire} from 'node:module';
import {loadSuiteConfig,type SuiteConfig} from '../core/config.ts';
import {AppError,ValidationError} from '../core/errors_and_retry.ts';
import {OpenAiCompatibleLlmClient,type LlmClient} from '../core/llm_client.ts';
import {PostgresTranslatorQuotaStore,type PgPoolLike,type TranslatorQuotaStore} from '../core/postgres_store.ts';
import {verifyTelegramInitData} from '../core/telegram_init_data.ts';import {SuiteApplicationServices} from './suite_services.ts';
const PROJECT_ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
function send(res:http.ServerResponse,status:number,body:unknown){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});res.end(JSON.stringify(body));}
async function readJson(req:http.IncomingMessage):Promise<Record<string,unknown>>{
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']??''))throw new AppError(415,'content_type','Ожидается JSON.');
  const cap=65536;const len=Number(req.headers['content-length']??0);if(len>cap){req.resume();throw new AppError(413,'body_too_large','Запрос слишком большой.');}
  // Stop collecting once limit is reached; drain remaining data without buffering it.
  const chunks:Buffer[]=[];let size=0;await new Promise<void>((resolve,reject)=>{req.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>cap){chunks.length=0;reject(new AppError(413,'body_too_large','Запрос слишком большой.'));return;}chunks.push(chunk);});req.on('end',resolve);req.on('error',reject);req.on('aborted',()=>reject(new ValidationError('Запрос прерван.')));});
  let parsed:unknown;try{parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new ValidationError('Некорректный JSON.');}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new ValidationError('Ожидается JSON-объект.');return parsed as Record<string,unknown>;
}
export function buildFullTmaSuiteServer(deps:{config:SuiteConfig;store:TranslatorQuotaStore;llm?:LlmClient}){
  const {config,store}=deps;
  const services=new SuiteApplicationServices({store,llm:deps.llm??new OpenAiCompatibleLlmClient({apiKey:config.llmApiKey,baseUrl:config.llmBaseUrl,model:config.llmModel,timeoutMs:config.llmTimeoutMs})});
  const client=fs.readFileSync(path.join(PROJECT_ROOT,'clients/work_translator_client.html'),'utf8');
  const server=http.createServer({requestTimeout:20000,headersTimeout:10000,maxHeaderSize:32768},async(req,res)=>{
    try{
      const method=req.method??'GET',url=new URL(req.url??'/', 'http://localhost');
      if(method==='GET'&&url.pathname==='/healthz'){send(res,200,{ok:true,mode:'private-translator-beta'});return;}
      if(method==='GET'&&url.pathname==='/readyz'){try{await store.ready();send(res,200,{ok:true,database:true,live_llm_verified:false});}catch{send(res,503,{ok:false,database:false});}return;}
      if(method==='GET'&&['/','/apps','/work-translator'].includes(url.pathname)){
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline' https://telegram.org; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'"});res.end(client);return;
      }
      if(method!=='POST'||url.pathname!=='/api/v1/work-translator/translate'){req.resume();send(res,404,{error:'not_enabled',message:'Этот модуль не включён в приватную бета-версию.'});return;}
      const raw=req.headers['x-telegram-init-data'];const verified=verifyTelegramInitData(typeof raw==='string'?raw:'',config.botToken,config.initDataMaxAgeSeconds);
      if(!config.allowedUsers.has(verified.user.id))throw new AppError(403,'beta_access','Доступ к закрытой бета-версии пока не предоставлен.');
      const body=await readJson(req);const result=await services.translateWorkDraft(verified.user.id,body);send(res,200,result);
    }catch(e){req.resume();if(res.headersSent){res.destroy();return;}if(e instanceof AppError){send(res,e.statusCode,{error:e.code,message:e.message});return;}console.error(JSON.stringify({event:'request_failed',kind:'internal_error'}));send(res,500,{error:'internal_error',message:'Сервис временно недоступен.'});}
  });
  return {server,services};
}
async function main(){
  const config=loadSuiteConfig();const require=createRequire(import.meta.url);const {Pool}=require('pg') as {Pool:new(opts:Record<string,unknown>)=>PgPoolLike};
  const pool=new Pool({connectionString:config.databaseUrl,max:8,connectionTimeoutMillis:5000,idleTimeoutMillis:30000,query_timeout:7000});
  const store=new PostgresTranslatorQuotaStore(pool,config.freeDailyQuota,config.maxDailyAttempts);
  try{await store.ready();const {server}=buildFullTmaSuiteServer({config,store});server.listen(config.port,config.host,()=>console.log('Private translator beta listening'));const stop=()=>server.close(()=>{void pool.end().finally(()=>process.exit(0));});process.once('SIGINT',stop);process.once('SIGTERM',stop);server.on('error',()=>{console.error('HTTP server startup error');void pool.end().finally(()=>process.exit(1));});}catch{await pool.end().catch(()=>{});throw new Error('Database/schema initialization failed');}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){main().catch(()=>{console.error('Startup refused: verify configuration, pg dependency and migration 003. No in-memory fallback.');process.exitCode=1;});}
