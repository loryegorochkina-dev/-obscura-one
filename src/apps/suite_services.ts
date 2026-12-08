import { AppError, ValidationError } from '../core/errors_and_retry.ts';
import type { LlmClient } from '../core/llm_client.ts';
import type { TranslatorQuotaStore } from '../core/postgres_store.ts';
import {normalizeTranslatorTone,normalizeTranslatorModifier,runTranslatorEngine} from '../intelligence/translator_engine.ts';
export class SuiteApplicationServices {
  private readonly store:TranslatorQuotaStore;private readonly llm:LlmClient;private inFlight=0;
  constructor(deps:{store:TranslatorQuotaStore;llm:LlmClient}){this.store=deps.store;this.llm=deps.llm;}
  async translateWorkDraft(tgUserId:number,input:Record<string,unknown>){
    const draft=typeof input.draft_ru==='string'?input.draft_ru.trim():'';
    if(!draft||draft.length>6000)throw new ValidationError('Введите от 1 до 6000 символов.');
    const requestId=input.request_id;
    if(typeof requestId!=='string'||!(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)))throw new ValidationError('Некорректный идентификатор запроса.');
    const tone=normalizeTranslatorTone(input.tone),modifier=normalizeTranslatorModifier(input.modifier);
    if(this.inFlight>=4)throw new AppError(503,'busy','Сервис занят. Повторите немного позже.');
    this.inFlight++;try{
      await this.store.reserve(tgUserId,requestId);
      let audit;try{audit=await runTranslatorEngine(this.llm,{draftRu:draft,tone,modifier});}catch(e){await this.store.finish(tgUserId,requestId,false);throw e;}
      const quota=await this.store.finish(tgUserId,requestId,true);
      return {audit,translated_en:audit.translated_en,quota,request_id:requestId};
    }finally{this.inFlight--;}
  }
}
