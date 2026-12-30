import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command, HeadObjectCommand, ListBucketsCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { storageTargets, type StorageTarget } from "./storageConfig.js";

// ערכים שהודבקו ב-Vercel עם רווח, ירידת שורה או מירכאות גורמים ל-InvalidAccessKeyId, ולכן מנקים אותם.
const env=(name:string)=>String(process.env[name]||"").trim().replace(/^["']|["']$/g,"").trim();
const secret=env("VOICEMASTER_SESSION_SECRET");

export type StorageErrorCode="STORAGE_NOT_CONFIGURED"|"STORAGE_CREDENTIALS"|"STORAGE_BUCKET"|"STORAGE_UNAVAILABLE";
/** האחסון אינו זמין. שונה מ"המשתמש לא מחובר" ומ"הקובץ לא קיים", ולכן מוחזר כ-503. */
export class StorageError extends Error{
  code:StorageErrorCode;cause?:unknown;
  constructor(code:StorageErrorCode,message:string,cause?:unknown){super(message);this.name="StorageError";this.code=code;this.cause=cause;}
}
const CREDENTIAL_ERRORS=new Set(["InvalidAccessKeyId","SignatureDoesNotMatch","AccessDenied","ExpiredToken","InvalidToken","TokenRefreshRequired"]);
const REQUIRED=["HF_STORAGE_NAMESPACE","HF_STORAGE_BUCKET","VOICEMASTER_SESSION_SECRET","HF_S3_ACCESS_KEY_ID","HF_S3_SECRET_ACCESS_KEY"];
function assertConfigured(){const missing=REQUIRED.filter(n=>!env(n));if(missing.length)throw new StorageError("STORAGE_NOT_CONFIGURED",`Missing environment variables: ${missing.join(", ")}`);}

type Connection={s3:S3Client;target:StorageTarget};
const connect=(target:StorageTarget):Connection=>({target,s3:new S3Client({region:env("HF_S3_REGION")||"us-east-1",endpoint:target.endpoint,forcePathStyle:true,requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED",credentials:{accessKeyId:env("HF_S3_ACCESS_KEY_ID"),secretAccessKey:env("HF_S3_SECRET_ACCESS_KEY")}})});
/** Hugging Face מחזירים NoSuchKey גם כשה-Bucket עצמו לא קיים, ורק ההודעה מבדילה. בלבול בין השניים מסתיר תקלה. */
export const isBucketMissing=(e:any)=>e?.name==="NoSuchBucket"||/(repository|bucket|namespace) not found/i.test(String(e?.message||""));
const isNotFound=(e:any)=>!isBucketMissing(e)&&(e?.name==="NoSuchKey"||e?.name==="NotFound"||e?.$metadata?.httpStatusCode===404);
let connection:Promise<Connection>|null=null;
async function findConnection():Promise<Connection>{
  assertConfigured();
  const options=storageTargets(process.env).map(connect);
  for(const option of options){
    try{await option.s3.send(new ListObjectsV2Command({Bucket:option.target.bucket,MaxKeys:1}));return option;}
    catch(error){if(!isBucketMissing(error))throw classify(error);}
  }
  // השמות אינם סודיים, והם נכתבים ליומן השרת בלבד כדי שאפשר יהיה לראות מה לא תואם.
  const visible=await Promise.all(options.map(async o=>{try{const r=await o.s3.send(new ListBucketsCommand({}));return `${o.target.namespace}: [${(r.Buckets||[]).map(b=>b.Name).join(", ")}]`;}catch(e:any){return `${o.target.namespace}: ${e?.name||"error"}`;}}));
  throw new StorageError("STORAGE_BUCKET",`The bucket was not found. Tried ${options.map(o=>`${o.target.namespace}/${o.target.bucket}`).join(", ")||"nothing: HF_STORAGE_BUCKET is not a valid name"}. Buckets this key can see: ${visible.join("; ")}. Create the bucket at https://huggingface.co/new-bucket or fix HF_STORAGE_NAMESPACE and HF_STORAGE_BUCKET in Vercel, then redeploy.`);
}
function getConnection(){return connection??=findConnection().catch(error=>{connection=null;throw error;});}
/** רמז לסיבה שהמפתח נדחה, לפי הצורה בלבד. הערך עצמו לעולם לא נכתב ליומן. */
export function credentialHint(){
  const id=env("HF_S3_ACCESS_KEY_ID"),key=env("HF_S3_SECRET_ACCESS_KEY");
  if(id.startsWith("hf_"))return "HF_S3_ACCESS_KEY_ID holds a regular Hugging Face token (hf_...), not an S3 access key ID (HFAK...)";
  if(key.startsWith("HFAK"))return "the access key ID and the secret look swapped";
  if(!id.startsWith("HFAK"))return "HF_S3_ACCESS_KEY_ID does not start with HFAK, so it is not a Hugging Face S3 key";
  return "the key format is valid, so the key was revoked, or its token was deleted or refreshed";
}
/** מסווג תקלת תשתית תמיד באותה צורה. */
function classify(error:any):StorageError{
  if(error instanceof StorageError)return error;
  const name=String(error?.name||error?.Code||"UnknownError");
  if(CREDENTIAL_ERRORS.has(name))return new StorageError("STORAGE_CREDENTIALS",`Hugging Face S3 rejected the configured credentials (${name}): ${credentialHint()}. Generate new S3 credentials at https://huggingface.co/settings/tokens, update HF_S3_ACCESS_KEY_ID and HF_S3_SECRET_ACCESS_KEY in Vercel, then redeploy.`,error);
  if(isBucketMissing(error)){connection=null;return new StorageError("STORAGE_BUCKET","The storage bucket no longer exists or the key lost access to it.",error);}
  return new StorageError("STORAGE_UNAVAILABLE",`Storage request failed (${name}): ${error?.message||"unknown"}`,error);
}
/** כל פנייה לאחסון עוברת כאן. ה-Bucket מתווסף לפקודה אחרי שנמצא. */
async function send(build:(bucket:string)=>any):Promise<any>{
  const{s3,target}=await getConnection();
  try{return await s3.send(build(target.bucket));}
  catch(error:any){if(isNotFound(error))throw error;throw classify(error);}
}
/** בודק שה-Bucket קיים ונגיש. קובץ חסר אינו תקלה, Bucket חסר כן. */
export async function checkStorage(){await send(Bucket=>new ListObjectsV2Command({Bucket,MaxKeys:1}));}
/** תשובת שגיאה אחידה לכל נקודות הקצה, בלי לחשוף פרטי תשתית לדפדפן. */
export function sendFailure(res:any,scope:string,error:any,extra:Record<string,unknown>={}){
  if(error instanceof StorageError){
    console.error(`[VoiceMaster][${scope}][STORAGE] ${error.code}: ${error.message}`);
    res.setHeader("Retry-After","60");
    return res.status(503).json({error:"שרת החשבונות אינו זמין כרגע. אפשר להמשיך ליצור ולערוך במצב מקומי, והעבודה תישמר בדפדפן.",code:error.code,...extra});
  }
  if(error instanceof AccessError)return res.status(403).json({error:error.message,code:error.code,reason:error.reason,...(error.until?{until:error.until}:{}),...(error.feature?{feature:error.feature}:{})});
  if(error instanceof SyntaxError)return res.status(400).json({error:"הבקשה אינה תקינה",code:"BAD_REQUEST"});
  console.error(`[VoiceMaster][${scope}][ERROR]`,error?.stack||error);
  return res.status(500).json({error:"אירעה שגיאה בשרת. נסו שוב בעוד רגע.",code:"INTERNAL"});
}

function sessionSecret(){if(!secret)throw new StorageError("STORAGE_NOT_CONFIGURED","Missing environment variables: VOICEMASTER_SESSION_SECRET");return secret;}
export function signSession(id:string){return `${id}.${createHmac("sha256",sessionSecret()).update(id).digest("hex")}`;}
export function verifySession(value:string|undefined){if(!value)return null;const[id,sig]=value.split(".");if(!id||!sig||!/^[a-f0-9-]{36}$/.test(id)||!/^[a-f0-9]{64}$/.test(sig))return null;const expected=createHmac("sha256",sessionSecret()).update(id).digest("hex");try{return timingSafeEqual(Buffer.from(sig),Buffer.from(expected))?id:null;}catch{return null;}}
export function getSession(req:any,res:any){const cookies=String(req.headers?.cookie||"");const existing=verifySession(cookies.match(/(?:^|;\s*)vm_session=([^;]+)/)?.[1]);if(existing)return existing;const id=randomUUID();res.setHeader("Set-Cookie",`vm_session=${signSession(id)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`);return id;}

export const key=(userId:string,suffix:string)=>`users/${userId}/${suffix}`;
export const statsKey="_system/stats.json";
export const usersKey="_system/users.json";
export const profileKey=(userId:string)=>key(userId,"profile.json");
/** הקול האחרון בכל ספק. בקובץ נפרד מהפרופיל, כדי ששמירה שלו לא תדרוס עדכון אחר של הפרופיל. */
export const voicesKey=(userId:string)=>key(userId,"voices.json");
export const avatarKey=(userId:string,extension:string)=>key(userId,`avatar.${extension}`);

export function canonicalUsername(value:string){return value.trim().replace(/\s+/g,"-").toLocaleLowerCase("he-IL");}
export function displayUsername(value:string){return value.trim().replace(/-/g," ").replace(/\s+/g," ");}
export function seededAdminUsername(value:string){const c=canonicalUsername(value);return c===canonicalUsername("מייבין במקצת")||c===canonicalUsername("אריה AI");}
export function effectiveRole(profile:any):"user"|"admin"{return profile?.role==="admin"?"admin":profile?.role==="user"?"user":seededAdminUsername(profile?.username||"")?"admin":"user";}

const sign=(payload:string)=>createHmac("sha256",sessionSecret()).update(payload).digest("hex");
export function signAuth(userId:string,issuedAt=Date.now()){const payload=Buffer.from(JSON.stringify({userId,iat:issuedAt})).toString("base64url");return `${payload}.${sign(payload)}`;}
/** ההתחברות שבעוגייה. עוגיות ישנות בלי זמן הנפקה תקפות, עד שהמשתמש מחליף סיסמה. */
export function readAuth(req:any):{userId:string;issuedAt:number}|null{
  const raw=String(req.headers?.cookie||"").match(/(?:^|;\s*)vm_auth=([^;]+)/)?.[1];if(!raw)return null;
  const[payload,sig]=raw.split(".");if(!payload||!sig)return null;
  const expected=sign(payload);
  if(!/^[a-f0-9]{64}$/.test(sig)||!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))return null;
  try{const parsed=JSON.parse(Buffer.from(payload,"base64url").toString());return typeof parsed.userId==="string"?{userId:parsed.userId,issuedAt:Number(parsed.iat)||0}:null;}catch{return null;}
}
/** מאמת את עוגיית ההתחברות בלבד (ללא פנייה לאחסון, ובלי לבדוק חסימה). */
export const authenticatedUserId=(req:any):string|null=>readAuth(req)?.userId??null;

// ───────────── חסימות והגבלות ─────────────

/** הפעולות שמנהל יכול לחסום למשתמש. */
export const FEATURES=["narration","podcast","story","music","studio","agent","phone","community","contact"] as const;
export type Feature=typeof FEATURES[number];
export interface Restriction{reason:string;at:string;by:string;until?:string}
/** נשמר בקובץ נפרד מהפרופיל, כדי שעדכון של הפרופיל לא יוכל לדרוס חסימה. */
export interface Access{blocked?:Restriction;features?:Partial<Record<Feature,Restriction>>;/** התחברויות שהונפקו לפני הרגע הזה בוטלו */sessionsFrom?:number}
export const accessKey=(userId:string)=>key(userId,"access.json");
export class AccessError extends Error{constructor(readonly code:"BLOCKED"|"RESTRICTED",message:string,readonly reason:string,readonly until?:string,readonly feature?:Feature){super(message);}}
const active=(r?:Restriction)=>!!r&&!(r.until&&Date.parse(r.until)<=Date.now());
/** מה שתקף עכשיו. הגבלה שהזמן שלה עבר אינה נספרת. */
export function activeAccess(access:Access|null):{blocked?:Restriction;features:Partial<Record<Feature,Restriction>>}{
  return{...(active(access?.blocked)?{blocked:access!.blocked}:{}),features:Object.fromEntries(Object.entries(access?.features??{}).filter(([,r])=>active(r)))};
}
export function assertAllowed(access:Access|null,feature?:Feature,allowBlocked=false){
  const now=activeAccess(access);
  if(now.blocked&&!allowBlocked)throw new AccessError("BLOCKED","החשבון חסום לשימוש באתר.",now.blocked.reason,now.blocked.until);
  const limit=feature&&now.features[feature];
  if(limit)throw new AccessError("RESTRICTED","הפעולה הזו נחסמה בחשבון שלכם על ידי הנהלת האתר.",limit.reason,limit.until,feature);
}

/** null = לא מחובר. תקלת אחסון נזרקת הלאה, כדי שלא תוצג למשתמש כניתוק. חשבון חסום או פעולה חסומה נזרקים כ-AccessError. */
export async function requireUser(req:any,options:{feature?:Feature;allowBlocked?:boolean}={}){
  const auth=readAuth(req);if(!auth)return null;
  const[profile,access]=await Promise.all([getJson<any>(profileKey(auth.userId)),getJson<Access>(accessKey(auth.userId))]);
  if(!profile||auth.issuedAt<(access?.sessionsFrom??0))return null;
  assertAllowed(access,options.feature,options.allowBlocked);
  return{...profile,role:effectiveRole(profile),issuedAt:auth.issuedAt};
}
export async function requireAdmin(req:any){const user=await requireUser(req);return user?.role==="admin"?user:null;}

export async function putJson(objectKey:string,value:unknown){await send(Bucket=>new PutObjectCommand({Bucket,Key:objectKey,Body:JSON.stringify(value),ContentType:"application/json; charset=utf-8"}));}
export async function getJson<T>(objectKey:string):Promise<T|null>{try{const result=await send(Bucket=>new GetObjectCommand({Bucket,Key:objectKey}));const text=await result.Body?.transformToString();return text?JSON.parse(text) as T:null;}catch(error:any){if(isNotFound(error))return null;throw error;}}
export async function getObject(objectKey:string){return send(Bucket=>new GetObjectCommand({Bucket,Key:objectKey}));}
export async function putObject(objectKey:string,body:Buffer,contentType:string){await send(Bucket=>new PutObjectCommand({Bucket,Key:objectKey,Body:body,ContentType:contentType}));}
export async function objectExists(objectKey:string){try{await send(Bucket=>new HeadObjectCommand({Bucket,Key:objectKey}));return true;}catch(error:any){if(isNotFound(error))return false;throw error;}}
export async function signedUpload(objectKey:string,contentType:string){const{s3,target}=await getConnection();return getSignedUrl(s3,new PutObjectCommand({Bucket:target.bucket,Key:objectKey,ContentType:contentType}),{expiresIn:900});}
export async function signedDownload(objectKey:string){const{s3,target}=await getConnection();return getSignedUrl(s3,new GetObjectCommand({Bucket:target.bucket,Key:objectKey}),{expiresIn:3600});}
export async function removeObject(objectKey:string){await send(Bucket=>new DeleteObjectCommand({Bucket,Key:objectKey}));}
export async function listKeys(prefix:string,max=20_000){
  const keys:string[]=[];let token:string|undefined;
  do{const result:any=await send(Bucket=>new ListObjectsV2Command({Bucket,Prefix:prefix,...(token?{ContinuationToken:token}:{})}));for(const i of result.Contents||[])if(i.Key)keys.push(i.Key);token=result.IsTruncated?result.NextContinuationToken:undefined;}while(token&&keys.length<max);
  return keys;
}
export async function ensureProfile(userId:string){if(await objectExists(profileKey(userId)))return false;await putJson(profileKey(userId),{userId,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),role:"user"});return true;}
export const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jerusalem"}).format(new Date());
export async function updateStats(delta:Record<string,number>){
  const current=(await getJson<Record<string,any>>(statsKey))||{users:0,voiceoversCreated:0,voiceoversToday:0,totalCharacters:0};
  for(const[n,a]of Object.entries(delta))current[n]=Number(current[n]||0)+a;
  if(delta.voiceoversCreated){const day=today();current.voiceoversToday=(current.day===day?Number(current.voiceoversToday||0):0)+delta.voiceoversCreated;current.day=day;}
  current.lastUpdated=new Date().toISOString();await putJson(statsKey,current);return current;
}

/** הצפנה של עוגייה זמנית (AES-256-GCM), כדי שהדפדפן יחזיק אותה בלי שאפשר יהיה לקרוא או לשנות אותה. */
const sealKey=()=>createHash("sha256").update(`voicemaster-seal:${sessionSecret()}`).digest();
export function seal(value:object,seconds:number):string{const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",sealKey(),iv),body=Buffer.concat([c.update(JSON.stringify({...value,exp:Date.now()+seconds*1000}),"utf8"),c.final()]);return Buffer.concat([iv,c.getAuthTag(),body]).toString("base64url");}
export function unseal<T>(value:string|undefined):T|null{try{const b=Buffer.from(String(value||""),"base64url"),d=createDecipheriv("aes-256-gcm",sealKey(),b.subarray(0,12));d.setAuthTag(b.subarray(12,28));const data=JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString("utf8"));return data.exp>Date.now()?data:null;}catch{return null;}}
export const readCookie=(req:any,name:string)=>String(req.headers?.cookie||"").split(/;\s*/).find(c=>c.startsWith(`${name}=`))?.slice(name.length+1);
