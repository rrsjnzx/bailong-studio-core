import {LibraryError} from './cloud-store.mjs'
import {frozenDeviceContext,submitWritingTask,taskPattern} from './writing-tasks.mjs'
import {textDigest} from './site/manuscript.js'
import {executorRoles,leaseMs,countChapterText,preflightFailures} from './site/executor-contract.js'
import {dispatchWorldExecutor} from './world-design.mjs'
import {directorWorkflow,firstDirectedStage,directorId,directorStatus,nextDirectedCall} from './directed-chapters.mjs'

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const stop=(message,status=400)=>{throw new LibraryError(message,status)}
const key=(v)=>{if(typeof v!=='string'||!uuid.test(v))stop('任务或设备编号无效。');return v}
const taskKey=(v)=>{if(typeof v!=='string'||!taskPattern.test(v))stop('章节任务编号无效。');return v}
const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args)
const prefix='executor:'
const day=86400000,registrationLifetime=30*day
const openTask="EXISTS (SELECT 1 FROM writing_tasks t WHERE t.user_id=executor_runs.user_id AND t.task_id=executor_runs.task_id AND t.status='pending' AND t.expires_at>?)"
const liveHost='EXISTS (SELECT 1 FROM executor_hosts h WHERE h.user_id=executor_runs.user_id AND h.id=? AND h.revoked_at IS NULL)'
const readRun=(db,user,taskId)=>stmt(db,'SELECT * FROM executor_runs WHERE user_id=? AND task_id=?',user,taskId).first()

function secret(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')}
async function register(db,user,data,now){
  const label=typeof data.label==='string'?data.label.trim():''
  if(!label||label.length>70||!['browser','service'].includes(data.transport))stop('请填写设备名称并选择连接方式。')
  const token=secret(),deviceId=crypto.randomUUID()
  const changed=await stmt(db,`INSERT INTO executor_hosts(user_id,id,token_hash,label,transport,created_at,valid_until)
    SELECT ?,?,?,?,?,?,? WHERE (SELECT count(*) FROM executor_hosts WHERE user_id=? AND revoked_at IS NULL AND valid_until>?)<30`,
    user,deviceId,await textDigest(token),label,data.transport,now,now+registrationLifetime,user,now).run()
  if(!changed.meta.changes)stop('最多可同时启用 30 台设备，请先撤销不用的设备。',409)
  return {deviceId,token,accountKey:await textDigest('bailong-device:'+user)}
}
async function principal(db,request,identity){
  const token=request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]
  if(!token)stop('缺少执行端授权。',401)
  const now=Date.now(),host=await stmt(db,'SELECT user_id,id,valid_until,unavailable_until,last_error FROM executor_hosts WHERE token_hash=? AND revoked_at IS NULL AND valid_until>?',await textDigest(token),now).first()
  if(!host||(identity&&identity!==host.user_id))stop('执行端授权已过期、撤销或账号不符。',403)
  if(host.valid_until<now+7*day)await stmt(db,'UPDATE executor_hosts SET valid_until=? WHERE user_id=? AND id=? AND revoked_at IS NULL AND valid_until=?',now+registrationLifetime,host.user_id,host.id,host.valid_until).run()
  return host
}
async function expire(db,user,now){
  await stmt(db,`UPDATE executor_runs SET phase=CASE phase WHEN 'leased' THEN 'ready' ELSE 'uncertain' END,
    changed_at=? WHERE user_id=? AND phase IN ('leased','started') AND lease_until<=?`,now,user,now).run()
}
async function status(db,user){
  const now=Date.now();await expire(db,user,now)
  const {results:devices}=await stmt(db,`SELECT id,label,transport,created_at AS createdAt,seen_at AS seenAt,revoked_at AS revokedAt,valid_until AS validUntil,unavailable_until AS unavailableUntil,last_error AS lastError
    FROM executor_hosts WHERE user_id=? ORDER BY revoked_at IS NOT NULL,created_at DESC LIMIT 80`,user).all()
  const {results:runs}=await stmt(db,`SELECT t.task_id AS taskId,t.title,t.book_id AS bookId,t.chapter_id AS chapterId,
    CASE WHEN t.status IN ('submitted','applied') THEN 'done' WHEN t.status<>'pending' THEN 'cancelled'
      WHEN t.expires_at<=? THEN 'expired' ELSE COALESCE(r.phase,'ready') END AS phase,COALESCE(r.stage,0) AS stage,r.model,r.host_id AS deviceId,COALESCE(r.changed_at,m.created_at) AS updatedAt
    ,r.workflow,m.access_route AS accessRoute,m.length_min AS minChars,m.length_max AS maxChars,c.output_count AS submittedChars
    FROM writing_tasks t LEFT JOIN executor_runs r ON t.user_id=r.user_id AND t.task_id=r.task_id
    JOIN writing_modes m ON m.user_id=t.user_id AND m.task_id=t.task_id
    LEFT JOIN executor_checkpoints c ON c.user_id=r.user_id AND c.task_id=r.task_id AND c.stage=2
    WHERE t.user_id=? AND m.access_route='subscription_agents' AND (r.task_id IS NOT NULL OR m.state='queued')
    ORDER BY (t.status='pending' AND t.expires_at>?) DESC,updatedAt DESC LIMIT 60`,now,user,now).all()
  for(const run of runs)if(run.workflow===directorWorkflow){
    const info=await directorStatus(db,user,run.taskId,false)
    Object.assign(run,info)
  }
  return {devices:devices.map(d=>({...d,online:!!d.seenAt&&!d.revokedAt&&d.validUntil>now&&d.seenAt>now-leaseMs})),runs}
}
async function manage(db,user,data,now){
  if(data.action==='register'){
    if(data.transport!=='browser')stop('后台设备请使用配对码注册。')
    return register(db,user,data,now)
  }
  if(data.action==='pair'){
    const label=typeof data.label==='string'?data.label.trim():''
    if(!label||label.length>70)stop('请为后台设备命名。')
    const code=secret().slice(0,32),expiresAt=now+600000
    const r=await db.batch([
      stmt(db,'DELETE FROM executor_enrollments WHERE user_id=? AND (expires_at<=? OR label=?)',user,now,label),
      stmt(db,`INSERT INTO executor_enrollments(code_hash,user_id,label,expires_at) SELECT ?,?,?,? WHERE (SELECT count(*) FROM executor_enrollments WHERE user_id=?)<20`,await textDigest(code),user,label,expiresAt,user),
    ])
    if(!r[1].meta.changes)stop('待配对设备较多，请稍后再试。',409)
    return {code,expiresAt}
  }
  if(data.action==='revoke'){
    const id=key(data.deviceId)
    const [host]=await db.batch([
      stmt(db,'UPDATE executor_hosts SET revoked_at=COALESCE(revoked_at,?) WHERE user_id=? AND id=?',now,user,id),
      stmt(db,`UPDATE executor_runs SET phase=CASE phase WHEN 'leased' THEN 'ready' ELSE 'uncertain' END,changed_at=?
        WHERE user_id=? AND host_id=? AND phase IN ('leased','started')`,now,user,id),
    ])
    if(!host.meta.changes)stop('设备不存在。',404)
    return {revoked:true}
  }
  const id=taskKey(data.taskId)
  if(data.action==='retry'){
    if(data.acceptPossibleCost!==true)stop('请先确认重跑可能产生的额度消耗。',409)
    const r=await stmt(db,`UPDATE executor_runs SET phase='ready',lease=NULL,host_id=NULL,lease_until=NULL,changed_at=?
      WHERE user_id=? AND task_id=? AND phase='uncertain' AND ${openTask}`,now,user,id,now).run()
    if(!r.meta.changes)stop('当前任务不能进行这次重跑。',409)
    return {ready:true}
  }
  if(data.action==='cancel'){
    const [r]=await db.batch([
      stmt(db,`UPDATE writing_tasks SET status='discarded' WHERE user_id=? AND task_id=? AND status='pending'
        AND EXISTS (SELECT 1 FROM writing_modes m WHERE m.user_id=writing_tasks.user_id AND m.task_id=writing_tasks.task_id AND m.access_route='subscription_agents')`,user,id),
      stmt(db,`UPDATE executor_runs SET phase='cancelled',changed_at=? WHERE user_id=? AND task_id=?
        AND EXISTS (SELECT 1 FROM writing_tasks t WHERE t.user_id=executor_runs.user_id AND t.task_id=executor_runs.task_id AND t.status='discarded')`,now,user,id),
    ])
    if(!r.meta.changes)stop('任务已结束，保留当前结果。',409)
    return {cancelled:true}
  }
  stop('未知的设备管理操作。')
}
async function enroll(db,identity,data){
  if(!/^[0-9a-f]{32}$/.test(data.code||'')||!/^[0-9a-f]{64}$/.test(data.token||'')||!uuid.test(data.deviceId||''))stop('设备配对信息无效。',403)
  const codeHash=await textDigest(data.code),now=Date.now()
  const pair=await stmt(db,'SELECT user_id,label FROM executor_enrollments WHERE code_hash=? AND expires_at>?',codeHash,now).first()
  if(!pair||identity&&identity!==pair.user_id)stop('配对码无效、已用或已过期。',403)
  const [result]=await db.batch([
    stmt(db,`INSERT INTO executor_hosts(user_id,id,token_hash,label,transport,created_at,valid_until) SELECT user_id,?,?,label,'service',?,?
      FROM executor_enrollments WHERE code_hash=? AND expires_at>? AND (SELECT count(*) FROM executor_hosts WHERE user_id=? AND revoked_at IS NULL AND valid_until>?)<30
      ON CONFLICT DO NOTHING`,data.deviceId,await textDigest(data.token),now,now+registrationLifetime,codeHash,now,pair.user_id,now),
    stmt(db,'DELETE FROM executor_enrollments WHERE code_hash=?',codeHash),
  ])
  if(!result.meta.changes)stop('未能注册该设备，请检查设备列表后再配对。',409)
  return {deviceId:data.deviceId,accountKey:await textDigest('bailong-device:'+pair.user_id)}
}
async function deliver(db,user,taskId,bucket,directed=false){
  const c=directed?await stmt(db,'SELECT result FROM directed_chapters WHERE user_id=? AND task_id=?',user,taskId).first():await stmt(db,'SELECT output FROM executor_checkpoints WHERE user_id=? AND task_id=? AND stage=2',user,taskId).first()
  if(!c)stop('审稿检查点缺失。',409)
  const phase=directed?'directed_delivery':'delivery'
  try{await submitWritingTask(db,user,taskId,directed?JSON.parse(c.result).draft:c.output,bucket,directed?directorId(taskId):prefix+taskId)}
  catch(e){
    if(e instanceof LibraryError&&[404,409].includes(e.status)){
      await stmt(db,"UPDATE executor_runs SET phase='blocked',changed_at=? WHERE user_id=? AND task_id=? AND phase=?",Date.now(),user,taskId,phase).run()
    }
    throw e
  }
  await stmt(db,"UPDATE executor_runs SET phase='done',changed_at=? WHERE user_id=? AND task_id=? AND phase=?",Date.now(),user,taskId,phase).run()
}
async function claim(db,h,lease,now,bucket,directorCapable){
  const user=h.user_id
  await expire(db,user,now)
  const recovering=await stmt(db,`SELECT r.task_id,r.workflow FROM executor_runs r JOIN writing_tasks t ON t.user_id=r.user_id AND t.task_id=r.task_id
    WHERE r.user_id=? AND r.phase IN ('delivery','directed_delivery') AND (t.status='submitted' OR (t.status='pending' AND t.expires_at>?)) ORDER BY changed_at LIMIT 1`,user,now).first()
  if(recovering){
    try{await deliver(db,user,recovering.task_id,bucket,recovering.workflow===directorWorkflow)}
    catch(e){if(!(e instanceof LibraryError&&[404,409].includes(e.status)))throw e}
  }
  // A request repeated after a lost response recovers that exact lease.
  let run=await stmt(db,`SELECT * FROM executor_runs WHERE user_id=? AND host_id=? AND lease=? AND phase IN ('leased','started') AND ${openTask}`,user,h.id,lease,now).first()
  if(!run){
    if(h.unavailable_until>now)return {task:null,reason:h.last_error}
    const candidate=await stmt(db,`SELECT m.task_id FROM writing_modes m JOIN writing_tasks t ON t.user_id=m.user_id AND t.task_id=m.task_id
      LEFT JOIN executor_runs r ON r.user_id=m.user_id AND r.task_id=m.task_id
      WHERE m.user_id=? AND m.access_route='subscription_agents' AND t.status='pending' AND t.expires_at>?
      AND (m.state='queued' OR (m.device_id='executor:'||m.task_id AND r.phase='ready') OR (?=1 AND m.device_id='director:'||m.task_id AND r.phase='ready'))
      ORDER BY (r.stage IS NOT NULL) DESC,m.created_at,m.task_id LIMIT 1`,user,now,Number(directorCapable)).first()
    if(!candidate)return {task:null}
    const id=candidate.task_id
    const results=await db.batch([
      stmt(db,"UPDATE writing_modes SET state='running',device_id=? WHERE user_id=? AND task_id=? AND state='queued' AND access_route='subscription_agents'",prefix+id,user,id),
      stmt(db,`INSERT INTO executor_runs(user_id,task_id,changed_at) SELECT user_id,task_id,? FROM writing_modes WHERE user_id=? AND task_id=? AND device_id=?
        ON CONFLICT(user_id,task_id) DO NOTHING`,now,user,id,prefix+id),
      stmt(db,`UPDATE executor_runs SET phase='leased',lease=?,host_id=?,lease_until=?,changed_at=? WHERE user_id=? AND task_id=? AND phase='ready' AND ${openTask} AND ${liveHost}`,lease,h.id,now+leaseMs,now,user,id,now,h.id),
    ])
    if(!results[2].meta.changes)return {task:null}
    run=await readRun(db,user,id)
  }
  return {task:{taskId:run.task_id,role:run.workflow===directorWorkflow?'director':executorRoles[run.stage],lease,phase:run.phase,leaseUntil:run.lease_until}}
}
async function operateDirector(db,h,data,now,bucket){
  const user=h.user_id,id=taskKey(data.taskId),lease=key(data.lease)
  const role='director'
  const guard=`user_id=? AND task_id=? AND workflow=? AND lease=? AND host_id=? AND ${liveHost} AND ${openTask}`
  const args=[user,id,directorWorkflow,lease,h.id,h.id,now]
  if(data.action==='checkpoint'){
    if(typeof data.output!=='string'||!data.output.trim()||data.output.length>100000||typeof data.model!=='string'||!data.model.trim()||data.model.length>120)stop('导演回单无效。')
    const hash=await textDigest(data.output)
    const prior=await stmt(db,'SELECT model,output_hash FROM executor_checkpoints WHERE user_id=? AND task_id=? AND host_id=? AND lease=?',user,id,h.id,lease).first()
    if(prior){
      if(prior.model!==data.model||prior.output_hash!==hash)stop('回执已经登记过不同内容。',409)
      return {accepted:true}
    }
    const run=await stmt(db,`SELECT stage,model FROM executor_runs WHERE ${guard} AND phase IN ('started','uncertain')`,...args).first()
    if(!run||run.model&&data.model!==run.model)stop('任务已经取消、换人领取或更换了模型。',409)
    const {next}=await nextDirectedCall(db,user,id)
    if(!next)stop('导演任务已经完成。',409)
    const receipt={model:data.model}
    for(const k of ['responseIdSha256','requestIdSha256','startedAt','completedAt'])if(typeof data.receipt?.[k]==='string'&&data.receipt[k].length<=100)receipt[k]=data.receipt[k]
    const saved={stage:next.stage,text:data.output,receipt}
    let following
    try{following=await nextDirectedCall(db,user,id,saved)}catch(error){
      await db.batch([stmt(db,`UPDATE executor_runs SET phase='blocked',changed_at=? WHERE ${guard}`,now,...args),stmt(db,'UPDATE directed_chapters SET failure=? WHERE user_id=? AND task_id=? AND changes()>0',error.message,user,id)])
      stop('该次模型回单无法形成有效的下一步。已暂停，作者可查看说明。',409)
    }
    const [accepted]=await db.batch([
      stmt(db,`INSERT INTO executor_checkpoints(user_id,task_id,stage,lease,host_id,model,output,output_hash,output_count,accepted_at)
        SELECT user_id,task_id,stage,lease,host_id,?,?,?,?,? FROM executor_runs WHERE ${guard} AND phase IN ('started','uncertain') AND stage=? ON CONFLICT DO NOTHING`,
        data.model,JSON.stringify(saved),hash,countChapterText(data.output),now,...args,run.stage),
      stmt(db,`UPDATE executor_runs SET phase=?,stage=stage+1,lease=NULL,host_id=NULL,lease_until=NULL,model=?,changed_at=? WHERE ${guard} AND stage=? AND changes()>0`,
        following.result?'directed_delivery':'ready',data.model,now,...args,run.stage),
      stmt(db,'UPDATE directed_chapters SET step=?,result=?,failure=NULL WHERE user_id=? AND task_id=? AND changes()>0',following.next?.stage||'done',following.result?JSON.stringify(following.result):null,user,id),
    ])
    if(!accepted.meta.changes){
      const duplicate=await stmt(db,'SELECT output_hash,model FROM executor_checkpoints WHERE user_id=? AND task_id=? AND host_id=? AND lease=?',user,id,h.id,lease).first()
      if(duplicate?.model===data.model&&duplicate.output_hash===hash)return {accepted:true}
      stop('该阶段的有效领取者已改变。',409)
    }
    if(following.result)await deliver(db,user,id,bucket,true)
    return {accepted:true,delivered:!!following.result}
  }
  await expire(db,user,now)
  const run=await stmt(db,`SELECT stage,model,phase FROM executor_runs WHERE ${guard} AND phase IN ('leased','started')`,...args).first()
  if(!run)stop('导演场景已取消或租约已失效。',409)
  if(data.action==='context'){
    const {next}=await nextDirectedCall(db,user,id)
    return {taskId:id,role,model:run.model,...next}
  }
  if(data.action==='begin'){
    if(run.phase==='started')return {phase:'started'}
    const [r]=await db.batch([stmt(db,`UPDATE executor_runs SET phase='started',lease_until=?,changed_at=? WHERE ${guard} AND phase='leased' AND
      EXISTS(SELECT 1 FROM directed_chapters d WHERE d.user_id=executor_runs.user_id AND d.task_id=executor_runs.task_id AND d.attempts<json_extract(d.config,'$.maxCalls'))`,now+leaseMs,now,...args),
      stmt(db,'UPDATE directed_chapters SET attempts=attempts+1 WHERE user_id=? AND task_id=? AND changes()>0',user,id)])
    if(!r.meta.changes){
      await db.batch([stmt(db,`UPDATE executor_runs SET phase='blocked' WHERE ${guard} AND phase='leased'`,...args),stmt(db,'UPDATE directed_chapters SET failure=? WHERE user_id=? AND task_id=? AND changes()>0','作者批准的调用次数已用完。',user,id)])
      stop('场景预算或租约已变更，已停止发起新的调用。',409)
    }
    return {phase:'started'}
  }
  if(data.action==='renew'||data.action==='release'&&run.phase==='leased'||data.action==='uncertain'&&run.phase==='started'){
    const phase={renew:run.phase,release:'ready',uncertain:'uncertain'}[data.action]
    const r=await stmt(db,`UPDATE executor_runs SET phase=?,lease_until=?,changed_at=? WHERE ${guard} AND phase=?`,phase,now+leaseMs,now,...args,run.phase).run()
    if(!r.meta.changes)stop('执行状态已改变。',409)
    return {phase}
  }
  if(data.action==='preflight-failed'&&Object.hasOwn(preflightFailures,data.code)){
    await db.batch([stmt(db,`UPDATE executor_runs SET phase='ready',lease=NULL,host_id=NULL,lease_until=NULL,changed_at=? WHERE ${guard} AND phase=?`,now,...args,run.phase),
      stmt(db,'UPDATE directed_chapters SET attempts=MAX(0,attempts-?) WHERE user_id=? AND task_id=? AND changes()>0',Number(run.phase==='started'),user,id),
      stmt(db,'UPDATE executor_hosts SET unavailable_until=?,last_error=? WHERE user_id=? AND id=?',now+60000,data.code,user,h.id)])
    return {ready:true}
  }
  stop('导演阶段操作无效。',409)
}

async function operate(db,h,data,now,bucket){
  const user=h.user_id
  await stmt(db,'UPDATE executor_hosts SET seen_at=? WHERE user_id=? AND id=? AND revoked_at IS NULL AND (seen_at IS NULL OR seen_at<?)',now,user,h.id,now-20000).run()
  if(data.action==='ping')return {online:true,accountKey:await textDigest('bailong-device:'+user)}
  if(typeof data.action==='string'&&data.action.startsWith('world-')){
    if(data.action==='world-claim'&&h.unavailable_until>now)return {task:null}
    return dispatchWorldExecutor(db,user,h.id,data)
  }
  const lease=key(data.lease)
  if(data.action==='claim')return claim(db,h,lease,now,bucket,data.directorVersion===1)
  const taskId=taskKey(data.taskId)
  if(data.role==='director')return operateDirector(db,h,data,now,bucket)
  const stage=executorRoles.indexOf(data.role)
  if(stage<0)stop('执行阶段无效。')
  const args=[user,taskId,stage,lease,h.id]
  const where=`user_id=? AND task_id=? AND stage=? AND lease=? AND host_id=? AND ${liveHost} AND ${openTask}`
  if(data.action==='checkpoint'){
    const result=data.output
    if(typeof result!=='string'||!result.trim()||result.length>(stage===0?10000:120000)||typeof data.model!=='string'||!data.model.trim()||data.model.length>120)stop('模型或阶段产物无效。')
    const hash=await textDigest(result)
    const previous=await stmt(db,'SELECT lease,host_id,model,output_hash FROM executor_checkpoints WHERE user_id=? AND task_id=? AND stage=?',user,taskId,stage).first()
    if(previous){
      if(previous.lease!==lease||previous.host_id!==h.id||previous.output_hash!==hash||previous.model!==data.model)stop('阶段已有另一份回执。',409)
    }else{
      const [saved]=await db.batch([
        stmt(db,`INSERT INTO executor_checkpoints(user_id,task_id,stage,lease,host_id,model,output,output_hash,output_count,accepted_at)
          SELECT user_id,task_id,stage,lease,host_id,?,?,?,?,? FROM executor_runs WHERE ${where} AND phase IN ('started','uncertain') AND (model IS NULL OR model=?)
          ON CONFLICT(user_id,task_id,stage) DO NOTHING`,data.model,result,hash,countChapterText(result),now,...args,h.id,now,data.model),
        stmt(db,`UPDATE executor_runs SET phase=?,stage=?,lease=NULL,lease_until=NULL,host_id=NULL,model=?,changed_at=? WHERE ${where}
          AND EXISTS (SELECT 1 FROM executor_checkpoints c WHERE c.user_id=executor_runs.user_id AND c.task_id=executor_runs.task_id AND c.stage=executor_runs.stage AND c.lease=? AND c.output_hash=?)`,
          stage===2?'delivery':'ready',Math.min(2,stage+1),data.model,now,...args,h.id,now,lease,hash),
      ])
      if(!saved.meta.changes){
        const c=await stmt(db,'SELECT lease,host_id,output_hash,model FROM executor_checkpoints WHERE user_id=? AND task_id=? AND stage=?',user,taskId,stage).first()
        if(!c||c.lease!==lease||c.host_id!==h.id||c.output_hash!==hash||c.model!==data.model)stop('任务已撤回、重新领取或模型发生变化，已保留现稿。',409)
      }
    }
    if(stage===2)await deliver(db,user,taskId,bucket)
    return {accepted:true,delivered:stage===2}
  }
  await expire(db,user,now)
  const run=await stmt(db,`SELECT * FROM executor_runs WHERE ${where} AND phase IN ('leased','started')`,...args,h.id,now).first()
  if(!run)stop('租约已失效或任务已取消。',409)
  if(data.action==='context'){
    const mode=await stmt(db,'SELECT mode,conversation_notes,length_min,length_max FROM writing_modes WHERE user_id=? AND task_id=?',user,taskId).first()
    const rows=await stmt(db,'SELECT stage,output FROM executor_checkpoints WHERE user_id=? AND task_id=? AND stage<? ORDER BY stage',user,taskId,stage).all()
    return {taskId,role:data.role,mode:mode.mode,context:await frozenDeviceContext(db,user,bucket,taskId,500000),model:run.model,
      ...(mode.length_min?{lengthRange:{min:mode.length_min,max:mode.length_max}}:{}),conversationNotes:mode.mode==='original'?mode.conversation_notes||'':'',previous:rows.results.map(c=>({role:executorRoles[c.stage],text:c.output}))}
  }
  if(data.action==='preflight-failed'){
    if(!Object.hasOwn(preflightFailures,data.code))stop('模型调用前的故障原因无效。')
    const [released]=await db.batch([
      stmt(db,`UPDATE executor_runs SET phase='ready',lease=NULL,host_id=NULL,lease_until=NULL,changed_at=? WHERE ${where} AND phase IN ('leased','started')`,now,...args,h.id,now),
      stmt(db,'UPDATE executor_hosts SET unavailable_until=?,last_error=? WHERE user_id=? AND id=? AND revoked_at IS NULL',now+60000,data.code,user,h.id),
    ])
    if(!released.meta.changes)stop('任务已变更。',409)
    return {ready:true}
  }
  if(!['begin','renew','uncertain','release'].includes(data.action))stop('未知的执行端操作。')
  const phase={begin:'started',renew:run.phase,uncertain:'uncertain',release:'ready'}[data.action]
  if(data.action==='release'&&run.phase!=='leased'||data.action==='uncertain'&&run.phase!=='started')stop('当前执行阶段禁止此操作。',409)
  const r=await stmt(db,`UPDATE executor_runs SET phase=?,lease_until=?,changed_at=? WHERE ${where} AND phase=?`,phase,now+leaseMs,now,...args,h.id,now,run.phase).run()
  if(!r.meta.changes)stop('执行状态已改变，请重新读取。',409)
  return {phase,leaseUntil:now+leaseMs}
}
export async function executorHttp(request,db,user,url,readJson,json,bucket){
  if(!db)stop('执行调度存储暂不可用。',503)
  const auth=request.headers.has('Authorization')
  if(request.method==='GET'&&!auth){
    if(!user)stop('请先登录书屋。',401)
    return json(await status(db,user))
  }
  if(request.method!=='POST')stop('请求方式无效。',405)
  const data=await readJson(request,auth||user?800000:2000)
  if(!data||typeof data!=='object')stop('请求正文无效。')
  if(data.action==='enroll')return json(await enroll(db,user,data))
  if(auth)return json(await operate(db,await principal(db,request,user),data,Date.now(),bucket))
  if(!user)stop('请先登录书屋。',401)
  if(request.headers.get('origin')!==url.origin)stop('请从本站管理设备。',403)
  return json(await manage(db,user,data,Date.now()))
}
export async function managedRunStatus(db,user,taskId){
  await expire(db,user,Date.now())
  const run=await readRun(db,user,taskId)
  if(!run)return {}
  const host=run.host_id?await stmt(db,'SELECT label,seen_at,revoked_at FROM executor_hosts WHERE user_id=? AND id=?',user,run.host_id).first():null
  return {executorPhase:run.phase,workflow:run.workflow,stage:executorRoles[run.stage],deviceOnline:!!host&&!host.revoked_at&&host.seen_at>Date.now()-leaseMs,
    deviceLabel:host?.label??null,model:run.model,...(run.workflow===directorWorkflow?await directorStatus(db,user,taskId):{}),message:run.phase==='uncertain'?'执行回执待核对。作者可在 AI 接入页决定是否重跑这一阶段。':'进度与检查点已保存在书屋，可在 AI 接入页查看。'}
}
