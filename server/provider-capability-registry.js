'use strict';

const seed = require('./plugin-registry-seed.json');
const base = '/api/provider-registry';
const projects = [
  ['engineering','مهندسی پورتال','source hosting design contract management environment brief'],
  ['research','ایده و پژوهش','research diagram presentation'],
  ['barbverse-content','BARBVERSE Content Studio','video voice dub motion review storyboard'],
  ['barbverse-online','BARBVERSE Online / Roblox','game design source'],
  ['echo-shift','ECHO SHIFT','game motion voice'],
  ['shahgol','شاه‌گل · Shahgol','graphics storyboard writing'],
  ['m14','M14 · Music Atelier','music musicBrief musicReference voice'],
  ['m15','M15 · Video Studio','video voice dub motion review storyboard editing'],
  ['medical','تصویرسازی پزشکی','medical product graphics'],
  ['design','طراحی و گرافیک','design graphics diagram product presentation'],
  ['operations','مدیریت پروژه','management archive marketing'],
  ['audio','صدا و دوبله','voice dub musicReference'],
  ['animation','انیمیشن','storyboard motion video voice review'],
  ['prompts','پرامپت‌ها','writing musicBrief brief storyboard']
].map(([id,label,keys]) => ({id,label,keys:keys.split(' ')}));

// Order is preference within a single task. Entries are alternatives, never a dispatch queue.
const routes = new Map([
  ['source','بازبینی مخزن و درخواست تغییر','github'],
  ['hosting','بررسی میزبانی','render'],
  ['design','طراحی و دسترس‌پذیری','product-design impeccable'],
  ['contract','بررسی قرارداد API','api-documentation-checker'],
  ['management','هماهنگی اختیاری کارها','linear clickup atlassian'],
  ['environment','سلامت محیط مجاز','remote-desktop-commander chronos-for-codex'],
  ['brief','تدوین نیازمندی نرم‌افزار','ai-app-builder ai-app-generator programming-app-builder coder-websites-apps-agents vibe-coding'],
  ['research','جست‌وجو و پژوهش','exa firecrawl tinyfish'],
  ['diagram','نمودار','mermaid-chart'],
  ['presentation','ارائه','gamma presentation-builder canva'],
  ['video','ساخت ویدئو','creative-claw cadabra-ai pollo-ai magnific krea videogen openart imagineart hypernatural explain-video-generator morphix talkgen hoosha higgsfield runway'],
  ['voice','صدا و گفتار','elevenlabs ai-voice-generator'],
  ['dub','هماهنگی لب و دوبله','sync-labs'],
  ['motion','ترکیب و رندر محلی با FFmpeg','hyperframes-by-heygen gsap-timeline'],
  ['review','کنترل کیفیت رندر','voopa-render-check'],
  ['storyboard','طراحی داستان و نماها','animation-maker faceless-video-maker reel-maker ai-video-and-image-by-airp'],
  ['editing','تدوین','runway sparki'],
  ['game','طرح بازی','ai-game-maker ai-game-maker-online make-a-game-ai-game-creator'],
  ['graphics','طراحی تصویر','canva picsart krea'],
  ['writing','ویرایش متن','ai-humanizer-text-rewriter'],
  ['music','تولید موسیقی در مسیر MiladSuno','suno'],
  ['musicBrief','پرامپت و طرح موسیقی','wizprompt-studio ai-song-maker song-maker-music-video-maker'],
  ['musicReference','پژوهش موسیقی','musicatlas'],
  ['medical','نمودار علمی','biorender'],
  ['product','نمای سه‌بعدی محصول','3d-product-render-by-monipix'],
  ['archive','بایگانی خصوصی','google-drive'],
  ['marketing','برنامه‌ریزی تبلیغات','chatgpt-ads-manager pinbridge']
].map(([capability,label,ids]) => [capability,{capability,label,ids:ids.split(' ')}]));

const inventory = new Map(seed.providers.map(item => {
  const {providerId, name:displayName, group, executionMode, purpose, priority, notes, costStatus, capabilityEvidence} = item;
  const capabilities = [...routes.values()].filter(r => r.ids.includes(providerId)).map(r => r.capability);
  return [providerId,{providerId,displayName,group,executionMode,purpose,priority,notes,costStatus,capabilityEvidence,
    capabilities,connectionStatus:'unknown',owner:'owner',lastChecked:null,lastSuccessfulTest:null,
    documentationURL:null,evidenceRef:null, constraints:!capabilities.length ? 'فقط فهرست، بدون مسیر تأییدشده' :
      executionMode === 'manual_handoff' ? 'فقط راهنمایی و ارجاع دستی' :
      executionMode === 'local_cli' ? 'اجرای محلی فقط با مجوز میزبان' :
      'بررسی دستی، بدون اجرای خودکار یا اجازهٔ هزینه'}];
}));
if (inventory.size !== seed.providers.length || [...routes.values()].some(r => r.ids.some(id => !inventory.has(id)))) {
  throw new Error('Invalid provider declarations');
}

function resolve(projectId, environmentApproved) {
  const project = projects.find(p => p.id === projectId);
  if (!project) return null;
  const eligible = project.keys.filter(key => key !== 'environment' || environmentApproved);
  return {project, eligible:eligible.map(key => routes.get(key))};
}

function prompt(project,route,provider) {
  return [
    'پروژه: '+project.label+' ('+project.id+')',
    'درخواست: '+route.label+' با '+provider.displayName,
    'فقط پیش‌نیازها، محدودیت‌ها، دسترسی لازم، هزینه و روش ارزیابی نتیجه را توضیح بده.',
    'از اطلاعات خصوصی، کلیدها یا دادهٔ شخصی استفاده نکن. هیچ اجرا، خرید، انتشار یا تغییری بدون تأیید مالک انجام نده.'
  ].join('\n');
}

// Only a portal-side binding check is available. No credential lookup, HTTP calls or execution path.
// Receipts share the private registry's atomic writes and backup. Never accept client claims of success.
function createProviderCapabilityRegistry({loadDb,persistDb,withWriteLock,readJsonBody,json,error,now,id,sha}) {
  const approved = process.platform === 'win32' && process.env.MILAD_TOOL_ENV_APPROVED === '1';
  const invalid = () => error('invalid_route','Unknown or unauthorized tool selection.',422);
  return async function registry(req,res,url) {
    const {pathname,searchParams} = url;
    if (req.method === 'GET' && [base,base+'/inventory'].includes(pathname)) {
      if (searchParams.size > 1 || (searchParams.size && (!searchParams.has('projectId') || pathname !== base))) throw invalid();
      const resolved = resolve(searchParams.get('projectId') ?? 'engineering', approved);
      if (!resolved) throw invalid();
      const latest = loadDb().db.providerRegistry?.latest ?? {};
      function describe(key) {
        const tool = inventory.get(key);
        const receipt = latest[key];
        return receipt ? {...tool,connectionStatus:'not_connected',lastChecked:receipt.checkedAt,evidenceRef:receipt.correlationId} : tool;
      }
      const meta = {schema:'provider-registry/1',asOf:seed.asOf,count:inventory.size};
      if (pathname !== base) return json(res,200,{...meta,providers:[...inventory.keys()].map(describe)});
      return json(res,200,{...meta,projectId:resolved.project.id,projects:projects.map(({id,label}) => ({id,label})),
        routes:resolved.eligible.map(({capability,label,ids}) => ({capability,label,providers:ids.map(describe)}))});
    }
    if (pathname !== base+'/preflight' || req.method !== 'POST') return json(res,405,{error:'method_not_allowed'});
    if (searchParams.size || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw invalid();
    const data = await readJsonBody(req);
    const fields = ['projectId','capability','providerId','requestId'];
    if (!data || Object.keys(data).length !== fields.length || !fields.every(k => typeof data[k] === 'string') ||
        !/^[a-zA-Z0-9_-]{8,80}$/.test(data.requestId)) throw invalid();
    const {projectId,capability,providerId,requestId} = data;
    const resolved = resolve(projectId,approved);
    const route = resolved?.eligible.find(r => r.capability === capability);
    if (!route?.ids.includes(providerId)) throw invalid();
    const provider = inventory.get(providerId);
    const key = sha(requestId);
    const result = await withWriteLock(() => {
      if (req.aborted || res.destroyed) return;
      const {db} = loadDb();
      const state = db.providerRegistry ??= {latest:{},recent:[]};
      const prior = state.recent.find(item => item.key === key);
      if (prior) {
        if (prior.projectId !== projectId || prior.capability !== capability || prior.providerId !== providerId)
          throw error('request_conflict','Request ID belongs to another route.',409);
        return prior;
      }
      if (db.emergencyStop) throw error('emergency_stop','Checks are paused.',423);
      const minute = state.recent.filter(item => Date.parse(item.checkedAt) > Date.now()-60000);
      if (minute.length >= 30) {
        res.setHeader('retry-after','60');
        throw error('rate_limit','Retry later.',429);
      }
      const receipt = {key,projectId,capability,providerId,checkedAt:now(),correlationId:id('check'),
        connectionStatus:'not_connected',reason:'no_authorized_binding',executed:false,externalTested:false};
      state.latest[providerId] = receipt;
      state.recent = [...state.recent.slice(-255),receipt];
      // Diagnostic metadata only. Don't invalidate a pending task's optimistic revision.
      persistDb(db);
      return receipt;
    });
    if (!result) return;
    const {key:ignored,...receipt} = result;
    return json(res,200,{...receipt,mode:'manual_handoff',prompt:prompt(resolved.project,route,provider)});
  };
}
module.exports = {createProviderCapabilityRegistry};
