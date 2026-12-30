import type { VercelRequest,VercelResponse } from "@vercel/node";
import { randomUUID,scryptSync,randomBytes,timingSafeEqual } from "node:crypto";
import { getJson,putJson,putObject,removeObject,profileKey,avatarKey,usersKey,canonicalUsername,displayUsername,seededAdminUsername,effectiveRole,getObject,authenticatedUserId,updateStats,sendFailure,requireAdmin,requireUser,accessKey,activeAccess,assertAllowed,FEATURES,type Access,type Feature } from "./_lib/storage.js";
import { authCookie,publicUser,type Profile,type UserIndex } from "./_lib/accounts.js";
import { clearAttempts,failedAttempt,waitMinutes } from "./_lib/limits.js";
import { cleanDetails,readDetails,saveDetails } from "./_lib/details.js";

export const config = { api: { bodyParser: false } };
function send(res:VercelResponse,status:number,body:unknown){return res.status(status).json(body);}
function hashPassword(password:string,salt:string){return scryptSync(password,salt,64).toString("hex");}
const matches=(password:string,account:{salt?:string;hash?:string})=>{if(!account.salt||!account.hash)return false;const actual=Buffer.from(hashPassword(password,account.salt),"hex"),expected=Buffer.from(account.hash,"hex");return actual.length===expected.length&&timingSafeEqual(actual,expected);};
/** מה שהדפדפן צריך לדעת על המשתמש: גם אילו פעולות חסומות לו ולמה, והאם יש לו סיסמה. */
const FRESH=15*60_000;
async function accountView(profile:Profile,access:Access|null,hasPassword?:boolean){const features=activeAccess(access).features;return{...publicUser(profile),...(Object.keys(features).length?{restrictions:Object.fromEntries(Object.entries(features).map(([k,v])=>[k,{reason:v!.reason,until:v!.until}]))}:{}),...(hasPassword===undefined?{}:{hasPassword})};}
function setAuth(res:VercelResponse,userId:string){res.setHeader("Set-Cookie",authCookie(userId));}
function clearAuth(res:VercelResponse){res.setHeader("Set-Cookie","vm_auth=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");}
async function rawBody(req:VercelRequest):Promise<Buffer>{
 const body=(req as any).body;
 if(Buffer.isBuffer(body))return body;
 if(body instanceof Uint8Array)return Buffer.from(body);
 if(body instanceof ArrayBuffer)return Buffer.from(body);
 if(typeof body==="string")return Buffer.from(body);
 if(body&&typeof body==="object")return Buffer.from(JSON.stringify(body));
 const chunks:Buffer[]=[];
 for await (const chunk of req as any) chunks.push(Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk));
 return Buffer.concat(chunks);
}
async function bodyJson(req:VercelRequest){const bytes=await rawBody(req);if(!bytes.length)return {};return JSON.parse(bytes.toString("utf8"));}
/** מזהה מאומת מהעוגייה, כדי שהדפדפן ימשיך לעבוד עם הנתונים המקומיים בזמן תקלה. */
function safeUserId(req:VercelRequest){try{return authenticatedUserId(req)||undefined;}catch{return undefined;}}
async function migrateAvatar(p:Profile){const old=(p as any).avatarDataUrl;if(!old||p.avatarKey)return p;const m=String(old).match(/^data:(image\/(png|jpeg|jpg|webp));base64,(.+)$/);if(!m)return p;const type=m[1],ext=m[2]==="jpeg"||m[2]==="jpg"?"jpg":m[2],k=avatarKey(p.userId,ext);await putObject(k,Buffer.from(m[3],"base64"),type);const updated:any={...p,avatarKey:k,avatarContentType:type,updatedAt:new Date().toISOString()};delete updated.avatarDataUrl;await putJson(profileKey(p.userId),updated);return updated;}

/** מנתק את כל המכשירים האחרים: עוגיות שהונפקו קודם אינן תקפות עוד, והמכשיר הזה מקבל עוגייה חדשה. */
async function endOtherSessions(res:VercelResponse,userId:string){const now=Date.now();await putJson(accessKey(userId),{...(await getJson<Access>(accessKey(userId))),sessionsFrom:now});res.setHeader("Set-Cookie",authCookie(userId,now));}
/** שם של מנהל ראשי מקבל הרשאה מעצמו רק כשאין עדיין אף מנהל. אחרי כן מנהל קיים מאשר אותו, כדי שאף אחד לא יתפוס את השם ויקבל ניהול. */
async function hasAdmin(users:UserIndex){const profiles=await Promise.all(Object.values(users).map(a=>getJson<Profile>(profileKey(a.userId))));return profiles.some(p=>p&&effectiveRole(p)==="admin");}

export default async function handler(req:VercelRequest,res:VercelResponse){
 const action=String(req.query.action||"");
 try{
  // רשימת המשתמשים נטענת רק בהרשמה ובהתחברות; קודם נטענה בכל ביקור, גם של אורח.
  const loadUsers=async()=>(await getJson<UserIndex>(usersKey))||{};
  if(req.method==="POST"&&action==="register"){const b=await bodyJson(req),input=String(b.username||"").trim(),password=String(b.password||""),canonical=canonicalUsername(input);const users=await loadUsers();if(canonical.length<3||canonical.length>40)return send(res,400,{error:"שם המשתמש חייב להכיל 3–40 תווים"});if(password.length<6||password.length>200)return send(res,400,{error:"הסיסמה חייבת להכיל לפחות 6 תווים"});if(users[canonical])return send(res,409,{error:"שם המשתמש כבר קיים"});const founder=seededAdminUsername(canonical)&&!await hasAdmin(users);const userId=randomUUID(),salt=randomBytes(16).toString("hex");users[canonical]={userId,salt,hash:hashPassword(password,salt)};await putJson(usersKey,users);const now=new Date().toISOString();const profile:Profile={userId,username:displayUsername(canonical),createdAt:now,updatedAt:now,role:founder?"admin":"user"};await putJson(profileKey(userId),profile);await updateStats({users:1}).catch(()=>{});setAuth(res,userId);return send(res,201,{user:publicUser(profile)});}
  if(req.method==="POST"&&action==="login"){const b=await bodyJson(req),input=String(b.username||"").trim(),password=String(b.password||""),name=canonicalUsername(input),wait=await waitMinutes(req,name);if(wait)return send(res,429,{error:`היו יותר מדי ניסיונות. אפשר לנסות שוב בעוד ${wait} דקות.`});const users=await loadUsers(),account=Object.hasOwn(users,name)?users[name]:undefined;if(!account){await failedAttempt(req,name);return send(res,401,{error:"שם המשתמש או הסיסמה שגויים"});}if(!account.salt||!account.hash)return send(res,401,{error:"החשבון הזה נפתח עם Google. התחברו בכפתור של Google."});if(!matches(password,account)){await failedAttempt(req,name);return send(res,401,{error:"שם המשתמש או הסיסמה שגויים"});}await clearAttempts(req,name);const stored=await getJson<Profile>(profileKey(account.userId));if(!stored)return send(res,401,{error:"פרופיל המשתמש לא נמצא"});let profile:Profile=await migrateAvatar(stored);const shown=displayUsername(canonicalUsername(profile.username));if(profile.username!==shown){profile={...profile,username:shown,updatedAt:new Date().toISOString()};await putJson(profileKey(profile.userId),profile);}setAuth(res,account.userId);const access=await getJson<Access>(accessKey(account.userId));assertAllowed(access);return send(res,200,{user:await accountView(profile,access)});}
  if(req.method==="POST"&&action==="logout"){clearAuth(res);return send(res,200,{ok:true});}
  const signed=await requireUser(req);if(!signed)return send(res,401,{error:"יש להתחבר כדי להמשיך"});const{issuedAt,...stored}=signed,userId=String(stored.userId);let profile:Profile=await migrateAvatar(stored as Profile);
  // בדיקה לפני הפקה: האם הפעולה מותרת למשתמש כרגע. כך הגבלה חלה גם בלשונית שכבר פתוחה.
  if(req.method==="GET"&&action==="permit"){const feature=String(req.query.feature||"") as Feature;if(!FEATURES.includes(feature))return send(res,400,{error:"פעולה לא מוכרת"});assertAllowed(await getJson<Access>(accessKey(userId)),feature);res.setHeader("Cache-Control","no-store");return send(res,200,{ok:true});}
  if(req.method==="GET"&&action==="account"){const users=await loadUsers(),own=Object.values(users).find(a=>a.userId===userId);res.setHeader("Cache-Control","private, no-store");return send(res,200,{details:await readDetails(userId),hasPassword:!!own?.hash,google:!!profile.googleSub,createdAt:profile.createdAt,fresh:Date.now()-issuedAt<FRESH});}
  if(req.method==="POST"&&action==="details"){const details=cleanDetails(await bodyJson(req));if(typeof details==="string")return send(res,400,{error:details});await saveDetails(userId,details);return send(res,200,{details});}
  if(req.method==="POST"&&action==="password"){
   const b=await bodyJson(req),current=String(b.current||""),next=String(b.next||""),users=await loadUsers(),entry=Object.entries(users).find(([,a])=>a.userId===userId);
   if(!entry)return send(res,404,{error:"החשבון לא נמצא"});
   if(next.length<8||next.length>200)return send(res,400,{error:"הסיסמה החדשה חייבת להכיל לפחות 8 תווים"});
   const[name,own]=entry,wait=await waitMinutes(req,name);if(wait)return send(res,429,{error:`היו יותר מדי ניסיונות. אפשר לנסות שוב בעוד ${wait} דקות.`});
   if(own.hash){if(!matches(current,own)){await failedAttempt(req,name);return send(res,403,{error:"הסיסמה הנוכחית שגויה"});}if(matches(next,own))return send(res,400,{error:"הסיסמה החדשה זהה לנוכחית"});}
   // בחשבון Google בלי סיסמה אין מה לאמת, ולכן נדרשת התחברות טרייה.
   else if(Date.now()-issuedAt>FRESH)return send(res,403,{code:"REAUTH",error:"כדי לקבוע סיסמה יש להתחבר מחדש עם Google."});
   const salt=randomBytes(16).toString("hex"),fresh=await loadUsers();fresh[name]={...fresh[name],userId,salt,hash:hashPassword(next,salt)};await putJson(usersKey,fresh);
   await endOtherSessions(res,userId);await clearAttempts(req,name);return send(res,200,{ok:true});
  }
  if(req.method==="POST"&&action==="sessions"){await endOtherSessions(res,userId);return send(res,200,{ok:true});}
  if(req.method==="GET"&&action==="me")return send(res,200,{user:await accountView(profile,await getJson<Access>(accessKey(userId)))});
  if(req.method==="POST"&&action==="avatar"){const type=String(req.headers["content-type"]||"").split(";")[0].toLowerCase();if(!["image/png","image/jpeg","image/webp"].includes(type))return send(res,400,{error:"יש להעלות PNG, JPG או WebP"});const bytes=await rawBody(req);if(!bytes.length)return send(res,400,{error:"לא התקבלו נתוני תמונה. נסו להעלות את התמונה שוב."});const ext=type==="image/png"?"png":type==="image/webp"?"webp":"jpg";const k=avatarKey(userId,ext);await putObject(k,bytes,type);if(profile.avatarKey&&profile.avatarKey!==k)await removeObject(profile.avatarKey).catch(()=>{});const updated:any={...profile,avatarKey:k,avatarContentType:type,avatarSource:"upload",updatedAt:new Date().toISOString()};delete updated.avatarDataUrl;await putJson(profileKey(userId),updated);return send(res,200,{user:publicUser(updated)});}
  if(req.method==="GET"&&action==="avatar"){const requested=String(req.query.userId||"");if(requested&&requested!==userId){if(!await requireAdmin(req))return send(res,403,{error:"אין הרשאה"});const other=await getJson<Profile>(profileKey(requested));if(!other)return res.status(404).send("No profile image");profile=other;}if(!profile.avatarKey)return res.status(404).send("No profile image");const result=await getObject(profile.avatarKey),bytes=await result.Body?.transformToByteArray();if(!bytes)return res.status(404).send("No profile image");res.setHeader("Content-Type",profile.avatarContentType||"image/jpeg");res.setHeader("Cache-Control","private, max-age=300");return res.status(200).send(Buffer.from(bytes));}
  return send(res,405,{error:"Method not allowed"});
 }catch(error:any){return sendFailure(res,"auth",error,action==="me"?{userId:safeUserId(req)}:{});}
}
