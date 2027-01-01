'use strict';
// Each writer advertises itself before checking for an offline snapshot.
// PID markers from a crashed process are harmless and never authorize a live copy.
const fs=require('node:fs'),path=require('node:path');
function advertise(root,role) {
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const marker=path.join(root,'.milad-'+role+'-'+process.pid+'-'+require('node:crypto').randomUUID());
  fs.writeFileSync(marker,'',{flag:'wx',mode:0o600});
  function clear(){
    // Storage can go read-only while a report is queued. Leave the marker
    // in place on failure and retry at exit. A stale PID cannot start a copy.
    try{
      fs.unlinkSync(marker);
    }catch(e){
      if(e.code!=='ENOENT'){
        console.warn('Runtime marker retained until host exit');
        return;
      }
    }
    process.off('exit',clear);
  }
  try{
    for(const name of fs.readdirSync(root)){
      const match=/^\.milad-(host|snapshot)-(\d+)-/.exec(name);
      if(!match||match[1]===role)continue;
      try{process.kill(Number(match[2]),0)}catch(e){if(e.code==='ESRCH')continue;throw e}
      throw Error('stop_runtime_before_snapshot');
    }
    process.once('exit',clear);
    return clear;
  }catch(e){clear();throw e}
}
module.exports={advertise};
