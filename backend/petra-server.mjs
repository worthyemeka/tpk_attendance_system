import {createServer} from "node:http";
import {handle} from "./petra-node.mjs";

createServer((req,res)=>{
 handle(req,res).catch(error=>{
  if(res.headersSent)return res.end();
  res.writeHead(error instanceof SyntaxError?400:503,{"Content-Type":"application/json","Cache-Control":"no-store"});
  res.end(JSON.stringify({error:"Could not process this request."}));
 });
}).listen(8100,"127.0.0.1");
