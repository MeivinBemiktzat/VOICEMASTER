import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

// ערכים שהודבקו ב-Vercel עם רווח, ירידת שורה או מירכאות גורמים ל-InvalidAccessKeyId, ולכן מנקים אותם.
const env=(name:string)=>String(process.env[name]||"").trim().replace(/^["']|["']$/g,"").trim();
const secret=env("VOICEMASTER_SESSION_SECRET");
const bucket=env("HF_STORAGE_BUCKET");

export type StorageErrorCode="STORAGE_NOT_CONFIGURED"|"STORAGE_CREDENTIALS"|"STORAGE_UNAVAILABLE";
/** האחסון אינו זמין. שונה מ"המשתמש לא מחובר" ומ"הקובץ לא קיים", ולכן מוחזר כ-503. */
export class StorageError extends Error{
  code:StorageErrorCode;cause?:unknown;
  constructor(code:StorageErrorCode,message:string,cause?:unknown){super(message);this.name="StorageError";this.code=code;this.cause=cause;}
}
const CREDENTIAL_ERRORS=new Set(["InvalidAccessKeyId","SignatureDoesNotMatch","AccessDenied","ExpiredToken","InvalidToken","TokenRefreshRequired"]);
const REQUIRED=["HF_STORAGE_NAMESPACE","HF_STORAGE_BUCKET","VOICEMASTER_SESSION_SECRET","HF_S3_ACCESS_KEY_ID","HF_S3_SECRET_ACCESS_KEY"];
function assertConfigured(){const missing=REQUIRED.filter(n=>!env(n));if(missing.length)throw new StorageError("STORAGE_NOT_CONFIGURED",`Missing environment variables: ${missing.join(", ")}`);}

let client:S3Client|null=null;
function getClient(){
  assertConfigured();
  if(!client){
    const endpoint=(env("HF_S3_ENDPOINT")||"https://s3.hf.co").replace(/\/+$/,"");
    client=new S3Client({region:env("HF_S3_REGION")||"us-east-1",endpoint:`${endpoint}/${env("HF_STORAGE_NAMESPACE")}`,forcePathStyle:true,requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED",credentials:{accessKeyId:env("HF_S3_ACCESS_KEY_ID"),secretAccessKey:env("HF_S3_SECRET_ACCESS_KEY")}});
  }
  return client;
}
const isNotFound=(e:any)=>e?.name==="NoSuchKey"||e?.name==="NotFound"||(e?.$metadata?.httpStatusCode===404&&e?.name!=="NoSuchBucket");
/** רמז לסיבה שהמפתח נדחה, לפי הצורה בלבד. הערך עצמו לעולם לא נכתב ליומן. */
export function credentialHint(){
  const id=env("HF_S3_ACCESS_KEY_ID"),key=env("HF_S3_SECRET_ACCESS_KEY");
  if(id.startsWith("hf_"))return "HF_S3_ACCESS_KEY_ID holds a regular Hugging Face token (hf_...), not an S3 access key ID (HFAK...)";
  if(key.startsWith("HFAK"))return "the access key ID and the secret look swapped";
  if(!id.startsWith("HFAK"))return "HF_S3_ACCESS_KEY_ID does not start with HFAK, so it is not a Hugging Face S3 key";
  return "the key format is valid, so the key was revoked, or its token was deleted or refreshed";
}
/** כל פנייה לאחסון עוברת כאן, כדי שתקלת תשתית תסווג תמיד באותה צורה. */
async function send(command:any):Promise<any>{
  const s3=getClient();
  try{return await s3.send(command);}
  catch(error:any){
    if(isNotFound(error))throw error;
    const name=String(error?.name||error?.Code||"UnknownError");
    if(CREDENTIAL_ERRORS.has(name))throw new StorageError("STORAGE_CREDENTIALS",`Hugging Face S3 rejected the configured credentials (${name}): ${credentialHint()}. Generate new S3 credentials at https://huggingface.co/settings/tokens, update HF_S3_ACCESS_KEY_ID and HF_S3_SECRET_ACCESS_KEY in Vercel, then redeploy.`,error);
    throw new StorageError("STORAGE_UNAVAILABLE",`Storage request failed (${name}): ${error?.message||"unknown"}`,error);
  }
}
/** תשובת שגיאה אחידה לכל נקודות הקצה, בלי לחשוף פרטי תשתית לדפדפן. */
export function sendFailure(res:any,scope:string,error:any,extra:Record<string,unknown>={}){
  if(error instanceof StorageError){
    console.error(`[VoiceMaster][${scope}][STORAGE] ${error.code}: ${error.message}`);
    res.setHeader("Retry-After","60");
    return res.status(503).json({error:"שרת החשבונות אינו זמין כרגע. אפשר להמשיך ליצור ולערוך במצב מקומי, והעבודה תישמר בדפדפן.",code:error.code,...extra});
  }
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
export const avatarKey=(userId:string,extension:string)=>key(userId,`avatar.${extension}`);

export function canonicalUsername(value:string){return value.trim().replace(/\s+/g,"-").toLocaleLowerCase("he-IL");}
export function displayUsername(value:string){return value.trim().replace(/-/g," ").replace(/\s+/g," ");}
export function seededAdminUsername(value:string){const c=canonicalUsername(value);return c===canonicalUsername("מייבין במקצת")||c===canonicalUsername("אריה AI");}
export function effectiveRole(profile:any):"user"|"admin"{return profile?.role==="admin"?"admin":profile?.role==="user"?"user":seededAdminUsername(profile?.username||"")?"admin":"user";}

const sign=(payload:string)=>createHmac("sha256",sessionSecret()).update(payload).digest("hex");
export function signAuth(userId:string){const payload=Buffer.from(JSON.stringify({userId})).toString("base64url");return `${payload}.${sign(payload)}`;}
/** מאמת את עוגיית ההתחברות בלבד (ללא פנייה לאחסון). */
export function authenticatedUserId(req:any):string|null{
  const raw=String(req.headers?.cookie||"").match(/(?:^|;\s*)vm_auth=([^;]+)/)?.[1];if(!raw)return null;
  const[payload,sig]=raw.split(".");if(!payload||!sig)return null;
  const expected=sign(payload);
  if(!/^[a-f0-9]{64}$/.test(sig)||!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))return null;
  try{const parsed=JSON.parse(Buffer.from(payload,"base64url").toString());return typeof parsed.userId==="string"?parsed.userId:null;}catch{return null;}
}
/** null = לא מחובר. תקלת אחסון נזרקת הלאה, כדי שלא תוצג למשתמש כניתוק. */
export async function requireUser(req:any){
  const userId=authenticatedUserId(req);if(!userId)return null;
  const profile=await getJson<any>(profileKey(userId));
  return profile?{...profile,role:effectiveRole(profile)}:null;
}
export async function requireAdmin(req:any){const user=await requireUser(req);return user?.role==="admin"?user:null;}

export async function putJson(objectKey:string,value:unknown){await send(new PutObjectCommand({Bucket:bucket,Key:objectKey,Body:JSON.stringify(value),ContentType:"application/json; charset=utf-8"}));}
export async function getJson<T>(objectKey:string):Promise<T|null>{try{const result=await send(new GetObjectCommand({Bucket:bucket,Key:objectKey}));const text=await result.Body?.transformToString();return text?JSON.parse(text) as T:null;}catch(error:any){if(isNotFound(error))return null;throw error;}}
export async function getObject(objectKey:string){return send(new GetObjectCommand({Bucket:bucket,Key:objectKey}));}
export async function putObject(objectKey:string,body:Buffer,contentType:string){await send(new PutObjectCommand({Bucket:bucket,Key:objectKey,Body:body,ContentType:contentType}));}
export async function objectExists(objectKey:string){try{await send(new HeadObjectCommand({Bucket:bucket,Key:objectKey}));return true;}catch(error:any){if(isNotFound(error))return false;throw error;}}
export async function signedUpload(objectKey:string,contentType:string){return getSignedUrl(getClient(),new PutObjectCommand({Bucket:bucket,Key:objectKey,ContentType:contentType}),{expiresIn:900});}
export async function signedDownload(objectKey:string){return getSignedUrl(getClient(),new GetObjectCommand({Bucket:bucket,Key:objectKey}),{expiresIn:3600});}
export async function removeObject(objectKey:string){await send(new DeleteObjectCommand({Bucket:bucket,Key:objectKey}));}
export async function listKeys(prefix:string){const result=await send(new ListObjectsV2Command({Bucket:bucket,Prefix:prefix}));return(result.Contents||[]).map((i:any)=>i.Key).filter(Boolean) as string[];}
export async function ensureProfile(userId:string){if(await objectExists(profileKey(userId)))return false;await putJson(profileKey(userId),{userId,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),role:"user"});return true;}
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jerusalem"}).format(new Date());
export async function updateStats(delta:Record<string,number>){
  const current=(await getJson<Record<string,any>>(statsKey))||{users:0,voiceoversCreated:0,voiceoversToday:0,totalCharacters:0};
  for(const[n,a]of Object.entries(delta))current[n]=Number(current[n]||0)+a;
  if(delta.voiceoversCreated){const day=today();current.voiceoversToday=(current.day===day?Number(current.voiceoversToday||0):0)+delta.voiceoversCreated;current.day=day;}
  current.lastUpdated=new Date().toISOString();await putJson(statsKey,current);return current;
}
