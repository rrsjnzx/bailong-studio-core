import {LibraryError,readLibrary} from './cloud-store.mjs'
import {actorKnowledge} from './site/narrative-model.js'
import {effectiveRecord} from './site/books.js'
import {runDirectedScene,validateDirectedRequest} from './site/directed-scene.js'
import {loadWorldbook,readWorldbookEntry} from './worldbook.mjs'

export const directorWorkflow='directed-scene-v1'
export const firstDirectedStage=10
export const directorId=id=>'director:'+id
const fail=(message,status=400)=>{throw new LibraryError(message,status)}
const checkedText=(value,count,title)=>{
  if(typeof value!=='string'||!value.trim()||value.length>count)fail('请核对'+title+'，最多 '+count+' 字符。')
  return value.trim()
}
const get=(db,user,id)=>db.prepare('SELECT * FROM directed_chapters WHERE user_id=? AND task_id=?').bind(user,id).first()

export async function freezeDirector(db,user,data,bucket,receipt){
  const input=data.execution?.director
  if(!input)return null
  if(data.execution.accessRoute!=='subscription_agents'||input.optIn!==true)fail('导演演员流程须在订阅路线明确选择。')
  const {document,revision}=await readLibrary(db,user)
  const book=document.books.find(b=>b.id===data.bookId)
  if(!book?.chapters.some(c=>c.id===data.chapterId)||input.revision!==revision)fail('书章资料已变化，请重新确认导演场景。',409)
  const objects=book.canvas?.nodes||[]
  if(input.eventId&&!objects.some(n=>n.id===input.eventId&&n.story?.type==='event'&&n.timing?.chapterId===data.chapterId))fail('所选事件不属于此章。')
  if(!Array.isArray(input.cast)||input.cast.length!==2)fail('请指定两位角色。')
  const actors=new Map(),ids=[]
  for(const actor of input.cast){
    const record=book.records.characters.find(r=>r.id===actor.id)||objects.find(n=>n.id===actor.id&&n.story?.type==='object'&&n.story.category==='人物')
    if(!record||actors.has(record.title)||['__proto__','constructor','prototype'].includes(record.title))fail('两位演员需要是本书不同且可区分的人物。')
    const knowledge=actorKnowledge(book,record.id,data.chapterId,input.eventId).map(({state,belief,evidence})=>({state,belief,evidence}))
    actors.set(record.title,{voice:checkedText(actor.voice,4000,'人物的声音'),intent:checkedText(actor.intent,4000,'人物动机'),knowledge})
    ids.push(record.title)
  }
  const sources=input.sources||[]
  if(!Array.isArray(sources)||sources.length>40)fail('单场最多选择 40 项写作或世界依据。')
  const manifests=receipt?.manifest||[],worldSources=[],skills=[],provenance=[]
  let index
  for(const s of sources){
    if(!['world','skills','world_sources'].includes(s.type)||provenance.some(p=>p.id===s.id&&p.type===s.type))fail('选材类型或编号重复。')
    const row=manifests.find(m=>m.id===s.id&&m.sourceType===s.type&&m.summaryLength>0)
    if(!row)fail('所选依据未列入本场已确认的取材。')
    let snippet
    if(s.type==='world_sources'){
      if(!bucket)fail('导入原件暂不可用。',503)
      index??=await loadWorldbook(bucket,user,book)
      if(!index||index.digest!==row.version)fail('原件版本已改变，请重新选材。',409)
      const parts=[]
      for(const r of row.ranges){
        const range=await readWorldbookEntry(bucket,user,book.id,index,s.id,r.start,r.end-r.start)
        if(range.readUntil<r.end)fail('原件片段不完整。',409)
        parts.push(range.body.slice(0,r.end-r.start))
      }
      snippet=parts.join('\n')
    }else{
      const record=book.records[s.type].find(r=>r.id===s.id)
      if(!record)fail('已选资料已归档，请重新选材。',409)
      const selected=effectiveRecord(book,s.type,record,book.chapters.find(c=>c.id===data.chapterId))
      if((row.stageChapter||'')!==(selected.stageChapter||''))fail('所选阶段发生变化，请重新选材。',409)
      snippet=row.ranges.map(r=>String(selected[r.field||'body']||'').slice(r.start,r.end)).join('\n')
    }
    const text=checkedText(row.title+'\n'+snippet,150000,'这一项取材')
    const key='s'+(provenance.length+1)
    provenance.push({id:s.id,type:s.type,title:row.title,key,version:row.version})
    if(s.type==='skills')skills.push(text)
    else worldSources.push({id:key,text})
  }
  const actorNames=ids
  const mode=data.execution.mode,range=data.execution.lengthRange
  const packet={scene:checkedText(input.scene,6000,'场景'),publicScene:checkedText(input.publicScene,6000,'两人共同看见的开场'),goal:checkedText(input.goal,6000,'导演目标'),viewpoint:actorNames[input.viewpoint],actors:Object.fromEntries(actors),
    writingSkill:[...skills,input.writingInstruction||'用所选人物的限知视角写小说正文。',range&&('篇幅 '+range.min+'–'+range.max+' 字。')].filter(Boolean).join('\n\n')}
  if(!Array.isArray(input.outcomes)||input.outcomes.length>30)fail('可观察结果过多。')
  const outcomes=input.outcomes.map((o,i)=>({id:'o'+(i+1),text:checkedText(o.text,1000,'可观察结果'),owner:o.owner==='environment'?'environment':actorNames[o.owner],sourceIds:[]}))
  const calls=4+2*input.maxTurns
  const config={schemaVersion:2,optIn:true,mode,packet,worldSources,outcomes,maxTurns:input.maxTurns,maxCalls:calls,stageTokens:input.stageTokens,maxOutputTokens:calls*input.stageTokens,provenance,
    ...(mode==='original'&&data.execution.conversationNotes?{notesConfirmed:true,conversationNotes:data.execution.conversationNotes}:{})}
  try{validateDirectedRequest(config)}catch(e){fail(e.message)}
  if(JSON.stringify(config).length>150000)fail('单场冻结资料超过 15 万字符，请缩小场景范围。')
  return config
}

export function directorInsert(db,user,id,hash,config){
  return db.prepare(`INSERT INTO directed_chapters(user_id,task_id,config)
    SELECT user_id,task_id,? FROM writing_tasks WHERE user_id=? AND task_id=? AND prompt_hash=?
    ON CONFLICT(user_id,task_id) DO NOTHING`).bind(JSON.stringify(config),user,id,hash)
}
export const directorRunInsert=(db,user,id,hash,now)=>db.prepare(`INSERT INTO executor_runs(user_id,task_id,stage,workflow,changed_at)
  SELECT user_id,task_id,?,?,? FROM writing_tasks WHERE user_id=? AND task_id=? AND prompt_hash=? ON CONFLICT(user_id,task_id) DO NOTHING`).bind(firstDirectedStage,directorWorkflow,now,user,id,hash)

// Replay only committed receipts. Yield one isolated request before any
// unexecuted stage. The desktop experiment uses the exact same orchestration.
export async function nextDirectedCall(db,user,id,additional){
  const row=await get(db,user,id)
  if(!row)fail('导演任务不存在。',404)
  const history=(await db.prepare('SELECT output FROM executor_checkpoints WHERE user_id=? AND task_id=? AND stage>=? ORDER BY stage').bind(user,id,firstDirectedStage).all()).results.map(r=>JSON.parse(r.output))
  if(additional)history.push(additional)
  const waiting=Symbol('awaiting model')
  let next,pos=0
  try{
    const result=await runDirectedScene(JSON.parse(row.config),async call=>{
      const done=history[pos++]
      if(!done){next=call;throw waiting}
      if(done.stage!==call.stage)fail('导演检查点与本场冻结材料不一致。',409)
      return done
    })
    return {result}
  }catch(e){if(e===waiting)return {next};throw e}
}
export async function directorStatus(db,user,id,includeResult=true){
  const d=await get(db,user,id)
  if(!d)return null
  const config=JSON.parse(d.config),result=includeResult&&d.result?JSON.parse(d.result):null
  return {workflow:directorWorkflow,step:d.step,usedCalls:d.attempts,maxCalls:config.maxCalls,maxOutputTokens:config.maxOutputTokens,failure:d.failure,
    ...(result?{result:{...result,sourceIndex:config.provenance}}:{})}
}
