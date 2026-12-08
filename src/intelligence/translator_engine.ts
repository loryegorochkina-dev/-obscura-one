import type { LlmClient } from '../core/llm_client.ts';
import { WORK_TRANSLATOR_SYSTEM_PROMPT, TRANSLATOR_TONE_INSTRUCTIONS, TRANSLATOR_MODIFIER_INSTRUCTIONS, type TranslatorTone,type TranslatorModifier } from './prompts_and_modes.ts';
import { ValidationError } from '../core/errors_and_retry.ts';
export interface TranslatorAuditOutput { translated_en:string; tone_evaluation:string; logic_check:{status:'ok'|'warn';notes:string[]}; syntax_notes:string[];back_translation_ru:string }
export function normalizeTranslatorTone(raw:unknown):TranslatorTone{if(raw===undefined)return 'client';if(raw==='client'||raw==='team'||raw==='boundaries'||raw==='soft')return raw;throw new ValidationError('Неизвестный тон.');}
export function normalizeTranslatorModifier(raw:unknown):TranslatorModifier{if(raw===undefined)return 'normal';if(raw==='normal'||raw==='shorter'||raw==='more_formal')return raw;throw new ValidationError('Неизвестный режим.');}
function stringValue(x:unknown,max:number):x is string{return typeof x==='string'&&x.trim().length>0&&x.length<=max;}
function stringArray(x:unknown):x is string[]{return Array.isArray(x)&&x.length<=12&&x.every(s=>typeof s==='string'&&s.length<=500);}
export function validateTranslatorOutput(raw:unknown):TranslatorAuditOutput|null{
  if(!raw||typeof raw!=='object')return null;
  const r=raw as Partial<TranslatorAuditOutput>;
  if(!stringValue(r.translated_en,24000)||!/[A-Za-z]/.test(r.translated_en)||!stringValue(r.tone_evaluation,1000)||!stringValue(r.back_translation_ru,24000)||!r.logic_check||!['ok','warn'].includes(r.logic_check.status)||!stringArray(r.logic_check.notes)||!stringArray(r.syntax_notes))return null;
  // Reject outputs predominantly in Russian (allow proper names and quotations).
  const latin=(r.translated_en.match(/[A-Za-z]/g)||[]).length,cyr=(r.translated_en.match(/[\u0400-\u052f]/g)||[]).length;
  if(cyr>latin)return null;
  return {translated_en:r.translated_en.trim(),tone_evaluation:r.tone_evaluation.trim(),logic_check:{status:r.logic_check.status,notes:r.logic_check.notes},syntax_notes:r.syntax_notes,back_translation_ru:r.back_translation_ru.trim()};
}
export async function runTranslatorEngine(llm:LlmClient,input:{draftRu:string;tone:TranslatorTone;modifier:TranslatorModifier}):Promise<TranslatorAuditOutput>{
  const result=await llm.completeJson<TranslatorAuditOutput>({messages:[{role:'system',content:WORK_TRANSLATOR_SYSTEM_PROMPT},{role:'user',content:JSON.stringify({tone:TRANSLATOR_TONE_INSTRUCTIONS[input.tone],modifier:TRANSLATOR_MODIFIER_INSTRUCTIONS[input.modifier],source_ru:input.draftRu})}],validate:validateTranslatorOutput});
  const sourceNumbers = [...new Set(input.draftRu.match(/\d+/g) ?? [])];
  const outputNumbers = new Set(result.translated_en.match(/\d+/g) ?? []);
  const missing = sourceNumbers.filter(n => !outputNumbers.has(n));
  if (missing.length) {
    result.logic_check.status = 'warn';
    result.logic_check.notes.push(`Проверьте числа из исходника: ${missing.join(', ')}. Возможно, они записаны иначе или пропущены.`);
  }
  return result;
}
