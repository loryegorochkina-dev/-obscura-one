// Run ONLY against an explicitly designated test PostgreSQL database.
// Creates and drops an isolated random schema; never uses application data.
import assert from 'node:assert/strict';import crypto from 'node:crypto';import {createRequire} from 'node:module';import fs from 'node:fs';import {PostgresTranslatorQuotaStore,type PgPoolLike} from '../src/core/postgres_store.ts';
const url=process.env.TEST_DATABASE_URL;if(!url||process.env.TMA_RUN_PG_TEST!=='1')throw new Error('Dedicated TEST_DATABASE_URL and TMA_RUN_PG_TEST=1 required');
const {Pool}=createRequire(import.meta.url)('pg') as {Pool:new(opts:Record<string,unknown>)=>PgPoolLike};
const schema='translator_beta_test_'+crypto.randomUUID().replace(/-/g,'');const admin=new Pool({connectionString:url});
let pool:PgPoolLike|undefined;
try{
 await admin.query(`CREATE SCHEMA ${schema}`);pool=new Pool({connectionString:url,options:`-c search_path=${schema}`,max:8});
 await pool.query(fs.readFileSync(new URL('../migrations/003_translator_beta_usage.sql',import.meta.url),'utf8'));
 const s=new PostgresTranslatorQuotaStore(pool,2,5);await s.ready();
 const ids=Array.from({length:4},()=>crypto.randomUUID());const concurrent=await Promise.allSettled(ids.map(id=>s.reserve(101,id)));assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
 const first=ids[concurrent.findIndex(x=>x.status==='fulfilled')]!;assert.equal((await s.finish(101,first,true)).remainingFreeToday,1);
 await assert.rejects(s.reserve(101,first));const failed=crypto.randomUUID();await s.reserve(101,failed);assert.equal((await s.finish(101,failed,false)).remainingFreeToday,1);
 const last=crypto.randomUUID();await s.reserve(101,last);assert.equal((await s.finish(101,last,true)).remainingFreeToday,0);await assert.rejects(s.reserve(101,crypto.randomUUID()));
 // Restart store instance on same PostgreSQL schema; quota must persist.
 const restarted=new PostgresTranslatorQuotaStore(pool,2,5);await assert.rejects(restarted.reserve(101,crypto.randomUUID()));await restarted.reserve(102,first);assert.equal((await restarted.finish(102,first,true)).remainingFreeToday,1);
 console.log('PASS: PostgreSQL schema, concurrent reservations, failure release, duplicate IDs, restart persistence, user isolation');
}finally{await pool?.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();}
