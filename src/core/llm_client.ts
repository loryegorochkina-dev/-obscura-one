import { LlmUnavailableError } from './errors_and_retry.ts';
export interface LlmChatMessage { role: 'system'|'user'|'assistant'; content: string }
export interface LlmClient {
  completeJson<T>(input: {messages: LlmChatMessage[]; validate: (parsed: unknown)=>T|null}): Promise<T>;
}
export class OpenAiCompatibleLlmClient implements LlmClient {
  private readonly opts: {apiKey:string;baseUrl:string;model:string;timeoutMs:number};
  constructor(opts: {apiKey:string;baseUrl:string;model:string;timeoutMs:number}) { this.opts=opts; }
  async completeJson<T>(input:{messages:LlmChatMessage[];validate:(parsed:unknown)=>T|null}):Promise<T>{
    if (!this.opts.apiKey) throw new LlmUnavailableError();
    const controller = new AbortController(); const timer = setTimeout(()=>controller.abort(),this.opts.timeoutMs);
    try {
      const response=await fetch(`${this.opts.baseUrl.replace(/\/+$/,'')}/chat/completions`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${this.opts.apiKey}`},redirect:'error',signal:controller.signal,body:JSON.stringify({model:this.opts.model,temperature:0.2,response_format:{type:'json_object'},messages:input.messages,max_tokens:2400})});
      if (!response.ok || !response.body) { await response.body?.cancel(); throw new LlmUnavailableError(); }
      // Bound the full upstream response, including the body, under the same timeout.
      const reader=response.body.getReader(); const chunks:Uint8Array[]=[];let bytes=0;
      try { while(true){const r=await reader.read();if(r.done)break;bytes+=r.value.byteLength;if(bytes>262144){await reader.cancel();throw new LlmUnavailableError();}chunks.push(r.value);} } finally {reader.releaseLock();}
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {choices?:Array<{finish_reason?:string;message?:{content?:unknown;refusal?:unknown}}>};
      const choice=data.choices?.[0];
      if(choice?.finish_reason!=='stop'||choice.message?.refusal||typeof choice.message?.content!=='string')throw new LlmUnavailableError();
      const result=input.validate(JSON.parse(choice.message.content));
      if(result===null)throw new LlmUnavailableError();
      return result;
    }catch{throw new LlmUnavailableError();}finally{clearTimeout(timer);}
  }
}
