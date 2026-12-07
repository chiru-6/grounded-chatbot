import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";
import { generateAnswer } from "../lib/grounding.mjs";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const json = (body: unknown, status = 200) => Response.json(body, {status,headers:{'Cache-Control':'no-store'}});
      if (!import.meta.env.DEV && !request.headers.get('oai-authenticated-user-id')) return json({error:'Sign in to use this assistant.'},401);
      const secrets = env as unknown as { OPENAI_API_KEY?: string; OPENAI_MODEL?: string };
      if (url.pathname === '/api/status' && request.method === 'GET') return json({configured:!!secrets.OPENAI_API_KEY});
      if (url.pathname !== '/api/chat' || request.method !== 'POST') return json({error:'Not found'},404);
      if (request.headers.get('origin') && request.headers.get('origin') !== url.origin) return json({error:'Invalid request origin.'},403);
      if (!request.headers.get('content-type')?.includes('application/json')) return json({error:'JSON required.'},415);
      const reader=request.body?.getReader();if(!reader)return json({error:'Request body required.'},400);
      const parts:Uint8Array[]=[];let size=0;
      while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1000000){await reader.cancel();return json({error:'Request is too large.'},413);}parts.push(value);}
      const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
      let data;try{data=JSON.parse(new TextDecoder().decode(bytes));}catch{return json({error:'Invalid JSON.'},400);}
      try {return json(await generateAnswer(data,secrets.OPENAI_API_KEY,secrets.OPENAI_MODEL||'gpt-6.2-sol'));}
      catch(error){return json({error:error instanceof Error?error.message:'Unable to answer right now.'},502);}
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;
