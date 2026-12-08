import { LibraryError } from './cloud-store.mjs'
import { valid } from './workspace-tools.mjs'
import { readWorldProjectView, runWorldProjectTool } from './world-projects.mjs'
import { specialties, topicFieldNames, worldDesignTools } from './site/world-design.js'
import { textDigest } from './site/manuscript.js'

export { worldDesignTools }
const fail=(message,status=400)=>{throw new LibraryError(message,status)}
const key=(v,label)=>str(v,label,200,true)
function str(value,label,max,required=false){
  if(value===undefined&&!required)return ''
  if(typeof value!=='string'||value.length>max||(required&&!value.trim()))fail(label+'无效或超过长度上限。')
  return value
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function selected(values,max,label){
  if(!Array.isArray(values)||values.length>max||values.some(v=>typeof v!=='string'||!v||v.length>200))fail(label+'无效或超过数量上限。')
  return [...new Set(values)]
}
function allowedKeys(obj,names){
  if(!obj||typeof obj!=='object'||Array.isArray(obj)||Object.keys(obj).some(k=>!names.includes(k)))fail('委托包含未支持的字段。')
}
function freezeSpec(data){
  allowedKeys(data,['action','jobId','projectId','ifRevision','specialty','assignment','material','topicId','topicFields','entryIds','skillIds','accessRoute','mode','deviceId','conversationNotes','workflow'])
  const accessRoute=data.accessRoute??'codex_web',mode=data.mode??'independent'
  if(!['codex_web','subscription_agents'].includes(accessRoute)||!['original','independent'].includes(mode))fail('接入路线或讨论方式无效。')
  const workflow=data.workflow??'single'
  if(!['single','panel'].includes(workflow)||workflow==='panel'&&accessRoute!=='subscription_agents')fail('会审只适用于作者选定的订阅设备。')
  const deviceId=str(data.deviceId,'执行设备',200,accessRoute==='subscription_agents')
  if(deviceId&&accessRoute!=='subscription_agents')fail('直连委托不使用订阅设备。')
  const conversationNotes=str(data.conversationNotes,'作者确认的讨论要点',12000)
  if(mode==='independent'&&conversationNotes.trim())fail('独立任务请清空前次讨论要点。')
  const jobId=key(data.jobId,'委托编号')
  if(!uuid.test(jobId)||typeof data.specialty!=='string'||!Object.hasOwn(specialties,data.specialty))fail('请选择有效的专精与委托编号。')
  const topicFields=selected(data.topicFields??[],Object.keys(topicFieldNames).length,'议题字段')
  const topicId=str(data.topicId,'议题',200)
  const skillIds=selected(data.skillIds??[],64,'本项目专精 Skill')
  if(topicFields.some(f=>!Object.hasOwn(topicFieldNames,f))||topicFields.length&&!topicId)fail('选定的议题字段无效。')
  return {jobId,projectId:key(data.projectId,'世界观项目'),revision:key(data.ifRevision,'资料修订'),
    specialty:data.specialty,assignment:str(data.assignment,'设计问题',12000,true),material:str(data.material,'补充材料',40000),
    topicId,topicFields,entryIds:selected(data.entryIds??[],1000,'参考条目'),...(skillIds.length?{skillIds}:{}),
    ...(data.accessRoute||data.mode||deviceId||conversationNotes||data.workflow?{accessRoute,mode,deviceId,conversationNotes,...(data.workflow?{workflow}:{})}:{})}
}
const directions='按本次选定的条目和 Skill 完成委托。候选中列出依据的条目编号，区分已有记录与新建议，再提交作者审核。'
function packet(project,spec){
  const entries=new Map(project.entries.map(e=>[e.id,e]))
  const chosen=spec.entryIds.map(id=>{
    const entry=entries.get(id)
    if(!entry||entry.status!=='confirmed')fail('参考条目须为本项目中经作者确认的设定。',409)
    // Canvas back-references are private author navigation, outside the selected text.
    const {canvasOrigin,...selected}=entry
    return selected
  })
  const topic=spec.topicId?project.topics.find(t=>t.id===spec.topicId):null
  const skills=(spec.skillIds||[]).map(id=>{
    const s=project.designSkills?.find(r=>r.id===id&&r.enabled)
    if(!s)fail('所选专精 Skill 已停用或不属于本项目，请重新核对。',409)
    return {id:s.id,title:s.title,version:s.version,instructions:s.instructions}
  })
  if(spec.topicId&&!topic)fail('所选议题已失效。',409)
  return {project:{id:project.id,title:project.title,revision:project.revision},
    specialty:specialties[spec.specialty][0],instructions:directions+' '+specialties[spec.specialty][1],
    assignment:spec.assignment,authorMaterial:spec.material,mode:spec.mode||'independent',workflow:spec.workflow||'single',...(spec.mode==='original'&&spec.conversationNotes?{conversationNotes:spec.conversationNotes}:{}),
    topic:topic?{id:topic.id,title:topic.title,...Object.fromEntries(spec.topicFields.map(f=>[f,topic[f]]))}:null,
    ...(skills.length?{skills}:{}),entries:chosen}
}
const charactersPerPage=16000
function pagesFor(content){
  const pages=[]
  for(let index=0;index<content.length;){
    let end=Math.min(index+charactersPerPage,content.length)
    const last=content.charCodeAt(end-1)
    if(last>=0xd800&&last<=0xdbff)end--
    pages.push(content.slice(index,end))
    index=end
  }
  return pages
}
function pageInserts(db,user,jobId,hash,pages){
  // One worker request may freeze a multi-megabyte book of selected entries.
  // Group small reader pages into bounded SQL calls, retaining random access.
  const sql='INSERT INTO world_design_pages(user_id,job_id,page,body) SELECT ?,?,?+CAST(p.key AS INTEGER),p.value FROM json_each(?) p WHERE EXISTS (SELECT 1 FROM world_design_jobs WHERE user_id=? AND id=? AND request_hash=?) ON CONFLICT(user_id,job_id,page) DO NOTHING'
  const statements=[],encoder=new TextEncoder(),batchLimit=640000
  let start=0,characters=[],bytes=2
  function flush(){
    statements.push(db.prepare(sql).bind(user,jobId,start,'['+characters.join(',')+']',user,jobId,hash))
    start+=characters.length;characters=[];bytes=2
  }
  for(const page of pages){
    const encoded=JSON.stringify(page),size=encoder.encode(encoded).byteLength+1
    if(bytes+size>batchLimit&&characters.length)flush()
    characters.push(encoded);bytes+=size
  }
  if(characters.length)flush()
  return statements
}
const columns="j.id AS jobId,j.project_id AS projectId,j.revision,j.specialty,j.title,j.topic_id AS topicId,j.created_at AS createdAt,j.page_count AS pageCount,j.proposal_id AS proposalId,j.access_route AS accessRoute,j.mode,j.workflow,j.device_id AS deviceId,j.run_phase AS phase,j.lease_until AS leaseUntil,j.run_error AS runError,j.run_receipt AS runReceipt,CASE WHEN j.proposal_id IS NOT NULL THEN 'submitted' WHEN j.run_phase='cancelled' THEN 'cancelled' WHEN w.revision=j.revision THEN 'open' ELSE 'stale' END AS status"
const join=' FROM world_design_jobs j JOIN world_projects w ON w.user_id=j.user_id AND w.id=j.project_id '
async function job(db,user,id){
  const result=await db.prepare('SELECT '+columns+',j.lease,j.request_hash AS requestHash,j.submission_hash AS submissionHash,j.grant_secret AS grantSecret,j.selected_ids AS selectedIds'+join+' WHERE j.user_id=? AND j.id=?').bind(user,key(id,'委托编号')).first()
  if(!result)fail('未找到这个世界设计委托。',404)
  return result
}
const publicJob=({requestHash,submissionHash,grantSecret,selectedIds,lease,...rest})=>rest
async function list(db,user,args,openOnly){
  const clauses=['j.user_id=?'],values=[user]
  if(args.projectId){clauses.push('j.project_id=?');values.push(key(args.projectId,'项目编号'))}
  if(openOnly)clauses.push("j.proposal_id IS NULL AND w.revision=j.revision AND j.access_route='codex_web' AND j.run_phase<>'cancelled'")
  const offset=args.offset??0
  if(!Number.isSafeInteger(offset)||offset<0)fail('翻页位置无效。')
  const {results}=await db.prepare('SELECT '+columns+join+' WHERE '+clauses.join(' AND ')+' ORDER BY j.created_at DESC,j.id LIMIT 31 OFFSET ?').bind(...values,offset).all()
  return {jobs:results.slice(0,30),nextOffset:results.length>30?offset+30:null}
}
async function issue(db,user,data){
  const spec=freezeSpec(data),hash=await textDigest(JSON.stringify(spec))
  const existing=await db.prepare('SELECT request_hash AS hash FROM world_design_jobs WHERE user_id=? AND id=?').bind(user,spec.jobId).first()
  if(existing){
    if(existing.hash!==hash)fail('该委托编号已被另一份指令使用。',409)
    return publicJob(await job(db,user,spec.jobId))
  }
  const {project}=await readWorldProjectView(db,user,spec.projectId)
  if(project.revision!==spec.revision)fail('资料已更新，请刷新后重新核对取材。',409)
  const pages=pagesFor(JSON.stringify(packet(project,spec)))
  const title=spec.assignment.trim().slice(0,120)
  const via=spec.accessRoute||'codex_web',now=Date.now()
  const hostGuard=via==='subscription_agents'?' AND EXISTS (SELECT 1 FROM executor_hosts WHERE user_id=? AND id=? AND revoked_at IS NULL AND valid_until>?)':''
  const put=db.prepare('INSERT INTO world_design_jobs(user_id,id,project_id,revision,specialty,title,topic_id,selected_ids,request_hash,grant_secret,created_at,page_count,access_route,mode,device_id,workflow) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM world_projects WHERE user_id=? AND id=? AND revision=?)'+hostGuard+' ON CONFLICT(user_id,id) DO NOTHING')
    .bind(user,spec.jobId,spec.projectId,spec.revision,spec.specialty,title,spec.topicId,JSON.stringify(spec.entryIds),hash,crypto.randomUUID(),now,pages.length,via,spec.mode||'independent',spec.deviceId||null,spec.workflow||'single',user,spec.projectId,spec.revision,...(via==='subscription_agents'?[user,spec.deviceId,now]:[]))
  await db.batch([put,...pageInserts(db,user,spec.jobId,hash,pages)])
  const saved=await db.prepare('SELECT request_hash AS hash FROM world_design_jobs WHERE user_id=? AND id=?').bind(user,spec.jobId).first()
  if(saved?.hash!==hash)fail('项目、配对设备或委托已经改变，请刷新后核对。',409)
  return publicJob(await job(db,user,spec.jobId))
}
function stable(value){
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]))
  return value
}
const utf8=new TextEncoder()
const grantKey=row=>crypto.subtle.importKey('raw',utf8.encode(row.grantSecret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
const grantData=(row,session,until)=>utf8.encode([row.jobId,row.revision,session,until].join('|'))
async function grant(row,session,until){
  const bytes=await crypto.subtle.sign('HMAC',await grantKey(row),grantData(row,session,until))
  const hex=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
  return [session,until,hex].join('.')
}
async function checkGrant(row,value,required){
  const parts=typeof value==='string'&&value.length<=160?value.split('.'):[]
  const [session,number,hex]=parts,until=Number(number)
  if(parts.length!==3||!uuid.test(session)||!/^\d{1,6}$/.test(number)||!Number.isInteger(until)||until<required||until>row.pageCount||!/^[\da-f]{64}$/.test(hex))fail('请从第一页起按返回的分页凭据连续读完冻结资料。',409)
  const signature=Uint8Array.from(hex.match(/../g),pair=>parseInt(pair,16))
  if(!await crypto.subtle.verify('HMAC',await grantKey(row),signature,grantData(row,session,until)))fail('分页凭据与本次委托不匹配。',409)
  return session
}
async function submit(db,user,args,row,device){
  const {entry,reason,targetId=''}=args
  if(targetId&&!JSON.parse(row.selectedIds).includes(targetId))fail('修改目标必须是本次委托中已勾选的条目。')
  // New entries get a stable ID from the project's proposal writer. A client
  // cannot supply an ID pointing at an out-of-scope entry.
  if(entry.id && entry.id!==targetId)fail('新增条目请省略 id；修改请沿用已勾选条目的编号。')
  const hash=await textDigest(JSON.stringify(stable({entry,reason,targetId})))
  if(row.submissionHash){
    if(row.submissionHash!==hash)fail('本委托已提交另一份成果。请为新方向建立新委托。',409)
    return {jobId:row.jobId,projectId:row.projectId,proposalId:row.proposalId,status:'submitted'}
  }
  await checkGrant(row,args.readReceipt,row.pageCount)
  const proposal={projectId:row.projectId,ifRevision:row.revision,proposalId:row.jobId,entry,reason}
  if(row.topicId)proposal.topicId=row.topicId
  if(targetId)proposal.targetId=targetId
  const receipt=await runWorldProjectTool('propose_world_entry',proposal,db,user,device?{...device,hash,jobId:row.jobId}:undefined)
  if(device){
    const saved=await job(db,user,row.jobId)
    if(saved.submissionHash!==hash||saved.phase!=='submitted'||saved.proposalId!==receipt.proposalId)fail('执行授权或委托状态已改变，请查看是否已实际送审。',409)
    return {jobId:row.jobId,projectId:row.projectId,proposalId:saved.proposalId,status:'submitted'}
  }
  await db.prepare('UPDATE world_design_jobs SET submission_hash=?,proposal_id=? WHERE user_id=? AND id=? AND (submission_hash IS NULL OR submission_hash=?)')
    .bind(hash,receipt.proposalId,user,row.jobId,hash).run()
  return {jobId:row.jobId,projectId:row.projectId,proposalId:receipt.proposalId,status:'submitted'}
}
function ready(db,user){if(!user)fail('请先登录白龙书屋。',401);if(!db)fail('委托存储暂不可用。',503)}
export async function runWorldDesignTool(name,args,db,user){
  ready(db,user)
  const definition=worldDesignTools.find(t=>t.name===name)
  if(!definition||!valid(args,definition.inputSchema))fail('世界设计委托工具参数无效。')
  if(name==='list_world_design_jobs')return list(db,user,args,true)
  const row=await job(db,user,args.jobId)
  if(row.accessRoute!=='codex_web'||row.phase==='cancelled')fail('这份委托只开放给作者选定的执行路线。',403)
  if(name==='submit_world_design_proposal')return submit(db,user,args,row)
  return readFrozenPage(db,user,args,row)
}
async function readFrozenPage(db,user,args,row){
  const page=args.page??0
  if(!Number.isSafeInteger(page)||page<0||page>=row.pageCount)fail('已超过委托资料的最后一页。')
  const session=page===0&&!args.cursor?crypto.randomUUID():await checkGrant(row,args.cursor,page)
  const part=await db.prepare('SELECT body AS text FROM world_design_pages WHERE user_id=? AND job_id=? AND page=?').bind(user,row.jobId,page).first()
  if(!part)fail('委托资料的这一页暂不可用。',503)
  const nextPage=page+1<row.pageCount?page+1:null,proof=await grant(row,session,page+1)
  return {...publicJob(row),page,nextPage,nextCursor:nextPage===null?null:proof,...(nextPage===null?{readReceipt:proof}:{}),text:part.text}
}

const leaseMs=180000
const liveHost="EXISTS (SELECT 1 FROM executor_hosts h WHERE h.user_id=world_design_jobs.user_id AND h.id=world_design_jobs.device_id AND h.revoked_at IS NULL AND h.valid_until>?)"
const currentProject="EXISTS (SELECT 1 FROM world_projects w WHERE w.user_id=world_design_jobs.user_id AND w.id=world_design_jobs.project_id AND w.revision=world_design_jobs.revision)"
const allowedDeviceKeys={claim:[],page:['page','cursor'],begin:['readReceipt'],renew:[],uncertain:['message'],submit:['readReceipt','entry','reason','targetId','model','receipt','agents']}
function agentReceipt(data){
  const receipt=data.receipt??{}
  allowedKeys(receipt,['inputSha256','outputSha256','responseIdSha256','startedAt','completedAt'])
  for(const field of ['inputSha256','outputSha256','responseIdSha256'])if(receipt[field]!=null&&!/^[0-9a-f]{64}$/i.test(receipt[field]))fail('执行回执摘要无效。')
  for(const field of ['startedAt','completedAt'])if(receipt[field]!=null&&!(typeof receipt[field]==='string'&&receipt[field].length<=50||Number.isFinite(receipt[field])))fail('执行回执时间无效。')
  return {model:str(data.model,'执行模型',120),...receipt}
}
function checkedReceipt(data,workflow){
  const receipt=agentReceipt(data)
  if(workflow==='panel'){
    const roles=['design','stress','editor']
    if(!Array.isArray(data.agents)||data.agents.length!==3)fail('会审需要三份专家回执。')
    receipt.agents=data.agents.map((agent,i)=>{
      allowedKeys(agent,['role','model','receipt'])
      if(agent.role!==roles[i]||!agent.model||!agent.receipt?.outputSha256)fail('会审角色或回执摘要不完整。')
      const {model,...details}=agentReceipt(agent)
      return {role:agent.role,model,receipt:details}
    })
  }else if(data.agents!==undefined)fail('单专家委托不能使用会审回执。')
  return JSON.stringify(receipt)
}
export async function dispatchWorldExecutor(db,user,deviceId,data){
  ready(db,user)
  const op=String(data?.action||'').replace(/^world-/,'')
  if(!Object.hasOwn(allowedDeviceKeys,op)||data.action!=='world-'+op)fail('未知世界委托设备操作。')
  allowedKeys(data,['action','lease',...(op==='claim'?[]:['jobId']),...allowedDeviceKeys[op]])
  const lease=data.lease,now=Date.now(),until=now+leaseMs
  if(!uuid.test(lease||''))fail('设备租约编号无效。')
  key(deviceId,'已配对设备')
  if(op==='claim'){
    const exists=await db.prepare("SELECT id FROM world_design_jobs WHERE user_id=? AND device_id=? AND lease=? AND access_route='subscription_agents' AND run_phase IN ('leased','running') AND lease_until>? AND "+currentProject+' AND '+liveHost).bind(user,deviceId,lease,now,now).first()
    if(!exists){
      const sql="UPDATE world_design_jobs SET lease=?,lease_until=?,run_phase='leased',run_error=NULL WHERE user_id=? AND device_id=? AND id=(SELECT id FROM world_design_jobs WHERE user_id=? AND device_id=? AND access_route='subscription_agents' AND proposal_id IS NULL AND (run_phase='ready' OR run_phase='leased' AND lease_until<=?) AND "+currentProject+" ORDER BY created_at,id LIMIT 1) AND "+liveHost
      await db.prepare(sql).bind(lease,until,user,deviceId,user,deviceId,now,now).run()
    }
    const task=await db.prepare("SELECT id AS jobId,lease,lease_until AS leaseUntil,mode,workflow,specialty,title,page_count AS pageCount,run_phase AS phase FROM world_design_jobs WHERE user_id=? AND device_id=? AND lease=? AND access_route='subscription_agents' AND run_phase IN ('leased','running') AND lease_until>? AND "+currentProject+' AND '+liveHost).bind(user,deviceId,lease,now,now).first()
    return {task:task||null}
  }
  const id=key(data.jobId,'委托编号')
  const row=await job(db,user,id)
  if(row.deviceId!==deviceId||row.accessRoute!=='subscription_agents')fail('该设备未获此项委托。',403)
  if(row.lease!==lease)fail('该次委托已结束或被重新领取。',409)
  const active=await db.prepare('SELECT id FROM executor_hosts WHERE user_id=? AND id=? AND revoked_at IS NULL AND valid_until>?').bind(user,deviceId,now).first()
  if(!active)fail('设备已撤销或授权已过期。',403)
  if(op==='submit'){
    const args=Object.fromEntries(['jobId','entry','reason','targetId','readReceipt'].filter(key=>data[key]!==undefined).map(key=>[key,data[key]]))
    if(!valid(args,worldDesignTools.find(t=>t.name==='submit_world_design_proposal').inputSchema))fail('设备提交的候选条目或依据格式不正确。')
  }
  if(op==='submit'&&row.phase==='submitted'){
    const result=await submit(db,user,data,row)
    return {...result,...JSON.parse(row.runReceipt||'{}')}
  }
  if(row.status!=='open'||!['leased','running'].includes(row.phase))fail('委托或世界版本已改变，无法继续。',409)
  const scope=" WHERE user_id=? AND id=? AND device_id=? AND lease=? AND "+currentProject+' AND '+liveHost
  const params=[user,id,deviceId,lease,now]
  if(op==='uncertain'){
    const changed=await db.prepare("UPDATE world_design_jobs SET run_phase='uncertain',run_error=?"+scope+" AND run_phase IN ('leased','running')").bind(str(data.message,'运行说明',500)||'执行回执不明，请核对用量后决定是否重试。',...params).run()
    if(!changed.meta.changes)fail('运行状态已更新。',409)
    return {status:'uncertain'}
  }
  if(row.leaseUntil<=now)fail('设备租约已到期。已开始的模型任务请先核对用量。',409)
  if(op==='page')return readFrozenPage(db,user,data,row)
  if(op==='renew'){
    const changed=await db.prepare("UPDATE world_design_jobs SET lease_until=?"+scope+" AND lease_until>? AND run_phase IN ('leased','running')").bind(until,...params,now).run()
    if(!changed.meta.changes)fail('执行许可已改变。',409)
    return {leaseUntil:until}
  }
  if(op==='begin'){
    await checkGrant(row,data.readReceipt,row.pageCount)
    const changed=await db.prepare("UPDATE world_design_jobs SET run_phase='running',lease_until=?"+scope+" AND run_phase='leased' AND lease_until>?").bind(until,...params,now).run()
    if(changed.meta.changes)return {started:true,alreadyStarted:false,leaseUntil:until}
    const current=await db.prepare("SELECT lease_until AS leaseUntil FROM world_design_jobs"+scope+" AND run_phase='running' AND lease_until>?").bind(...params,now).first()
    if(current)return {started:true,alreadyStarted:true,leaseUntil:current.leaseUntil}
    fail('启动许可已改变。',409)
  }
  if(row.phase!=='running')fail('请先读完资料并领取启动许可。',409)
  const receipt=checkedReceipt(data,row.workflow)
  const result=await submit(db,user,data,row,{deviceId,lease,receipt})
  return {...result,...JSON.parse(receipt)}
}
async function authorRunAction(db,user,data){
  const row=await job(db,user,key(data.jobId,'委托编号'))
  if(row.projectId!==key(data.projectId,'项目编号')||row.accessRoute!=='subscription_agents'||row.status!=='open')fail('这份设备委托的状态已经改变。',409)
  const now=Date.now()
  if(data.action==='cancelDevice'){
    const result=await db.prepare("UPDATE world_design_jobs SET run_phase='cancelled',lease=NULL,lease_until=NULL WHERE user_id=? AND id=? AND proposal_id IS NULL AND run_phase<>'submitted'").bind(user,row.jobId).run()
    if(!result.meta.changes)fail('委托已送审。',409)
    return {status:'cancelled'}
  }
  if(data.confirmRisk!==true)fail('重试前请确认可能再次消耗额度。')
  const result=await db.prepare("UPDATE world_design_jobs SET run_phase='ready',lease=NULL,lease_until=NULL,run_error=NULL WHERE user_id=? AND id=? AND proposal_id IS NULL AND (run_phase='uncertain' OR run_phase='running' AND lease_until<=?) AND "+currentProject).bind(user,row.jobId,now).run()
  if(!result.meta.changes)fail('这份委托目前无需重新排队。',409)
  return {status:'ready'}
}
export async function worldDesignHttp(request,db,user,url,readJson,json){
  ready(db,user)
  if(request.method==='GET'){
    const projectId=key(url.searchParams.get('projectId'),'项目编号'),offset=Number(url.searchParams.get('offset')??0)
    if(url.searchParams.has('proposalJob')){
      const proposal=key(url.searchParams.get('proposalJob'),'提案编号')
      const row=await db.prepare('SELECT id FROM world_design_jobs WHERE user_id=? AND project_id=? AND proposal_id=?').bind(user,projectId,proposal).first()
      return json({jobId:row?.id||null})
    }
    if(url.searchParams.has('evidence')){
      const row=await job(db,user,url.searchParams.get('evidence'))
      if(row.projectId!==projectId)fail('未找到这个世界设计委托。',404)
      const {results}=await db.prepare('SELECT page,body FROM world_design_pages WHERE user_id=? AND job_id=? ORDER BY page').bind(user,row.jobId).all()
      if(results.length!==row.pageCount||results.some((r,i)=>r.page!==i))fail('委托资料尚未读全。',503)
      return json({jobId:row.jobId,proposalId:row.proposalId,packet:JSON.parse(results.map(r=>r.body).join(''))})
    }
    const result=await list(db,user,{projectId,offset},false)
    if(!offset){
      const {results}=await db.prepare('SELECT id,label,transport FROM executor_hosts WHERE user_id=? AND revoked_at IS NULL AND valid_until>? ORDER BY label,id').bind(user,Date.now()).all()
      result.devices=results
    }
    return json(result)
  }
  if(request.method!=='POST')fail('请求方式无效。',405)
  if(request.headers.get('origin')!==url.origin)fail('请在书屋页面内操作。',403)
  const data=await readJson(request,2000000)
  if(data?.action==='issue')return json(await issue(db,user,data))
  if(['retryDevice','cancelDevice'].includes(data?.action))return json(await authorRunAction(db,user,data))
  if(data?.action==='tool')return json(await runWorldDesignTool(data.name,data.args??{},db,user))
  fail('未知的世界设计操作。')
}
