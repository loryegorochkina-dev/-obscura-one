import { AppError, QuotaExceededError } from './errors_and_retry.ts';
export interface QueryResult<T> { rows:T[];rowCount:number|null }
export interface PgClientLike { query<T=Record<string,unknown>>(sql:string,params?:unknown[]):Promise<QueryResult<T>>;release():void }
export interface PgPoolLike { query<T=Record<string,unknown>>(sql:string,params?:unknown[]):Promise<QueryResult<T>>;connect():Promise<PgClientLike>;end():Promise<void> }
export interface UsageAndQuotaSnapshot {remainingFreeToday:number;remainingPackCredits:0;hasPaidPass:false}
export interface TranslatorQuotaStore {reserve(tgUserId:number,requestId:string):Promise<void>;finish(tgUserId:number,requestId:string,succeeded:boolean):Promise<UsageAndQuotaSnapshot>;ready():Promise<void>}
export class PostgresTranslatorQuotaStore implements TranslatorQuotaStore {
  private readonly pool:PgPoolLike;private readonly free:number;private readonly attempts:number;
  constructor(pool:PgPoolLike,free:number,attempts:number){this.pool=pool;this.free=free;this.attempts=attempts;}
  async ready():Promise<void>{await this.pool.query('SELECT tg_user_id FROM translator_beta_users LIMIT 0');await this.pool.query('SELECT request_id, status, usage_date FROM translator_beta_requests LIMIT 0');}
  private async transaction<T>(id:number,fn:(c:PgClientLike)=>Promise<T>):Promise<T>{
    const c=await this.pool.connect();try{await c.query('BEGIN');await c.query("SET LOCAL lock_timeout = '3s'");await c.query("SET LOCAL statement_timeout = '5s'");
      await c.query('INSERT INTO translator_beta_users(tg_user_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
      await c.query('SELECT tg_user_id FROM translator_beta_users WHERE tg_user_id=$1 FOR UPDATE',[id]);
      const out=await fn(c);await c.query('COMMIT');return out;
    }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
  }
  private async counts(c:PgClientLike,id:number):Promise<{used:number;attempts:number;pending:number}>{
    const r=await c.query<{used:number;attempts:number;pending:number}>(`SELECT COUNT(*) FILTER(WHERE status IN ('pending','succeeded') AND usage_date=(NOW() AT TIME ZONE 'UTC')::date)::int AS used, COUNT(*) FILTER(WHERE usage_date=(NOW() AT TIME ZONE 'UTC')::date)::int AS attempts, COUNT(*) FILTER(WHERE status='pending')::int AS pending FROM translator_beta_requests WHERE tg_user_id=$1`,[id]);
    return r.rows[0]??{used:0,attempts:0,pending:0};
  }
  async reserve(id:number,requestId:string):Promise<void>{await this.transaction(id,async c=>{
    await c.query("UPDATE translator_beta_requests SET status='failed',completed_at=NOW() WHERE tg_user_id=$1 AND status='pending' AND created_at<NOW()-INTERVAL '2 minutes'",[id]);
    const existing=await c.query('SELECT request_id FROM translator_beta_requests WHERE tg_user_id=$1 AND request_id=$2',[id,requestId]);
    if(existing.rows.length)throw new AppError(409,'duplicate_request','Этот запрос уже зарегистрирован. Проверьте результат или начните новый запрос.');
    const cnt=await this.counts(c,id);
    if(cnt.pending)throw new AppError(409,'request_in_progress','Предыдущий запрос ещё выполняется.');
    if(cnt.used>=this.free||cnt.attempts>=this.attempts)throw new QuotaExceededError();
    await c.query("INSERT INTO translator_beta_requests(tg_user_id,request_id,usage_date,status) VALUES($1,$2,(NOW() AT TIME ZONE 'UTC')::date,'pending')",[id,requestId]);
  });}
  async finish(id:number,requestId:string,succeeded:boolean):Promise<UsageAndQuotaSnapshot>{return this.transaction(id,async c=>{
    const r=await c.query("UPDATE translator_beta_requests SET status=$3,completed_at=NOW() WHERE tg_user_id=$1 AND request_id=$2 AND status='pending'",[id,requestId,succeeded?'succeeded':'failed']);
    if(r.rowCount!==1)throw new AppError(409,'request_not_pending','Статус запроса изменился.');
    const cnt=await this.counts(c,id);return {remainingFreeToday:Math.max(0,this.free-cnt.used),remainingPackCredits:0,hasPaidPass:false};
  });}
}
