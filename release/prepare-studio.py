"""Run only inside a disposable export at 9476c79. Never alter the upstream repo."""
from pathlib import Path
import json
p=Path('firebase-applet-config.json')
p.write_text(json.dumps({k:'' for k in json.loads(p.read_text())}))
p=Path('src/utils/googleDrive.ts')
p.write_text(p.read_text().replace('const auth = getAuth(app);','const auth = firebaseConfig.apiKey ? getAuth(app) : null;').replace('  return onAuthStateChanged','  if (!auth) return () => {};\n  return onAuthStateChanged').replace('    const result = await signInWithPopup','    if (!auth) throw new Error("Firebase is not configured");\n    const result = await signInWithPopup').replace('await signOut(auth)','if (auth) await signOut(auth)'))
p=Path('index.html')
p.write_text(p.read_text().replace('</body>','''<a id="homePortal" rel="noreferrer noopener" style="position:fixed;bottom:10px;left:10px;padding:9px 16px;border-radius:24px;background:#082731;color:#afffe5;border:1px solid #50cbac;z-index:2147483647;font:14px Tahoma" href="http://127.0.0.1:3970/">بازگشت به خانه پورتال</a></body>'''))
p=Path('server.ts')
p.write_text(p.read_text().replace('= new GoogleGenAI({','= process.env.GEMINI_API_KEY && new GoogleGenAI({').replace('const app = express();','''const app = express();
  app.use((req,res,next)=>{
    if(req.headers.host !== 'localhost:3971' || (req.headers.origin && req.headers.origin !== 'http://localhost:3971'))return res.sendStatus(403);
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("X-Frame-Options","DENY");
    if(req.path.startsWith('/api/'))return res.status(503).json({error:'External production disabled in RC'});
    next();
  });''').replace('"/{*path}"','"*"').replace('"0.0.0.0"','"127.0.0.1"'))
# Apply in the private packaged copy only. Keep Gemini's source untouched.
p=Path('index.html')
p.write_text(p.read_text().replace('</head>','''<style>
@media(max-width:850px){
 header.sticky{flex-wrap:wrap;height:auto;padding-block:8px}
 header.sticky>div{max-width:100%;flex-wrap:wrap}
 header.sticky>div>*{max-width:100%}
 header.sticky>div:last-child{margin-inline:auto}
 #homePortal{bottom:6px!important;padding:7px 12px!important;font-size:12px!important}
 main{padding-bottom:56px!important}
}
</style></head>'''))
