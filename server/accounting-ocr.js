'use strict';
// Local opt-in extraction. No shell, external services or transaction inference.
const {spawn}=require('node:child_process');
function run(bin,args,input,limit){
  return new Promise((resolve,reject)=>{
    const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,OMP_THREAD_LIMIT:'1',LC_ALL:'C'};
    if(process.env.TESSDATA_PREFIX)env.TESSDATA_PREFIX=process.env.TESSDATA_PREFIX;
    const p=spawn(bin,args,{windowsHide:true,env,stdio:['pipe','pipe','ignore']});
    const chunks=[];
    let size=0;
    const stop=()=>{p.kill();reject(Error('ocr_failed'))};
    const timer=setTimeout(stop,20000);
    p.stdout.on('data',chunk=>{
      size+=chunk.length;
      if(size>limit)return stop();
      chunks.push(chunk);
    });
    p.on('error',()=>{clearTimeout(timer);reject(Error('ocr_unavailable'))});
    p.on('close',code=>{
      clearTimeout(timer);
      if(code!==0)return reject(Error('ocr_failed'));
      resolve(Buffer.concat(chunks));
    });
    p.stdin.on('error',()=>{});
    p.stdin.end(input);
  });
}
function parseTsv(tsv,page){
  const groups=new Map();
  for(const record of tsv.split(/\r?\n/)){
    const c=record.split('\t');
    if(c[0]!=='5'||!c[11]?.trim())continue;
    const [x,y,w,h,confidence]=c.slice(6,11).map(Number);
    if(![x,y,w,h].every(Number.isSafeInteger)||!Number.isFinite(confidence)||confidence<0||confidence>100)throw Error('ocr_invalid');
    const line=c.slice(2,5).join('.');
    if(!groups.has(line))groups.set(line,{page,line,confidence:100,words:[]});
    const group=groups.get(line);
    group.words.push({text:c[11].trim(),bbox:[x,y,w,h],confidence});
    group.confidence=Math.min(group.confidence,confidence);
  }
  return [...groups.values()];
}
async function scan(bytes,page){
  if(!Number.isInteger(page)||page<1||page>500)throw Error('ocr_page');
  const args=['-f',String(page),'-l',String(page),'-singlefile','-scale-to','2600','-gray','-png','-'];
  const image=await run('pdftoppm',args,bytes,12*1024*1024);
  const output=await run('tesseract',['stdin','stdout','-l','fas','--psm','6','-c','tessedit_create_tsv=1'],image,1024*1024);
  const lines=parseTsv(output.toString('utf8'),page);
  if(!lines.length||lines.length>1000)throw Error('ocr_unreadable');
  return {engine:'tesseract-fas',page,scale:2600,lines};
}
module.exports={scan,parseTsv};
