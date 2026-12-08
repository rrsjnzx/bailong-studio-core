import {leaseMs,executorLabels,executorRoles,preflightFailures} from './executor-contract.js'

export async function executorRequest(url,token,body,fetcher=fetch,headers={}){
  const response=await fetcher(url,{method:'POST',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json',...headers,...token&&{Authorization:'Bearer '+token}},body:JSON.stringify(body)})
  const data=await response.json().catch(()=>({message:'无法读取执行端响应。'}))
  if(!response.ok)throw Object.assign(new Error(data.message||'执行端请求失败。'),{status:response.status})
  return data
}

// The store holds only a task/lease pointer; accepted text stays on the executor
// until the Site confirms its checkpoint. All retries replay the same lease.
export async function driveExecutor({call,store,generate,enabled=()=>true,update=()=>{},directorCapable=false}){
  let active=await store.read()
  if(!active){active={lease:crypto.randomUUID()};await store.save(active)}
  if(!active.taskId){
    const {task}=await call({action:'claim',lease:active.lease,...directorCapable&&{directorVersion:1}})
    if(!task){await store.save(null);return false}
    active={...active,taskId:task.taskId,role:task.role};await store.save(active)
  }
  const invoke=(action,extra={})=>call({action,...active,...extra})
  if(!enabled())return true
  update(active.role==='director'?'正在处理导演场景的一项独立调用。':'正在处理'+executorLabels[executorRoles.indexOf(active.role)]+'阶段。')
  let heartbeat
  try{
    // When the provider returned before a lost network acknowledgement, its local
    // checkpoint can be delivered even after the lease became uncertain.
    const prior=await generate({operation:'lookup',...active})
    if(prior?.state==='done'){
      await invoke('checkpoint',{output:prior.text,model:prior.model,...active.role==='director'&&{receipt:prior.receipt}});await store.save(null);return true
    }
    if(prior?.state==='uncertain'){
      await invoke('uncertain').catch(()=>{});await store.save(null)
      throw new Error('此阶段可能已消耗额度，请在设备与任务中核对后再重跑。')
    }
    const packet=await invoke('context')
    if(!enabled()){await invoke('release');await store.save(null);return false}
    await invoke('begin')
    heartbeat=setInterval(()=>{void invoke('renew').catch(()=>{})},Math.floor(leaseMs/3))
    let result
    try{result=await generate({operation:'run',...active,packet})}
    catch(error){
      if(error.beforeModel===true&&Object.hasOwn(preflightFailures,error.code)){
        await invoke('preflight-failed',{code:error.code});await store.save(null)
        throw new Error(preflightFailures[error.code]+'。阶段已归还队列。')
      }
      // A disconnected write may still be running on the local device.
      // Keep its lease so the next poll can retrieve the durable result.
      if(error.code==='task_uncertain')await invoke('uncertain').catch(()=>{})
      throw error
    }
    const saved=await invoke('checkpoint',{output:result.text,model:result.model,...active.role==='director'&&{receipt:result.receipt}})
    await store.save(null)
    update(active.role==='reviewer'||saved?.delivered?'来稿已送到本章待审区。':'阶段已保存，下一阶段可由其他在线设备继续。')
    return true
  }catch(error){
    if(error.status===409&&!['device_busy','task_uncertain'].includes(error.code))await store.save(null)
    throw error
  }finally{clearInterval(heartbeat)}
}

function worldProposal(text){
  const match=String(text??'').trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  let data
  try{data=JSON.parse(match?match[1]:text)}catch{}
  if(typeof data?.entry?.title!=='string'||!data.entry.title.trim()||typeof data.entry.body!=='string'||
    !data.entry.body.trim()||typeof data.reason!=='string'||!data.reason.trim())throw Error('已收到模型回复，但缺少可读的条目或提案依据。')
  const fields=['title','body','nature','category','scope','time','knowledge','source','aliases','loadRule']
  const entry=Object.fromEntries(fields.filter(k=>typeof data.entry[k]==='string').map(k=>[k,data.entry[k]]))
  return {entry,reason:data.reason,...typeof data.targetId==='string'&&data.targetId&&{targetId:data.targetId}}
}
async function driveWorldExecutor({call,store,generate,enabled=()=>true,update=()=>{}}){
  let active=await store.read()
  if(!active){active={lease:crypto.randomUUID()};await store.save(active)}
  if(!active.jobId){
    const {task}=await call({action:'world-claim',lease:active.lease})
    if(!task){await store.save(null);return false}
    active={jobId:task.jobId,lease:active.lease,workflow:task.workflow||'single',
      ...(task.workflow==='panel'?{stageLeases:{design:crypto.randomUUID(),stress:crypto.randomUUID(),editor:active.lease}}:{})}
    await store.save(active)
  }
  if(!enabled())return true
  const passes=active.workflow==='panel'?['design','stress','editor']:['single']
  const local=pass=>({taskId:active.jobId,role:'world',lease:active.stageLeases?.[pass]||active.lease})
  const invoke=(action,extra={})=>call({action,jobId:active.jobId,lease:active.lease,...extra})
  const stop=async message=>{await invoke('world-uncertain',{message});await store.save(null);throw Error(message)}
  let heartbeat
  try{
    heartbeat=setInterval(()=>{void invoke('world-renew').catch(()=>{})},Math.floor(leaseMs/3))
    const outputs={}
    for(const pass of passes){
      outputs[pass]=await generate({...local(pass),operation:'lookup'})
      if(outputs[pass]?.state==='uncertain')return await stop('本机世界设计调用的回执不明，请先核对后再决定是否重试。')
    }
    if(passes.some(p=>outputs[p]?.state!=='done')){
      let page=0,cursor,source='',part
      do{
        part=await invoke('world-page',{page,...cursor&&{cursor}})
        source+=part.text
        if(source.length>500000)return await stop('冻结材料超过本设备可处理的 50 万字符，请缩小范围重新委托。')
        if(part.nextPage!==null&&part.nextPage!==page+1)throw Error('冻结材料的分页顺序异常。')
        page=part.nextPage;cursor=part.nextCursor
      }while(page!==null)
      if(!part.readReceipt)throw Error('已读材料缺少签收回执。')
      active.readReceipt=part.readReceipt;await store.save(active)
      const material=JSON.parse(source)
      if((material.workflow||'single')!==(active.workflow||'single'))return await stop('委托的冻结分工与设备领取记录不一致。')
      if(!enabled())return true
      const started=await invoke('world-begin',{readReceipt:active.readReceipt})
      if(started.alreadyStarted&&passes.every(p=>outputs[p]?.state==='new'))return await stop('其他进程可能已发起模型调用，本机没有可恢复的产物。')
      update('世界设计专精正在根据已签收的材料撰写提案。')
      try{
        for(const pass of passes){
          if(outputs[pass]?.state==='done')continue
          if(!enabled())return true
          // Recheck the author and lease between paid stages, including after a
          // previous agent finishes while the device is offline or revoked.
          await invoke('world-renew')
          const packet={taskId:active.jobId,role:'world',pass,material}
          if(pass!=='design'&&outputs.design?.model)packet.model=outputs.design.model
          if(pass==='editor')packet.reviews={design:outputs.design.text,stress:outputs.stress.text}
          outputs[pass]=await generate({...local(pass),operation:'run',packet})
        }
      }
      catch(error){
        if(error.code==='task_uncertain')return await stop('模型调用已启动，本机未能确认可恢复的回复。')
        if(error.beforeModel===true)return await stop('尚未启动模型。'+(preflightFailures[error.code]||'订阅执行端暂不可用。'))
        throw error
      }
    }
    const result=outputs[passes.at(-1)]
    let proposal
    try{proposal=worldProposal(result.text)}catch(error){return await stop(error.message)}
    const receiptFor=value=>Object.fromEntries(['inputSha256','outputSha256','responseIdSha256','startedAt','completedAt'].filter(k=>typeof value.receipt?.[k]==='string').map(k=>[k,value.receipt[k]]))
    const agents=active.workflow==='panel'?passes.map(role=>({role,model:outputs[role].model,receipt:receiptFor(outputs[role])})):null
    try{await invoke('world-submit',{readReceipt:active.readReceipt,...proposal,model:result.model,receipt:receiptFor(result),...agents&&{agents}})}
    catch(error){if(error.status===400)return await stop('模型已回稿，但条目未通过本次委托校验：'+error.message);throw error}
    await store.save(null);update('世界设计提案已送入项目待审区。')
    return true
  }catch(error){if(error.status===409||error.status===404)await store.save(null);throw error}
  finally{clearInterval(heartbeat)}
}
export async function driveAssignedWork({chapterStore,worldStore,turnStore,...options}){
  const chapter=()=>driveExecutor({...options,store:chapterStore}),world=()=>driveWorldExecutor({...options,store:worldStore})
  if(await chapterStore.read())return chapter()
  if(await worldStore.read())return world()
  const first=await turnStore.read()==='world'?'world':'chapter'
  for(const kind of [first,first==='world'?'chapter':'world']){
    if(await (kind==='world'?world():chapter())){
      await turnStore.save(kind==='world'?'chapter':'world');return true
    }
  }
  return false
}

const settingsKey=account=>'bailong-executor:'+account
export function forgetBrowserExecutor(account){
  const key=settingsKey(account)
  try{const config=JSON.parse(localStorage.getItem(key));if(config?.deviceId)localStorage.removeItem(key+':'+config.deviceId)}catch{}
  localStorage.removeItem(key)
}
export async function browserExecutor(account,info,{fetcher,local,enabled,update}){
  const key=settingsKey(account)
  const run=async()=>{
    let config
    try{config=JSON.parse(localStorage.getItem(key))}catch{}
    if(!config){
      config=await executorRequest('/api/executors',null,{action:'register',label:'浏览器接单 · '+info.deviceId.slice(0,8),transport:'browser'},fetcher)
      localStorage.setItem(key,JSON.stringify(config))
    }
    const pointer=key+':'+config.deviceId
    const store=key=>({read:()=>JSON.parse(localStorage.getItem(key)||'null'),save:value=>value?localStorage.setItem(key,JSON.stringify(value)):localStorage.removeItem(key)})
    return driveAssignedWork({call:body=>executorRequest('/api/executors',config.token,body,fetcher),chapterStore:store(pointer),worldStore:store(pointer+':world'),turnStore:store(pointer+':next'),enabled,update,directorCapable:info.directorVersion===1,
      generate:body=>local('/device/stage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,accountKey:account})},600000)})
  }
  // A second signed-in tab on the same computer must not start a second consumer.
  try{
    return await (globalThis.navigator?.locks?globalThis.navigator.locks.request(key,{ifAvailable:true},lock=>lock?run():true):run())
  }catch(e){
    if(e.status===403&&/撤销|账号不符/.test(e.message))e.code='executor_revoked'
    throw e
  }
}
