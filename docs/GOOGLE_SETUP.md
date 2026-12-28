# חיבור Google: התחברות והנפקת מפתחות

ההגדרה נעשית פעם אחת, על ידי בעל האתר. עד שהיא מסתיימת הכפתורים של Google לא מוצגים באתר.

## 1. פרויקט ב-Google Cloud

פתחו https://console.cloud.google.com/projectcreate, תנו שם (למשל `VoiceMaster Site`) ולחצו Create. ודאו שהפרויקט הזה נבחר בראש המסך בכל השלבים הבאים.

## 2. הפעלת ה-API

נדרש להנפקת מפתחות. פתחו כל קישור ולחצו Enable:

- https://console.cloud.google.com/apis/library/cloudresourcemanager.googleapis.com
- https://console.cloud.google.com/apis/library/serviceusage.googleapis.com
- https://console.cloud.google.com/apis/library/iam.googleapis.com
- https://console.cloud.google.com/apis/library/apikeys.googleapis.com

## 3. מסך ההסכמה

1. https://console.cloud.google.com/auth/branding : שם האפליקציה `VoiceMaster`, כתובת מייל לתמיכה וכתובת מייל ליצירת קשר.
2. https://console.cloud.google.com/auth/audience : סוג External, ואז **Publish app**. במצב Testing רק משתמשים שהוספתם לרשימה יכולים להנפיק מפתח.
3. https://console.cloud.google.com/auth/scopes : Add or remove scopes, והוסיפו `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` ו-`https://www.googleapis.com/auth/cloud-platform`.

## 4. יצירת הלקוח

https://console.cloud.google.com/auth/clients ← Create client:

- Application type: **Web application**
- Authorized redirect URIs: `https://voicemaster-studio.vercel.app/api/google/callback`

הכתובת חייבת להיות זהה עד האות האחרונה. אם תחברו דומיין אחר, הוסיפו גם אותו. הכתובת שהאתר שולח מופיעה בשדה `googleRedirectUri` בעמוד `/api/health`.

ה-Client secret מוצג **פעם אחת בלבד**, בזמן היצירה. העתיקו אותו מיד.

## 5. משתנים ב-Vercel

ב-Settings ← Environment Variables, לסביבת Production:

| משתנה | ערך |
|---|---|
| `GOOGLE_CLIENT_ID` | מסתיים ב-`.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | הסוד מהשלב הקודם |

ואז Redeploy. ב-`/api/health` צריך להופיע `"google":"OK"`. לפי Google, שינויים בלקוח עשויים להיכנס לתוקף אחרי 5 דקות ועד כמה שעות.

## בלי גישה ל-Google Cloud: דומיין שכבר רשום

אם יש דומיין אחר שרשום בלקוח של Google, אפשר לעבור דרכו. פורסים בו את מאגר ההעברה, ומוסיפים כאן את `GOOGLE_RELAY_URL` עם הכתובת הרשומה המלאה (למשל `https://dabeclick.vercel.app/api/auth/google/callback`). כשתירשם הכתובת של האתר עצמו, מוחקים את המשתנה.

## מה המשתמשים יראו

- **התחברות** מבקשת שם, מייל ותמונה בלבד. לפי Google אין לה אזהרה ואין מגבלת משתמשים.
- **הנפקת מפתח** מבקשת הרשאה ל-Google Cloud. כל עוד Google לא אימתה את האפליקציה, צפויים מסך "Google hasn't verified this app" (ממשיכים ב-Advanced) ומגבלה של 100 משתמשים לכל חיי הפרויקט. לאימות: https://console.cloud.google.com/auth/verification

## איך זה עובד

- ההנפקה יוצרת בחשבון של המשתמש פרויקט אחד ומפתח אחד, שמוגבל ל-Gemini וקשור לחשבון שירות. בהנפקה חוזרת האתר משתמש באותו פרויקט ובאותו מפתח.
- ההרשאה ל-Google Cloud נשמרת מוצפנת בעוגייה זמנית (15 דקות), ומבוטלת מיד כשהמפתח מוכן. היא לא נשמרת בשרת.
- המפתח עובר לדפדפן ונשמר רק בו.
- חשבון שנפתח עם Google מקבל תמיד הרשאת משתמש רגיל. כדי שמנהל ייכנס עם Google, מתחברים עם הסיסמה ולוחצים בהגדרות על "חיבור ל-Google".

מקורות: [Audience](https://support.google.com/cloud/answer/15549945), [Clients](https://support.google.com/cloud/answer/15549257), [Unverified apps](https://support.google.com/cloud/answer/7454865), [Gemini API keys](https://ai.google.dev/gemini-api/docs/api-key)
