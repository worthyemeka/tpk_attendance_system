import {handle} from "../../../../backend/petra-node.mjs";
import {dispatchNodeRequest} from "../../../../backend/node-http-adapter.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";

async function dispatch(request){
 if(process.env.TPK_BACKEND_MODE!=="node"){
  return Response.json({error:"Route unavailable."},{status:404});
 }
 return dispatchNodeRequest(request,handle);
}

export {dispatch as GET,dispatch as POST,dispatch as PATCH,dispatch as PUT,dispatch as DELETE};
