import {LibraryError,readLibrary} from './cloud-store.mjs'
import {frozenDeviceContext,getWritingTask,submitWritingTask,taskPattern} from './writing-tasks.mjs'
import {authorChoice,checkPreference,cleanRoute,deviceRoute,executionRow,insertExecution,preference} from './execution-choice.mjs'
import {textDigest} from './site/manuscript.js'
import {accessRoutes,writingModes,writingModeTools} from './site/writing-mode-contract.js'
import {valid} from './workspace-tools.mjs'
import {managedRunStatus} from './executor-service.mjs'
import {chapterLengthCheck} from './site/executor-contract.js'

const fail=(msg,status=400)=>{throw new LibraryError(msg,status)}
const recent=90000,maxContext=500000
const uuidKey=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function checkId(id){if(typeof id!=='string'||!taskPattern.test(id))fail('任务编号无效。')}
async function proposalChapter(db,user,bookId,chapterId){
  if([bookId,chapterId].some(id=>typeof id!=='string'||!id||id.length>240))fail('请指定书籍与章节编号。')
  const {document,revision}=await readLibrary(db,user)
  const book=document.books.find(book=>book.id===bookId)
  if(!book?.chapters.some(chapter=>chapter.id===chapterId))fail('未找到当前书架上的目标书章。',404)
  return revision
}
const latestProposal=(db,user,bookId,chapterId)=>db.prepare('SELECT id,book_id AS bookId,chapter_id AS chapterId,notes,updated_at AS updatedAt FROM chapter_conversation_proposals WHERE user_id=? AND book_id=? AND chapter_id=?')
  .bind(user,bookId,chapterId).first()
async function proposeNotes(db,user,{bookId,chapterId,notes}){
  if(typeof notes!=='string'||notes.length>12000||!notes.trim())fail('请提供 1 到 12000 字的讨论摘要。')
  const revision=await proposalChapter(db,user,bookId,chapterId)
  const saved=await db.prepare(`INSERT INTO chapter_conversation_proposals(user_id,book_id,chapter_id,id,notes,updated_at)
    SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM writing_library WHERE user_id=? AND revision=?)
    ON CONFLICT(user_id,book_id,chapter_id) DO UPDATE SET
      id=CASE WHEN notes=excluded.notes THEN id ELSE excluded.id END,
      updated_at=CASE WHEN notes=excluded.notes THEN updated_at ELSE excluded.updated_at END,notes=excluded.notes
    RETURNING id,updated_at AS updatedAt`).bind(user,bookId,chapterId,crypto.randomUUID(),notes.trim(),Date.now(),user,revision).first()
  if(!saved)fail('书库已更新，请重新核对讨论摘要对应的书章。',409)
  return {...saved,bookId,chapterId,status:'awaiting_author_approval'}
}
async function taskState(db,user,id){
  checkId(id)
  const t=await db.prepare('SELECT status,expires_at,book_id,chapter_id,requires_selection FROM writing_tasks WHERE user_id=? AND task_id=?').bind(user,id).first()
  if(!t)fail('没有找到此账号的章节任务。',404)
  if(t.status==='pending' && t.expires_at<=Date.now())t.status='expired'
  return t
}
async function online(db,user,deviceId,team=false) {
  const sql='SELECT MAX('+(team?'team_last_seen':'last_seen')+') AS lastSeen FROM writing_mode_devices WHERE user_id=?'+(deviceId?' AND device_id=?':'')
  const info=await db.prepare(sql).bind(...(deviceId?[user,deviceId]:[user])).first()
  if((info?.lastSeen||0)>Date.now()-recent)return true
  if(deviceId)return false
  const executor=await db.prepare('SELECT 1 AS available FROM executor_hosts WHERE user_id=? AND seen_at>? AND revoked_at IS NULL LIMIT 1').bind(user,Date.now()-recent).first()
  return Boolean(executor)
}
async function statusOf(db,user,args){
  const {taskId,includeDraft=false,offset=0,limit=8000}=args
  const t=await taskState(db,user,taskId),r=await executionRow(db,user,taskId)
  const status=t.status==='pending'?(r?.state||(t.requires_selection?'awaiting_selection':'ready_for_client')):t.status
  const out={taskId,accessRoute:r?.access_route??null,mode:r?.mode??null,status}
  if(!r?.access_route&&!t.requires_selection)out.legacy=true
  if(deviceRoute(r)){
    out.deviceOnline=await online(db,user,r.device_id,!!r.access_route)
    if(status==='failed')out.failure=r.failure
    if(status==='queued'&&!out.deviceOnline)out.message='等待已配对的后台设备或已开启接单的浏览器。'
    if(status==='running'&&!out.deviceOnline)out.message='任务已绑定设备，请在原设备恢复连接。'
    if(r.device_id?.startsWith('executor:')||r.device_id?.startsWith('director:'))Object.assign(out,await managedRunStatus(db,user,taskId))
  }
  if(cleanRoute(r)&&status==='awaiting_clean_chat'){
    out.inboxOpen=!!r.inbox_open
    out.instructions=r.inbox_open?'请作者在全新的 Codex 网页聊天里领取。新聊天应先调用 list_clean_writing_tasks，再用 open_clean_writing_task 领取。':'请作者在书屋章节开放给新聊天领取，也可以生成私密交接码。'
  }
  if((includeDraft||r?.length_min)&&t.status==='submitted'){
    const row=await db.prepare('SELECT COALESCE(review,suggestion) AS draft FROM writing_tasks WHERE user_id=? AND task_id=?').bind(user,taskId).first()
    if(r?.length_min)out.lengthCheck=chapterLengthCheck(row.draft,r.length_min,r.length_max)
    if(!includeDraft)return out
    if(offset>row.draft.length)fail('读取位置超过稿件长度。')
    out.text=row.draft.slice(offset,offset+limit)
    out.total=row.draft.length
    out.nextOffset=offset+out.text.length<out.total?offset+out.text.length:null
  }
  return out
}
async function startTask(db,user,args,fromAuthor=false){
  const {taskId}=args,t=await taskState(db,user,taskId)
  if(t.status!=='pending')return statusOf(db,user,{taskId})
  let row=await executionRow(db,user,taskId)
  if(!row){
    const requested=fromAuthor?args:null
    const choice=await authorChoice(db,user,requested)
    if(!choice)fail('作者尚未在书屋 AI 接口选择接入方式和写作方式。',409)
    if((args.accessRoute&&args.accessRoute!==choice.accessRoute)||(args.mode&&args.mode!==choice.mode))fail('请按作者在书屋确认的两项选择执行。',409)
    if((choice.accessRoute==='subscription_agents'||choice.mode==='independent')&&(!t.book_id||!t.chapter_id))fail('请从目标章节确认取材并发起任务。',409)
    await insertExecution(db,user,taskId,choice).run()
    row=await executionRow(db,user,taskId)
  }
  if(!row)return statusOf(db,user,{taskId})
  if((args.accessRoute&&row.access_route!==args.accessRoute)||(args.mode&&row.mode!==args.mode)||
    (fromAuthor&&args.conversationNotes!=null&&(typeof args.conversationNotes!=='string'||(row.conversation_notes||'')!==args.conversationNotes.trim()))||
    (fromAuthor&&((row.length_min??null)!==(args.lengthRange?.min??null)||(row.length_max??null)!==(args.lengthRange?.max??null))))fail('本任务已按另一模式、篇幅或另一组讨论要点开始，请从章节撤回并重新确认。',409)
  const out=await statusOf(db,user,{taskId})
  if(out.status==='ready_for_client'){
    out.task=await getWritingTask(db,user,{taskId})
    out.instructions='由当前 Codex 对话执笔，按 nextOffset 和 pendingReads 读完取材后，以 submit_writing_suggestion 回传待审。'
  }
  return out
}
async function issueHandoff(db,user,taskId,openInbox){
  const t=await taskState(db,user,taskId)
  if(t.status!=='pending')fail('此章节任务已结束。',409)
  const handoffKey=openInbox?null:crypto.randomUUID(),hash=handoffKey?await textDigest(handoffKey):null
  const r=await db.prepare(`UPDATE writing_modes SET handoff_hash=?,inbox_open=? WHERE user_id=? AND task_id=? AND access_route='codex_web'
    AND mode='independent' AND state='awaiting_clean_chat' AND writer_hash IS NULL`).bind(hash,Number(openInbox),user,taskId).run()
  if(!r.meta.changes)fail('此任务不再等待新聊天领取。',409)
  return openInbox?{taskId,armed:true}:{taskId,handoffKey}
}
async function listClean(db,user){
  const {results}=await db.prepare(`SELECT t.task_id AS taskId,t.title,t.book_id AS bookId,t.chapter_id AS chapterId,t.expires_at AS expiresAt
    FROM writing_modes m JOIN writing_tasks t ON t.user_id=m.user_id AND t.task_id=m.task_id
    WHERE m.user_id=? AND m.access_route='codex_web' AND m.mode='independent' AND m.state='awaiting_clean_chat'
      AND m.inbox_open=1 AND t.status='pending' AND t.expires_at>? ORDER BY t.created_at,t.task_id`).bind(user,Date.now()).all()
  return {tasks:results}
}
async function openClean(db,user,bucket,args){
  const {taskId,handoffKey,writerKey,offset=0,limit=16000}=args
  const task=await taskState(db,user,taskId)
  if(task.status!=='pending')fail('此章节任务已结束。',409)
  if(!uuidKey.test(writerKey)||writerKey===handoffKey)fail('请为本次新聊天生成独立随机 UUID v4 作为 writerKey。')
  const writerHash=await textDigest(writerKey)
  if(handoffKey!=null&&!uuidKey.test(handoffKey))fail('交接码无效。',403)
  const codeHash=handoffKey?await textDigest(handoffKey):null
  await db.prepare(`UPDATE writing_modes SET state='running',writer_hash=?,handoff_hash=NULL,inbox_open=0
    WHERE user_id=? AND task_id=? AND access_route='codex_web' AND mode='independent'
    AND state='awaiting_clean_chat' AND writer_hash IS NULL AND ((? IS NULL AND inbox_open=1) OR handoff_hash=?)
    AND EXISTS (SELECT 1 FROM writing_tasks t WHERE t.user_id=writing_modes.user_id AND t.task_id=writing_modes.task_id
      AND t.status='pending' AND t.expires_at>?)`).bind(writerHash,user,taskId,codeHash,codeHash,Date.now()).run()
  const row=await executionRow(db,user,taskId)
  if(!cleanRoute(row)||row.state!=='running'||row.writer_hash!==writerHash)fail('请在作者新开的聊天领取同账号已开放的任务，或使用最新交接信息。已领取时需沿用原 writerKey。',403)
  if(offset>row.clean_read_until)fail('请按 nextOffset 顺序读取本次冻结取材。',409)
  const frozen=await frozenDeviceContext(db,user,bucket,taskId,maxContext)
  if(offset>frozen.length)fail('读取位置超过任务长度。')
  const text=frozen.slice(offset,offset+limit),end=offset+text.length
  await db.prepare('UPDATE writing_modes SET clean_read_until=MAX(clean_read_until,?),clean_read_complete=MAX(clean_read_complete,?) WHERE user_id=? AND task_id=? AND writer_hash=?')
    .bind(end,Number(end===frozen.length),user,taskId,writerHash).run()
  return {taskId,accessRoute:'codex_web',mode:'independent',context:text,offset,total:frozen.length,nextOffset:end<frozen.length?end:null}
}
export async function writingModeCall(name,args,db,user,bucket){
  const def=writingModeTools.find(x=>x.name===name)
  if(!def||!valid(args,def.inputSchema))fail('写作模式或参数无效。')
  if(name==='propose_chapter_conversation_notes')return proposeNotes(db,user,args)
  if(name==='get_writing_modes')return {accessRoutes,modes:writingModes,preference:(await preference(db,user))??null,deviceOnline:await online(db,user,null,true)}
  if(name==='get_writing_mode_status')return statusOf(db,user,args)
  if(name==='list_clean_writing_tasks')return listClean(db,user)
  if(name==='open_clean_writing_task')return openClean(db,user,bucket,args)
  return startTask(db,user,args)
}
async function claim(db,user,deviceId,protocol){
  const stamp=Date.now(),version=[2,3].includes(protocol)?protocol:1
  await db.prepare(`INSERT INTO writing_mode_devices(user_id,device_id,last_seen,team_last_seen) VALUES(?,?,?,?)
    ON CONFLICT(user_id,device_id) DO UPDATE SET last_seen=excluded.last_seen,
    team_last_seen=MAX(team_last_seen,excluded.team_last_seen) WHERE last_seen<? OR team_last_seen<excluded.team_last_seen-30000`).bind(user,deviceId,stamp,version===2?stamp:0,stamp-30000).run()
  const row=await db.prepare(`UPDATE writing_modes SET state='running',device_id=? WHERE user_id=? AND task_id=(
    SELECT m.task_id FROM writing_modes m JOIN writing_tasks t ON t.user_id=m.user_id AND t.task_id=m.task_id
    WHERE m.user_id=? AND (m.access_route IS NULL AND m.mode='independent' OR m.access_route='subscription_agents' AND (
      (?=2 AND (m.state='running' OR NOT EXISTS (SELECT 1 FROM executor_hosts h WHERE h.user_id=m.user_id AND h.revoked_at IS NULL AND h.seen_at>?)))
      OR (?=3 AND m.state='running' AND m.device_id=?)))
    AND (m.state='queued' OR (m.state='running' AND m.device_id=?))
    AND t.status='pending' AND t.expires_at>? ORDER BY (m.state='running') DESC,m.created_at,m.task_id LIMIT 1)
    RETURNING task_id AS taskId`).bind(deviceId,user,user,version,stamp-recent,version,deviceId,deviceId,stamp).first()
  return {taskId:row?.taskId??null}
}
export async function writingModesHttp(request,db,user,url,readJson,json,bucket){
  if(!user)fail('请先登录白龙书屋。',401)
  if(!db)fail('协作存储不可用。',503)
  if(request.method==='GET'&&url.searchParams.get('view')==='conversation-notes'){
    const bookId=url.searchParams.get('bookId'),chapterId=url.searchParams.get('chapterId')
    await proposalChapter(db,user,bookId,chapterId)
    return json({proposal:(await latestProposal(db,user,bookId,chapterId))??null})
  }
  const accountKey=await textDigest('bailong-device:'+user)
  if(request.method==='GET')return json({accountKey,...await writingModeCall('get_writing_modes',{},db,user,bucket)})
  if(request.method!=='POST')fail('请求方式无效。',405)
  if(request.headers.get('origin')!==url.origin)fail('请在书屋页面内操作。',403)
  const data=await readJson(request,600000)
  if(!data||typeof data!=='object')fail('请求无效。')
  if(data.action==='tool')return json(await writingModeCall(data.name,data.args??{},db,user,bucket))
  if(data.action==='preferences'){
    const selected=checkPreference(data)
    await db.prepare('INSERT INTO writing_access_preferences(user_id,access_route,mode) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET access_route=excluded.access_route,mode=excluded.mode')
      .bind(user,selected.accessRoute,selected.mode).run()
    return json({preference:selected})
  }
  if(data.action==='start')return json(await startTask(db,user,data,true))
  if(data.action==='handoff'||data.action==='open_handoff')return json(await issueHandoff(db,user,data.taskId,data.action==='open_handoff'))
  if(data.accountKey!==accountKey||!taskPattern.test(data.deviceId??''))fail('账号或执行端标识不匹配。',403)
  const {taskId,deviceId}=data
  if(data.action==='claim')return json(await claim(db,user,deviceId,data.protocolVersion))
  const t=await taskState(db,user,taskId),r=await executionRow(db,user,taskId)
  if(!deviceRoute(r)||r.device_id!==deviceId||r.state!=='running')fail('任务未分配给此设备。',409)
  if(data.action==='complete'){
    await submitWritingTask(db,user,taskId,data.text,bucket,deviceId)
    return json({taskId,status:'submitted'})
  }
  if(t.status!=='pending')fail('章节任务已结束。',409)
  if(data.action==='context')return json({taskId,context:(await frozenDeviceContext(db,user,bucket,taskId,maxContext))+(r?.length_min?'\n作者确认的正文字数范围：'+r.length_min+'–'+r.length_max+' 字，按汉字、字母和数字计数。':''),
    ...(r.access_route?{accessRoute:r.access_route,mode:r.mode,...(r.conversation_notes?{conversationNotes:r.conversation_notes}:{})}:{})})
  if(data.action==='fail'){
    const codes=['task_uncertain','snapshot_changed','context_too_large','provider_error','task_failed']
    const reason=codes.includes(data.code)?data.code:'task_failed'
    await db.prepare("UPDATE writing_modes SET state='failed',failure=? WHERE user_id=? AND task_id=? AND device_id=? AND state='running'").bind(reason,user,taskId,deviceId).run()
    return json({taskId,status:'failed',failure:reason})
  }
  fail('未知任务操作。')
}
