import {Readable} from "node:stream";

// Adapt a Next.js Request to the same handler used by the local Node server.
export async function dispatchNodeRequest(request,handler){
 const headers=Object.fromEntries(request.headers.entries());
 const url=new URL(request.url);
 const req=request.body?Readable.fromWeb(request.body):Readable.from([]);
 req.method=request.method;
 req.url=url.pathname+url.search;
 req.headers=headers;
 let status=503,responseHeaders={},payload="";
 const res={
  writeHead(code,values){status=code;responseHeaders=values||{};},
  end(value=""){payload=value;}
 };
 try{
  await handler(req,res);
  return new Response(payload,{status,headers:responseHeaders});
 }catch(error){
  return Response.json({error:"Could not process this request."},{
   status:error instanceof SyntaxError?400:503,headers:{"Cache-Control":"no-store"}
  });
 }
}
