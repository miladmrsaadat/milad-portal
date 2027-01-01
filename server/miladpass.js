'use strict';
// Session hashes only. Never put grant data in the project DB, logs or receipts.
module.exports = function grants(now=()=>Date.now()) {
  const pending=new Map();
  function revoke(id){
    clearTimeout(pending.get(id)?.timer);
    pending.delete(id);
  }
  function put(id,project,token){
    if(!id||typeof project!=='string'||!project||typeof token!=='string'||!/^sk-[!-~]{12,512}$/.test(token))return false;
    revoke(id);
    const timer=setTimeout(()=>revoke(id),300000);
    timer.unref();
    pending.set(id,{project,token,expires:now()+300000,timer});
    return true;
  }
  function has(id,project){
    const g=pending.get(id);
    if(!g)return false;
    if(now()>=g.expires){revoke(id);return false}
    return project===undefined||g.project===project;
  }
  function consume(id,project){
    if(!project||!has(id,project))return;
    const token=pending.get(id).token;
    revoke(id);
    return token;
  }
  return {has,put,revoke,consume};
};
