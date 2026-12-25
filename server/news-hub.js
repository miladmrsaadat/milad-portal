'use strict';

const net = require('node:net');

const CATEGORIES = Object.freeze([
  { id: 'ai', name: 'اخبار هوش مصنوعی', kind: 'news' },
  { id: 'world-tech', name: 'فناوری جهان', kind: 'news' },
  { id: 'world-social', name: 'سیاست و جامعهٔ جهان', kind: 'news' },
  { id: 'iran-social', name: 'سیاست و جامعهٔ ایران', kind: 'news' },
  { id: 'global-sports', name: 'ورزش جهان', kind: 'sports' },
  { id: 'iran-sports', name: 'ورزش ایران', kind: 'sports' },
  { id: 'football', name: 'فوتبال ایران و جهان', kind: 'sports' },
  { id: 'esteghlal', name: 'استقلال تهران', kind: 'sports' },
  { id: 'iran-fixtures', name: 'بازی‌های آیندهٔ ایران و لیگ', kind: 'fixtures' },
  { id: 'iran-league', name: 'لیگ برتر خلیج فارس', kind: 'league' },
  { id: 'afc-elite', name: 'لیگ نخبگان آسیا', kind: 'league' },
  { id: 'epl', name: 'لیگ برتر انگلیس', kind: 'league' },
  { id: 'la-liga', name: 'لالیگا', kind: 'league' },
  { id: 'bundesliga', name: 'بوندس‌لیگا', kind: 'league' },
  { id: 'uefa-champions', name: 'لیگ قهرمانان اروپا', kind: 'league' },
]);

const SCHEDULE = Object.freeze({
  enabled: false,
  taskKind: 'news.daily-snapshot',
  hour: 23,
  minute: 0,
  timeZone: 'Asia/Tehran',
  retryLimit: 3,
  retryDelayMinutes: Object.freeze([5, 15]),
  catchUpWindowHours: 6,
  sourceCallsEnabled: false,
  paidFeedsEnabled: false,
});

function validTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || timeZone.length > 80) return false;
  try { new Intl.DateTimeFormat('en', { timeZone }).format(0); return true; } catch (_) { return false; }
}

function scheduleKey(localDate, timeZone = SCHEDULE.timeZone, taskKind = SCHEDULE.taskKind) {
  const date = new Date(`${localDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(localDate)) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== localDate) throw new TypeError('localDate must be a valid YYYY-MM-DD date');
  if (!validTimeZone(timeZone)) throw new TypeError('timeZone must be an IANA timezone');
  if (!/^[a-z0-9][a-z0-9.-]{2,63}$/i.test(String(taskKind))) throw new TypeError('taskKind is invalid');
  return `${localDate}|${timeZone}|${taskKind}`;
}

function createRunLedger() {
  const runs = new Map();
  return Object.freeze({
    claim(localDate, timeZone = SCHEDULE.timeZone, taskKind = SCHEDULE.taskKind) {
      const key = scheduleKey(localDate, timeZone, taskKind);
      const run = runs.get(key);
      if (run?.state === 'completed' || run?.state === 'partial') return { key, accepted: false, reason: 'already_final', run: { ...run } };
      if (run?.state === 'running') return { key, accepted: false, reason: 'already_running', run: { ...run } };
      if ((run?.attempts || 0) >= SCHEDULE.retryLimit) return { key, accepted: false, reason: 'retry_limit', run: { ...run } };
      const next = { key, state: 'running', attempts: (run?.attempts || 0) + 1, startedAt: new Date().toISOString(), finishedAt: null };
      runs.set(key, next);
      return { key, accepted: true, run: { ...next } };
    },
    finish(key, state, at = new Date().toISOString()) {
      if (!['completed', 'partial', 'failed'].includes(state)) throw new TypeError('state must be completed, partial, or failed');
      const current = runs.get(key);
      if (!current || current.state !== 'running') throw new Error('run is not active');
      const next = { ...current, state, finishedAt: new Date(at).toISOString() };
      runs.set(key, next);
      return { ...next };
    },
    get(key) { const run = runs.get(key); return run ? { ...run } : null; },
  });
}

function makeDemoSnapshot(generatedAt = new Date().toISOString()) {
  return {
    schema: 'milad-news-snapshot/v1',
    state: 'demo',
    generatedAt,
    generatedBy: 'synthetic-fixture',
    scope: 'demo-only',
    schedule: SCHEDULE,
    categories: CATEGORIES.map((category) => ({
      ...category,
      state: 'demo',
      label: 'نمونهٔ ساختگی · خبر واقعی نیست',
      items: [1, 2, 3].map((slot) => ({
        id: `${category.id}-demo-${slot}`,
        title: `نمونهٔ ساختگی ${slot} برای «${category.name}»`,
        summary: 'این کارت فقط برای آزمودن چیدمان است و به رویداد یا خبر واقعی اشاره نمی‌کند.',
        source: 'دادهٔ ساختگی',
        publishedAt: null,
        originalUrl: null,
        thumbnail: null,
        itemType: 'synthetic-placeholder',
      })),
    })),
  };
}

function makeUnavailableSnapshot(generatedAt = new Date().toISOString()) {
  return {
    schema: 'milad-news-snapshot/v1',
    state: 'unavailable',
    generatedAt,
    generatedBy: null,
    scope: 'private-no-source-configured',
    schedule: SCHEDULE,
    message: 'منبع مجاز خبر و سرویس زمان‌بندی سروری هنوز پیکربندی نشده‌اند.',
    categories: CATEGORIES.map((category) => ({ ...category, state: 'unavailable', label: 'منبع مجاز متصل نیست', items: [] })),
  };
}

function safeSourceUrl(value, allowedHosts = []) {
  let url;
  try { url = new URL(value); } catch (_) { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!allowedHosts.map((item) => String(item).toLowerCase()).includes(host)) return false;
  if (net.isIP(host) || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return false;
  return true;
}

module.exports = { CATEGORIES, SCHEDULE, validTimeZone, scheduleKey, createRunLedger, makeDemoSnapshot, makeUnavailableSnapshot, safeSourceUrl };

// Local ingestion of reviewed, licensed metadata. Never fetch a submitted URL.
function scheduledDate(at,zone=SCHEDULE.timeZone){
 if(!validTimeZone(zone))throw Error('invalid_zone');
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at)).map(x=>[x.type,x.value]));
 const ymd=[parts.year,parts.month,parts.day].join('-');
 if(+parts.hour===23)return ymd;
 if(+parts.hour>=SCHEDULE.catchUpWindowHours-1)return null;
 return new Date(Date.parse(ymd)-86400000).toISOString().slice(0,10);
}
function ingest(db,rows,hosts,at,scheduled=false,zone=SCHEDULE.timeZone){
 const date=scheduledDate(at,zone),key=date&&scheduleKey(date,zone);
 db.newsRuns??={};
 if(scheduled&&(!key||db.newsRuns[key]))return false;
 if(!Array.isArray(rows)||rows.length>500)throw Error('invalid_feed');
 const snapshot=makeUnavailableSnapshot(at),seen=new Set();
 snapshot.schedule={...SCHEDULE,timeZone:zone};
 const str=(s,max)=>{if(typeof s!=='string'||s.length>max||!s.trim()||/[<>]/.test(s))throw Error('invalid_field');return s.trim()};
 for(const row of rows){
   const cat=snapshot.categories.find(c=>c.id===row?.category);
   if(!cat||!safeSourceUrl(row.originalUrl,hosts)||new URL(row.originalUrl).port||!Number.isFinite(Date.parse(row.publishedAt))||Date.parse(row.publishedAt)>Date.parse(at))throw Error('unapproved_source');
   const url=new URL(row.originalUrl);url.hash='';
   const id=cat.id+'|'+(cat.kind==='fixtures'&&row.matchId?str(row.matchId,80):url.href);
   if(seen.has(id))continue;
   seen.add(id);
   const item={id:require('node:crypto').createHash('sha256').update(id).digest('hex'),title:str(row.title,180),summary:str(row.summary,400),source:str(row.source,80),publishedAt:new Date(row.publishedAt).toISOString(),originalUrl:url.href,itemType:'manual',timeZone:zone};
   if(cat.kind==='fixtures'){
     const status=row.status||'scheduled';
     if(![1,2,3,4,5].includes(row.priority)||!['scheduled','postponed','tbd'].includes(status))throw Error('invalid_fixture');
     if(status==='scheduled'&&!timestamp(row.kickoff))throw Error('invalid_kickoff');
     item.priority=row.priority;item.status=status;
     item.kickoff=status==='scheduled'?new Date(row.kickoff).toISOString():null;
     if(row.matchId)item.matchId=str(row.matchId,80);
     if(row.competition)item.competition=str(row.competition,100);
     if(item.kickoff&&Date.parse(item.kickoff)<Date.parse(at)){seen.delete(id);continue}
   }
   if(cat.kind==='league'&&row.league){
     if(cat.league)throw Error('duplicate_league');
     cat.league=league(row.league,str);
     cat.league.source=item;
   }
   cat.items.push(item);cat.state='available';cat.label='منبع ثبت‌شده';
 }
 for(const cat of snapshot.categories)cat.items.sort((a,b)=>cat.kind==='fixtures'?a.priority-b.priority||(a.kickoff||'~').localeCompare(b.kickoff||'~'):b.publishedAt.localeCompare(a.publishedAt));
 if(!seen.size)return false;
 for(const cat of snapshot.categories){
   if(cat.items.length)continue;
   const prior=db.newsSnapshot?.categories.find(x=>x.id===cat.id);
   if(prior?.items.length)Object.assign(cat,prior,{state:'stale',label:'آخرین دادهٔ موجود'});
 }
 Object.assign(snapshot,{state:snapshot.categories.every(c=>c.state==='available')?'available':'partial',scope:'private',generatedBy:'reviewed-import',message:'ورودی دستی با ذکر منبع',lastSuccessAt:at});
 db.newsSnapshot=snapshot;
 if(scheduled)db.newsRuns[key]=at;
 return true;
}
function timestamp(value){
 return typeof value==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(value)&&Number.isFinite(Date.parse(value));
}
function league(raw,str){
 const {phase,standings=[],results=[]}=raw;
 if(!['league','group','knockout'].includes(phase)||!Array.isArray(standings)||!Array.isArray(results)||
    standings.length>100||results.length>100||phase==='knockout'&&standings.length)throw Error('invalid_phase');
 const teams=new Set(),matches=new Set(),ranks=new Set();
 const n=v=>{if(!Number.isSafeInteger(v)||v<0||v>10000)throw Error('invalid_number');return v};
 const table=standings.map(r=>{
   const teamId=str(r.teamId,80),rank=n(r.rank);
   if(!rank||teams.has(teamId)||ranks.has(rank))throw Error('duplicate_team_or_rank');
   teams.add(teamId);ranks.add(rank);
   if(!Number.isSafeInteger(r.points)||Math.abs(r.points)>10000)throw Error('invalid_points');
   return {teamId,rank,team:str(r.team,80),played:n(r.played),points:r.points};
 }).sort((a,b)=>a.rank-b.rank);
 const games=results.map(r=>{
   const matchId=str(r.matchId,80);
   if(matches.has(matchId)||!timestamp(r.kickoff))throw Error('invalid_result');
   matches.add(matchId);
   return {matchId,kickoff:new Date(r.kickoff).toISOString(),home:str(r.home,80),away:str(r.away,80),
     homeId:str(r.homeId,80),awayId:str(r.awayId,80),homeGoals:n(r.homeGoals),awayGoals:n(r.awayGoals)};
 }).sort((a,b)=>b.kickoff.localeCompare(a.kickoff));
 const complete=table.length>0&&raw.teamCount===table.length&&table.every((r,i)=>r.rank===i+1);
 return {phase,region:str(raw.region,80),season:str(raw.season,60),standings:table,results:games,complete};
}
// Clock and reviewed feed supplied by the caller. No recurring timer or external I/O.
function tick(db,{at,zone=SCHEDULE.timeZone,rows,hosts,authorized,cancelled=false}){
 if(!authorized||db.emergencyStop)return null;
 const date=scheduledDate(at,zone);
 if(!date)return null;
 const key=scheduleKey(date,zone),history=db.newsAttempts??={};
 const last=history[key];
 if(db.newsRuns?.[key]||last?.final||last?.retryAt>Date.parse(at))return null;
 const attempts=(last?.attempts||0)+1;
 let state='cancelled';
 if(!cancelled){
   try{state=ingest(db,rows,hosts,at,true,zone)?(db.newsSnapshot.state==='partial'?'partial':'completed'):'empty'}
   catch{state='failed'}
 }
 const final=!['failed','empty'].includes(state)||attempts>=SCHEDULE.retryLimit;
 const retryAt=final?null:Date.parse(at)+SCHEDULE.retryDelayMinutes[attempts-1]*60000;
 const event={key,attempts,state,final,retryAt,at};
 history[key]=event;
 (db.newsReceipts??=[]).push({...event});
 return event;
}
function current(db,at){
 if(!db.newsSnapshot)return makeUnavailableSnapshot(at);
 return Date.parse(at)-Date.parse(db.newsSnapshot.generatedAt)>86400000?{...db.newsSnapshot,state:'stale'}:db.newsSnapshot;
}
Object.assign(module.exports,{tick,scheduledDate,ingest,current});
