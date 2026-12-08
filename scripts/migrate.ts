import fs from 'node:fs';
import {createRequire} from 'node:module';
import {loadSuiteConfig} from '../src/core/config.ts';
import {PostgresTranslatorQuotaStore,type PgPoolLike} from '../src/core/postgres_store.ts';

// Explicit opt-in; never point this command at a shared or production database.
async function main(){
  if(process.env.TMA_BETA_DB_INIT!=='1')throw new Error('Dedicated beta database initialization requires explicit consent.');
  const config=loadSuiteConfig();
  const {Pool}=createRequire(import.meta.url)('pg') as {Pool:new(opts:Record<string,unknown>)=>PgPoolLike};
  const pool=new Pool({connectionString:config.databaseUrl,max:1,connectionTimeoutMillis:5000,statement_timeout:15000,query_timeout:20000});
  try{
    const client=await pool.connect();
    try{
      await client.query(fs.readFileSync(new URL('../migrations/003_translator_beta_usage.sql',import.meta.url),'utf8'));
    }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
    await new PostgresTranslatorQuotaStore(pool,config.freeDailyQuota,config.maxDailyAttempts).ready();
    console.log('Beta migration applied; required PostgreSQL tables accessible.');
  }finally{await pool.end();}
}
main().catch(()=>{console.error('Migration refused or failed. Check dedicated database, TMA_BETA_DB_INIT, dependencies and credentials. No secrets logged.');process.exitCode=1;});
