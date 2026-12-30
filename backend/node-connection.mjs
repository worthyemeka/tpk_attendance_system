import {supabaseRootCA} from "./node-supabase-ca.mjs";
export const petraProjectRef="jxrlraznobohpqjldfwq";
export function nodeConnectionOptions(env=process.env){
 const common={ssl:{ca:supabaseRootCA,rejectUnauthorized:true},max:2,connectionTimeoutMillis:5000,idleTimeoutMillis:10000};
 if(env.TPK_POSTGRES_PASSWORD){
  return {...common,host:"aws-1-eu-west-1.pooler.supabase.com",port:6543,database:"postgres",
   user:"tpk_node_app."+petraProjectRef,password:env.TPK_POSTGRES_PASSWORD};
 }
 if(!env.TPK_POSTGRES_URL)throw Error("Database connection is not configured.");
 const url=new URL(env.TPK_POSTGRES_URL);
 const direct=url.hostname==="db."+petraProjectRef+".supabase.co"&&url.username==="tpk_node_app";
 const pooled=url.hostname==="aws-1-eu-west-1.pooler.supabase.com"&&url.username==="tpk_node_app."+petraProjectRef;
 if(!["postgres:","postgresql:"].includes(url.protocol)||(!direct&&!pooled)||!url.password||url.pathname!=="/postgres"){
  throw Error("Database connection is not valid for the Petra application role.");
 }
 // Never let connection-string options override certificate verification.
 url.search="";
 return {...common,connectionString:url.href};
}
