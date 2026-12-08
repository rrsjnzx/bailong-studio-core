import { loadWorldbook, readWorldbookEntry } from './worldbook.mjs'
import { LibraryError, maxLibraryBytes, readLibrary, saveLibrary } from './cloud-store.mjs'
import { appendManuscript, textDigest,isSameTarget } from './site/manuscript.js'
import {appliedSource} from './site/narrative-sources.js'
import {authorChoice,cleanRoute,deviceRoute,executionRow,insertExecution} from './execution-choice.mjs'
import {freezeDirector,directorInsert,directorRunInsert} from './directed-chapters.mjs'
import {chapterLengthCheck,countChapterText} from './site/executor-contract.js'

export const taskPattern = /^[a-f0-9-]{36}$/i
const digestPattern = /^[0-9a-f]{64}$/
const chunk = 120000
const open = "(status = 'submitted' OR (status = 'pending' AND expires_at > ?))"
const fail = (message, status = 400) => { throw new LibraryError(message, status) }
const idOK = id => typeof id === 'string' && id.length > 0 && id.length <= 240
const now = () => Date.now()
export const taskFields = {
  taskId: { type: 'string', description: '指定任务编号；多项待处理时先选定任务。' },
  receipt:{type:'boolean',description:'只读取该任务冻结时的取材凭据，已结束的任务也可查。未指定 taskId 时传 bookId 和 chapterId 查该章最近一次凭据。'},
  bookId:{type:'string',description:'查最近取材凭据时传书籍 ID。'},chapterId:{type:'string',description:'查最近取材凭据时传章节 ID。'},
  offset: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 32000 },
}
const taskHeader = t => ({ taskId:t.task_id, bookId:t.book_id, chapterId:t.chapter_id, title:t.title, status:t.status,
  submitted:t.status === 'submitted', target:t.target ? JSON.parse(t.target) : null, reviewVersion:t.review_version,
  ...(t.source ? {source:t.source} : {}) })
const taskRow = (db,user,id) => db.prepare('SELECT * FROM writing_tasks WHERE user_id = ? AND task_id = ?').bind(user,id).first()
const usable = t => t && (t.status === 'submitted' || t.status === 'pending' && t.expires_at > now())
const missing = '任务已结束或过期，请重新读取任务。'

// Older deployments kept one task per account. Upgrade it on that author's first
// visit so schema deployment never scans or rewrites authors' libraries.
export async function recoverLegacyTask(db,user) {
  const old=await db.prepare(`SELECT c.task_id FROM writing_collaboration c WHERE c.user_id=?
    AND (c.suggestion<>'' OR c.expires_at>?) AND NOT EXISTS (
      SELECT 1 FROM writing_tasks t WHERE t.user_id=c.user_id AND t.task_id=c.task_id)`).bind(user,now()).first()
  if (!old) return
  await db.batch([
    db.prepare(`INSERT INTO writing_tasks(user_id,task_id,title,prompt_length,status,suggestion,created_at,expires_at)
      SELECT user_id,task_id,title,-1,CASE WHEN suggestion='' THEN 'pending' ELSE 'submitted' END,suggestion,expires_at-86400000,expires_at
      FROM writing_collaboration WHERE user_id=? AND task_id=? ON CONFLICT(user_id,task_id) DO NOTHING`).bind(user,old.task_id),
    db.prepare(`INSERT INTO writing_task_parts(user_id,task_id,start_at,body)
      SELECT user_id,task_id,0,prompt FROM writing_collaboration WHERE user_id=? AND task_id=?
      ON CONFLICT(user_id,task_id,start_at) DO NOTHING`).bind(user,old.task_id),
  ])
}

async function listTasks(db,user,book,chapter,pendingOnly = false) {
  const fields = `task_id,book_id,chapter_id,title,status,target,review_version,reviewed_length,source,
    (SELECT length_min FROM writing_modes m WHERE m.user_id=writing_tasks.user_id AND m.task_id=writing_tasks.task_id) AS length_min,
    (SELECT length_max FROM writing_modes m WHERE m.user_id=writing_tasks.user_id AND m.task_id=writing_tasks.task_id) AS length_max`
  const conditions = ['user_id = ?', open]
  const args = [user,now()]
  if (pendingOnly) conditions.push("status = 'pending'")
  if (book) { conditions.push('book_id = ?'); args.push(book) }
  if (chapter) { conditions.push('chapter_id = ?'); args.push(chapter) }
  const found = await db.prepare('SELECT '+fields+' FROM writing_tasks WHERE '+conditions.join(' AND ')+' ORDER BY created_at,task_id').bind(...args).all()
  return found.results.map(t=>({...taskHeader(t),...t.status==='submitted'&&t.length_min&&{lengthCheck:chapterLengthCheck(t.reviewed_length,t.length_min,t.length_max)}}))
}

function receiptText(input,key,max=500) {
  const value=input?.[key]
  if(typeof value!=='string' || value.length>max) fail('取材凭据字段无效：'+key)
  return value
}
function receiptCount(input,key) {
  if(!Number.isSafeInteger(input[key]) || input[key]<0) fail('取材凭据字符范围无效：'+key)
  return input[key]
}
function receiptList(list,limit) {
  if(!Array.isArray(list) || list.length>limit) fail('取材凭据项目数无效。')
  return list
}
function cleanReceipt(input) {
  if(input==null) return null
  if(typeof input!=='object' || Array.isArray(input)) fail('请提交有效的取材凭据。')
  const taskType=receiptText(input,'taskType',24)
  if(!['new','continue','scene','revise','polish','outline'].includes(taskType)) fail('取材凭据任务类型无效。')
  if(input.approvalKey!=null && !digestPattern.test(input.approvalKey)) fail('取材凭据审批编号无效。')
  const manifest=receiptList(input.manifest,12000).map(row=>{
    if(!row || typeof row!=='object') fail('取材凭据来源无效。')
    const item={}
    for(const key of ['id','title','sourceType','priority','status','version']) item[key]=receiptText(row,key)
    item.reason=receiptText(row,'reason',2000)
    if(row.origin) {
      const origin=row.origin,start=receiptCount(origin,'start'),end=receiptCount(origin,'end')
      if(end<start) fail('取材凭据关联原件的范围无效。')
      item.origin={source:{type:receiptText(origin.source,'type',60),id:receiptText(origin.source,'id')},start,end,
        ...(origin.field?{field:receiptText(origin,'field',60)}:{})}
    }
    for(const key of ['stageChapter','originalId','originalVersion']) if(row[key]) item[key]=receiptText(row,key)
    for(const key of ['originalLength','summaryLength']) item[key]=receiptCount(row,key)
    for(const key of ['trimmed','budgetLimited','conflict']) item[key]=row[key]===true
    item.ranges=receiptList(row.ranges,180000).map(range=>{
      if(!range || typeof range!=='object') fail('取材凭据原文范围无效。')
      const start=receiptCount(range,'start'),end=receiptCount(range,'end')
      if(end<start || end>item.originalLength) fail('取材凭据原文范围不在来源中。')
      return {start,end,...(range.field?{field:receiptText(range,'field',60)}:{})}
    })
    return item
  })
  const conflicts=receiptList(input.conflicts || [],5000).map(c=>{
    if(!c || c.resolved!==true) fail('本场尚有未裁决的设定冲突。')
    return {key:receiptText(c,'key',128),label:receiptText(c,'label'),resolved:true,winner:receiptText(c,'winner'),
      ...(c.acceptedValue?{acceptedValue:receiptText(c,'acceptedValue',160)}:{}),
      options:receiptList(c.options,5000).map(o=>({sourceId:receiptText(o,'sourceId'),recordId:receiptText(o,'recordId')}))}
  })
  const enabled=receiptList(input.enabled,12000)
  if(enabled.some(id=>typeof id!=='string' || !id || id.length>500)) fail('取材凭据批准条目无效。')
  return {format:1,approvalKey:input.approvalKey??null,enabled:[...new Set(enabled)],taskType,
    originalLength:receiptCount(input,'originalLength'),compiledLength:receiptCount(input,'compiledLength'),manifest,conflicts}
}

async function taskReceipt(db,user,id,bookId,chapterId) {
  let t
  if(id) {
    if(!taskPattern.test(id)) fail('取材凭据任务编号无效。')
    t=await db.prepare('SELECT task_id,book_id,chapter_id,title,status,created_at FROM writing_tasks WHERE user_id=? AND task_id=?').bind(user,id).first()
  } else {
    if(!idOK(bookId)||!idOK(chapterId)) fail('请指定任务编号，或同时指定书籍与章节。')
    t=await db.prepare(`SELECT t.task_id,t.book_id,t.chapter_id,t.title,t.status,t.created_at FROM writing_tasks t
      WHERE t.user_id=? AND t.book_id=? AND t.chapter_id=? AND EXISTS(
        SELECT 1 FROM writing_task_receipt_parts p WHERE p.user_id=t.user_id AND p.task_id=t.task_id)
      ORDER BY t.created_at DESC,t.task_id DESC LIMIT 1`).bind(user,bookId,chapterId).first()
  }
  if(!t) return {taskId:null,bookId:bookId||null,chapterId:chapterId||null,receipt:null,message:'没有可读取的取材凭据。'}
  const parts=await db.prepare('SELECT body FROM writing_task_receipt_parts WHERE user_id=? AND task_id=? ORDER BY start_at').bind(user,t.task_id).all()
  const receipt=parts.results.length ? JSON.parse(parts.results.map(r=>r.body).join('')) : null
  return {taskId:t.task_id,bookId:t.book_id,chapterId:t.chapter_id,title:t.title,status:t.status,createdAt:t.created_at,receipt,
    ...(!receipt?{message:'此任务发起时没有保存取材凭据。'}:{})}
}

export async function getWritingTask(db,user,args = {}) {
  if(args.receipt===true) return taskReceipt(db,user,args.taskId,args.bookId,args.chapterId)
  let id = args.taskId
  if (!id) {
    const tasks = await listTasks(db,user,null,null,true)
    if (!tasks.length) fail('没有待处理任务。请在章节中发起 AI 协作。',404)
    if (tasks.length > 1) return {tasks, instruction:'有多项待处理任务，请根据作者指定的书名、章节或编号选择 taskId 读取。'}
    id = tasks[0].taskId
  }
  const t = await taskRow(db,user,id)
  if (!usable(t)) fail(missing,404)
  const route=await executionRow(db,user,id)
  if(t.requires_selection&&!route)return {...taskHeader(t),executionStatus:'awaiting_selection',instructions:'请在书屋选择接入方式和写作方式，然后调用 run_writing_mode。'}
  if(deviceRoute(route)||cleanRoute(route))return {...taskHeader(t),accessRoute:route.access_route,executionMode:route.mode,executionStatus:route.state,
    instructions:cleanRoute(route)?'请在作者新开的 Codex 聊天用 open_clean_writing_task 领取冻结资料。':'本机写作端负责此任务，请用 get_writing_mode_status 查看进度。'}
  const offset = args.offset ?? 0, limit = args.limit ?? 16000
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 32000) fail('分页范围无效。')
  const prompt = await promptSection(db,user,id,offset,limit)
  const total = t.prompt_length < 0 ? (await db.prepare('SELECT body FROM writing_task_parts WHERE user_id = ? AND task_id = ? AND start_at = 0').bind(user,id).first()).body.length : t.prompt_length
  if (offset > total) fail('读取位置超出任务长度。')
  const nextOffset = offset + prompt.length < total ? offset+prompt.length : null
  return {...taskHeader(t),...(route?{accessRoute:route.access_route,executionMode:route.mode}:{}),...(route?.conversation_notes?{conversationNotes:route.conversation_notes}:{}),pendingReads:await pendingReads(db,user,id),prompt,offset,total,nextOffset,...(nextOffset !== null ? {continueReading:'写作前使用相同 taskId 和 nextOffset 继续读取至末页。'} : {})}
}

async function promptSection(db,user,id,start,length) {
  const query = await db.prepare('SELECT start_at,body FROM writing_task_parts WHERE user_id=? AND task_id=? AND start_at>=? AND start_at<? ORDER BY start_at')
    .bind(user,id,Math.max(0,start-chunk),start+length).all()
  const offset=start-(query.results[0]?.start_at??start)
  return query.results.map(row=>row.body).join('').slice(offset,offset+length)
}

function targetData(value) {
  if (value == null) return null
  if (!Number.isSafeInteger(value.start) || !Number.isSafeInteger(value.end) || value.start < 0 || value.end <= value.start ||
      !digestPattern.test(value.digest) || typeof value.wholeChapter !== 'boolean') fail('原稿选段信息有误。')
  if (value.promptStart!=null && (!Number.isSafeInteger(value.promptStart) || value.promptStart<0)) fail('原稿快照位置有误。')
  const b=value.boundary
  if(b&&(typeof b.before!=='string'||b.before.length>48||typeof b.after!=='string'||b.after.length>48||typeof b.repeated!=='boolean'||b.version!=null&&!digestPattern.test(b.version)))fail('选段定位信息无效。')
  return JSON.stringify({start:value.start,end:value.end,wholeChapter:value.wholeChapter,digest:value.digest,...(b?{boundary:{before:b.before,after:b.after,repeated:b.repeated,...(b.version?{version:b.version}:{})}}:{}),...(value.promptStart!=null?{promptStart:value.promptStart}:{})})
}

async function taskWorldbook(db,user,bucket,bookId) {
  const {document}=await readLibrary(db,user)
  const book=document.books.find(item=>item.id===bookId)
  if (!book) fail('本书已归档或不存在，请恢复后重试。',409)
  return loadWorldbook(bucket,user,book)
}

async function pendingReads(db,user,id) {
  const rows = await db.prepare(`SELECT entry_id AS entryId, delivered_until AS offset, end_at AS end
    FROM writing_task_reads WHERE user_id=? AND task_id=? AND delivered_until < end_at ORDER BY entry_id,start_at`).bind(user,id).all()
  return rows.results
}

export async function readTaskSource(db,user,bucket,{taskId,entryId,offset,limit=12000}) {
  const t = await taskRow(db,user,taskId)
  if (!usable(t)) fail(missing,404)
  const route=await executionRow(db,user,taskId)
  if((t.requires_selection&&!route)||cleanRoute(route)||deviceRoute(route))fail('请按作者选择的方式领取本次冻结资料。',409)
  if (!idOK(entryId) || !Number.isSafeInteger(offset) || offset<0 || !Number.isSafeInteger(limit) || limit<1 || limit>20000) fail('任务原文分页范围无效。')
  const r = await db.prepare(`SELECT * FROM writing_task_reads WHERE user_id=? AND task_id=? AND entry_id=?
    AND start_at<=? AND delivered_until>=? AND end_at>? ORDER BY start_at LIMIT 1`).bind(user,taskId,entryId,offset,offset,offset).first()
  if (!r) fail('请从 pendingReads 返回的位置补读已批准的条目。',409)
  const index = await taskWorldbook(db,user,bucket,t.book_id)
  if (!index || index.digest!==r.digest) fail('世界书版本已变化，请撤回任务并重新确认资料。',409)
  const part = await readWorldbookEntry(bucket,user,t.book_id,index,entryId,offset,Math.min(limit,r.end_at-offset))
  const end = Math.min(part.readUntil,r.end_at)
  if (end<=offset) fail('世界书原文长度与批准范围不符，请重新确认。',409)
  await db.prepare(`UPDATE writing_task_reads SET delivered_until=MAX(delivered_until,?) WHERE user_id=? AND task_id=? AND entry_id=? AND start_at=?`)
    .bind(end,user,taskId,entryId,r.start_at).run()
  return {entryId,offset,body:part.body.slice(0,end-offset),readUntil:end,pendingReads:await pendingReads(db,user,taskId)}
}

// A device starts a fresh request. Its input must contain every frozen supplement,
// including ranges previously paged by an assistant or another tab.
export async function frozenDeviceContext(db,user,bucket,id,limit) {
  const task=await taskRow(db,user,id)
  if (!usable(task) || task.status!=='pending' || !task.book_id || !task.chapter_id) fail(missing,409)
  const {results:ranges}=await db.prepare('SELECT * FROM writing_task_reads WHERE user_id=? AND task_id=? ORDER BY entry_id,start_at').bind(user,id).all()
  const tooLarge=()=>fail('本次批准的资料超出独立模式的输入上限，请缩小选材并重新发起任务。',413)
  if(task.prompt_length+ranges.reduce((n,r)=>n+r.end_at-r.start_at,0)>limit)tooLarge()
  const {results:parts}=await db.prepare('SELECT body FROM writing_task_parts WHERE user_id=? AND task_id=? ORDER BY start_at').bind(user,id).all()
  let context=parts.map(r=>r.body).join('')
  if(!context || (task.prompt_length>=0 && context.length!==task.prompt_length))fail('任务快照缺页，请重新发起。',409)
  const index=ranges.length?await taskWorldbook(db,user,bucket,task.book_id):null
  for(const range of ranges){
    if(!index || index.digest!==range.digest) fail('世界书版本已变，请重新确认资料。',409)
    context+='\n\n【已批准原文 · '+range.entry_id+' · '+range.start_at+'–'+range.end_at+'】\n'
    for(let offset=range.start_at;offset<range.end_at;){
      const part=await readWorldbookEntry(bucket,user,task.book_id,index,range.entry_id,offset,Math.min(20000,range.end_at-offset))
      if(!part.body || part.readUntil<=offset)fail('资料缺页，请重新确认。',409)
      context+=part.body.slice(0,range.end_at-offset)
      offset=part.readUntil
    }
  }
  if(context.length>limit)tooLarge()
  if(ranges.length)await db.prepare('UPDATE writing_task_reads SET delivered_until=end_at WHERE user_id=? AND task_id=?').bind(user,id).run()
  return context
}

export async function createTask(db,user,data,bucket,{choice,revision,source=''}={}) {
  const {taskId,title,prompt,bookId='',chapterId=''} = data ?? {}
  if (!taskPattern.test(taskId ?? '') || typeof title !== 'string' || !title.trim() || title.length > 500 ||
      typeof prompt !== 'string' || !prompt.trim() || (bookId || chapterId) && (!idOK(bookId) || !idOK(chapterId))) fail('任务内容或书章编号无效。')
  const target = targetData(data.target)
  const previous=await taskRow(db,user,taskId)
  const bound=previous&&await executionRow(db,user,taskId)
  // Replaying a pre-upgrade freeze must not enroll its chapter in a new, billable route.
  const legacyReplay=previous&&!previous.requires_selection&&!data.execution
  const execution=bound||legacyReplay?null:choice??await authorChoice(db,user,data.execution)
  if(execution && (execution.accessRoute==='subscription_agents'||execution.mode==='independent') && (!bookId||!chapterId))fail('请从目标章节确认取材并发起任务。',409)
  if(bound&&data.execution){
    const notes=data.execution.conversationNotes??''
    if(typeof notes!=='string'||bound.access_route!==data.execution.accessRoute||bound.mode!==data.execution.mode||
      (bound.conversation_notes||'')!==notes.trim()||(bound.length_min??null)!==(data.execution.lengthRange?.min??null)||
      (bound.length_max??null)!==(data.execution.lengthRange?.max??null))fail('同一任务的接入方式、写作方式、篇幅和讨论要点已经冻结。',409)
  }
  if (data.target?.promptStart!=null) {
    const {promptStart,start,end,digest}=data.target
    if (promptStart+end-start>prompt.length || await textDigest(prompt.slice(promptStart,promptStart+end-start))!==digest) fail('发起期间原选段已变化，请重新核对。',409)
  }
  const reads = data.reads ?? []
  if (!Array.isArray(reads) || reads.length>1000) fail('待补读清单无效。')
  if (reads.length) {
    const index = await taskWorldbook(db,user,bucket,bookId)
    if (!bookId || !index || index.digest!==data.worldDigest) fail('世界书版本已变化，请重新确认本章资料。',409)
    for (const {entryId,start,end} of reads) {
      const row = index.entries.find(item=>item.id===entryId)
      if (!row || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start<0 || end<=start || end>row.length) fail('待补读的条目或范围无效。')
    }
  }
  const receipt=cleanReceipt(data.receipt)
  if(receipt && (!bookId || !chapterId)) fail('取材凭据需要绑定书籍与章节。')
  const encodedReceipt=receipt?JSON.stringify(receipt):''
  const director=data.execution?.director
  if(director&&reads.length)fail('导演流程的原文在确认场景时按所选范围冻结，请重新发起。')
  if(bound&&Boolean(director)!==Boolean(bound.device_id?.startsWith('director:')))fail('此次任务已经冻结为另一创作流程。',409)
  const config=director&&!bound?await freezeDirector(db,user,data,bucket,receipt):null
  const hash = await textDigest(JSON.stringify([prompt,reads,data.worldDigest ?? '',...(receipt?[encodedReceipt]:[]),...(director?[director]:[])]))
  const stamp = now()
  const head = db.prepare(`INSERT INTO writing_tasks(user_id,task_id,book_id,chapter_id,title,target,prompt_hash,prompt_length,created_at,expires_at,requires_selection,source)
    SELECT ?,?,?,?,?,?,?,?,?,?,1,?
    WHERE (? IS NULL OR EXISTS (SELECT 1 FROM writing_library WHERE user_id=? AND revision=?))
    AND (? = '' OR NOT EXISTS
      (SELECT 1 FROM writing_tasks WHERE user_id = ? AND book_id = ? AND chapter_id = ? AND `+open+`))
    ON CONFLICT(user_id,task_id) DO NOTHING`)
    .bind(user,taskId,bookId,chapterId,title,target,hash,prompt.length,stamp,stamp+86400000,source,
      revision??null,user,revision??null,chapterId,user,bookId,chapterId,stamp)
  const ops = [head]
  if(execution)ops.push(insertExecution(db,user,taskId,execution,hash,!!config))
  if(config)ops.push(directorInsert(db,user,taskId,hash,config),directorRunInsert(db,user,taskId,hash,stamp))
  // Store the selection record in the same write batch as the frozen prompt,
  // without exposing it to the model during ordinary task pagination.
  for(let start=0;start<encodedReceipt.length;) {
    let end=Math.min(start+chunk,encodedReceipt.length)
    if(end<encodedReceipt.length && /[\uD800-\uDBFF]/.test(encodedReceipt[end-1])) end--
    ops.push(db.prepare(`INSERT INTO writing_task_receipt_parts(user_id,task_id,start_at,body)
      SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM writing_tasks WHERE user_id=? AND task_id=? AND prompt_hash=? AND status='pending')
      ON CONFLICT(user_id,task_id,start_at) DO NOTHING`).bind(user,taskId,start,encodedReceipt.slice(start,end),user,taskId,hash))
    start=end
  }
  for (let start = 0; start < prompt.length;) {
    let end = Math.min(start+chunk,prompt.length)
    if (end < prompt.length && /[\uD800-\uDBFF]/.test(prompt[end-1])) end--
    ops.push(db.prepare(`INSERT INTO writing_task_parts(user_id,task_id,start_at,body)
      SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM writing_tasks WHERE user_id = ? AND task_id = ? AND prompt_hash = ? AND status = 'pending')
      ON CONFLICT(user_id,task_id,start_at) DO NOTHING`).bind(user,taskId,start,prompt.slice(start,end),user,taskId,hash))
    start = end
  }
  for (const {entryId,start,end} of reads) {
    ops.push(db.prepare(`INSERT INTO writing_task_reads(user_id,task_id,entry_id,digest,start_at,end_at,delivered_until)
      SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM writing_tasks WHERE user_id=? AND task_id=? AND prompt_hash=? AND status='pending')
      ON CONFLICT(user_id,task_id,entry_id,start_at) DO NOTHING`).bind(user,taskId,entryId,data.worldDigest,start,end,start,user,taskId,hash))
  }
  const [insert] = await db.batch(ops)
  if (!insert.meta.changes) {
    const t = await taskRow(db,user,taskId)
    if (!t && revision && (await db.prepare('SELECT revision FROM writing_library WHERE user_id=?').bind(user).first())?.revision!==revision)
      fail('资料或章节已更新，请重新取材并确认。',409)
    if (!t) fail('本章已有待处理任务，请先审阅或撤回。其他章节可同时发起。',409)
    if (!usable(t) || t.prompt_hash !== hash || t.title !== title || t.book_id !== bookId || t.chapter_id !== chapterId || t.target !== target || (t.source||'')!==source)
      fail('此任务编号已用于另一份任务或任务已结束。',409)
  }
  const locked=await executionRow(db,user,taskId)
  if(execution && locked && (locked.access_route!==execution.accessRoute||locked.mode!==execution.mode||(locked.conversation_notes||'')!==execution.conversationNotes))
    fail('另一处已经为本任务确认了不同的接入方式、写作方式或讨论要点。',409)
  return {taskId,...(locked?{accessRoute:locked.access_route,mode:locked.mode,state:locked.state}:{})}
}

export async function submitWritingTask(db,user,id,suggestion,bucket,independentDeviceId=null,writerKey=null) {
  if (!taskPattern.test(id ?? '') || typeof suggestion !== 'string' || !suggestion.trim() || suggestion.length > 120000) fail('任务编号或正文建议不符合要求。')
  const t = await taskRow(db,user,id)
  const route=await executionRow(db,user,id)
  if(t?.requires_selection && !route)fail('请先在书屋选择接入方式和写作方式。',409)
  if(deviceRoute(route)&&(!independentDeviceId||route.device_id!==independentDeviceId||route.state!=='running'))fail('独立任务或多智能体任务由已分配的本机送回。',409)
  const writerHash=typeof writerKey==='string'&&taskPattern.test(writerKey)?await textDigest(writerKey):null
  if(cleanRoute(route)&&(!writerHash||route.writer_hash!==writerHash||!route.clean_read_complete))fail('请由领取任务的新 Codex 聊天读完冻结资料，再携带 writerKey 回稿。',409)
  if (t?.status==='submitted' && t.suggestion===suggestion) return {submitted:true}
  const pending = await pendingReads(db,user,id)
  if (pending.length) fail('尚有已确认的世界书原文待补读，请使用 read_writing_task_source：'+JSON.stringify(pending),409)
  const required = await db.prepare('SELECT digest FROM writing_task_reads WHERE user_id=? AND task_id=? LIMIT 1').bind(user,id).first()
  if (required && (await taskWorldbook(db,user,bucket,t.book_id))?.digest!==required.digest) fail('世界书版本已变化，请撤回任务并重新确认资料。',409)
  const stored = await db.prepare(`UPDATE writing_tasks SET status = 'submitted', suggestion = ?,reviewed_length=CASE WHEN review IS NULL THEN ? ELSE reviewed_length END
    WHERE user_id = ? AND task_id = ? AND ((status = 'pending' AND expires_at > ?) OR (status = 'submitted' AND suggestion = ?))
    AND (requires_selection=0 OR EXISTS(SELECT 1 FROM writing_modes m WHERE m.user_id=writing_tasks.user_id AND m.task_id=writing_tasks.task_id))
    AND NOT EXISTS (SELECT 1 FROM writing_modes m WHERE m.user_id=writing_tasks.user_id AND m.task_id=writing_tasks.task_id AND (
      ((m.access_route='subscription_agents' OR (m.access_route IS NULL AND m.mode='independent')) AND (m.state<>'running' OR m.device_id IS NULL OR m.device_id IS NOT ?))
      OR (m.access_route='codex_web' AND m.mode='independent' AND (m.writer_hash IS NULL OR m.writer_hash IS NOT ? OR m.clean_read_complete<>1))))`)
    .bind(suggestion,countChapterText(suggestion),user,id,now(),suggestion,independentDeviceId,writerHash).run()
  if (!stored.meta.changes) fail('任务已结束、过期或已有不同的建议。请重新读取。',409)
  return {submitted:true}
}

async function applyTask(db,user,t,data) {
  if (t.status === 'applied') return {applied:true,alreadyApplied:true}
  if (t.status !== 'submitted' || data.reviewVersion !== t.review_version) fail('待审稿已更新或结束，请重新读取。',409)
  const text = data.suggestion
  if (typeof text !== 'string' || !text.trim() || text.length > 120000 || !['append','replace'].includes(data.kind)) fail('应用方式或正文无效。')
  const {revision,document} = await readLibrary(db,user)
  const chapter = document.books.find(b=>b.id===t.book_id)?.chapters.find(c=>c.id===t.chapter_id)
  if (!chapter) fail('云端未找到本章。请先同步书库。',409)
  const previous = chapter.manuscript
  if (await textDigest(previous) !== data.manuscriptDigest) fail('原稿已变化，请同步书库后再审阅。',409)
  if (data.kind === 'replace') {
    const target = t.target && JSON.parse(t.target)
    if (!target || target.end > previous.length || target.wholeChapter && (target.start !== 0 || target.end !== previous.length) ||
        target.digest !== await textDigest(previous.slice(target.start,target.end))||!await isSameTarget(previous,target,previous.slice(target.start,target.end))) fail('原文已变化或重复句的位置无法确认，保留待审稿。请核对原选段。',409)
    chapter.manuscript = previous.slice(0,target.start)+text+previous.slice(target.end)
  } else chapter.manuscript = appendManuscript(previous,text)
  const start=data.kind==='replace'?JSON.parse(t.target).start:chapter.manuscript.length-text.length
  const spot=await appliedSource(chapter.manuscript,text,start,t.task_id)
  chapter.appliedSources=[...(chapter.appliedSources||[]).filter(row=>row.taskId!==t.task_id),spot]
  const next = await saveLibrary(db,user,revision,document,{id:t.task_id,version:t.review_version})
  return {applied:true,baseRevision:revision,revision:next,appliedSources:chapter.appliedSources}
}

export async function writingApi(request,db,user,url,readJson,json,bucket) {
  try {
    if (!user) fail('请使用已授权的书屋连接。',401)
    if (!db) fail('协作存储暂时不可用。',503)
    if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) fail('请在白龙书屋页面内提交。',403)
    await recoverLegacyTask(db,user)
    const id = url.searchParams.get('id')
    if (request.method === 'POST' && !id) return json(await createTask(db,user,await readJson(request,maxLibraryBytes + 1000000),bucket))
    if (request.method === 'GET' && url.searchParams.get('receipt') === '1') return json(await taskReceipt(db,user,id,url.searchParams.get('book'),url.searchParams.get('chapter')))
    if (request.method === 'GET' && !id) return json({tasks:await listTasks(db,user,url.searchParams.get('book'),url.searchParams.get('chapter'))})
    if (!taskPattern.test(id ?? '')) fail('缺少有效的任务编号。')
    const t = await taskRow(db,user,id)
    if (request.method === 'GET') {
      if (!usable(t)) return json({active:false,status:t?.status==='pending'?'expired':t?.status || 'missing'})
      if (url.searchParams.has('original')) {
        const target=t.target && JSON.parse(t.target)
        return json({source:target?.promptStart!=null ? await promptSection(db,user,id,target.promptStart,target.end-target.start) : null})
      }
      if (url.searchParams.has('entry')) return json(await readTaskSource(db,user,bucket,{taskId:id,entryId:url.searchParams.get('entry'),offset:Number(url.searchParams.get('offset')),limit:Number(url.searchParams.get('limit')??12000)}))
      if (url.searchParams.get('context') === '1') return json({active:true,task:await getWritingTask(db,user,{taskId:id,offset:Number(url.searchParams.get('offset')??0),limit:Number(url.searchParams.get('limit')??16000)})})
      const suggestion=t.review??t.suggestion,route=t.status==='submitted'?await executionRow(db,user,id):null
      return json({...taskHeader(t),active:true,suggestion,...route?.length_min&&{lengthCheck:chapterLengthCheck(suggestion,route.length_min,route.length_max)}})
    }
    if (!t) fail(missing,404)
    if (request.method === 'DELETE') {
      if (t.status === 'applied') fail('该建议已在另一处应用。',409)
      const discarded = url.searchParams.get('discard') === '1'
      const version = Number(url.searchParams.get('version'))
      const removed = await db.prepare(`UPDATE writing_tasks SET status='discarded',suggestion='',review=NULL WHERE user_id=? AND task_id=?
        AND (status IN ('pending','discarded') OR (status='submitted' AND ?=1 AND review_version=?))`).bind(user,id,Number(discarded),version).run()
      if (!removed.meta.changes) fail('已有待审稿，请重新查看后确认放弃。',409)
      return json({removed:true})
    }
    if (request.method !== 'PATCH') fail('请求不存在。',405)
    const data = await readJson(request,600000)
    if (data?.action === 'apply') return json(await applyTask(db,user,t,data))
    if (data?.action === 'bind') {
      if (!idOK(data.bookId) || !idOK(data.chapterId)) fail('缺少书章编号。')
      const library = await readLibrary(db,user)
      const book = library.document.books.find(b=>b.id===data.bookId)
      const chapter = book?.chapters.find(c=>c.id===data.chapterId)
      if (!chapter || t.title !== book.project.title+' / '+chapter.title) fail('旧任务与书章名称不同，请核对原稿。',409)
      await db.prepare("UPDATE writing_tasks SET book_id=?,chapter_id=?,target=? WHERE user_id=? AND task_id=? AND chapter_id=''").bind(data.bookId,data.chapterId,targetData(data.target),user,id).run()
      return json({bound:true})
    }
    if (data?.action === 'review') {
      if (typeof data.suggestion !== 'string' || data.suggestion.length>120000 || !Number.isSafeInteger(data.reviewVersion)) fail('待审稿内容无效。')
      const r = await db.prepare("UPDATE writing_tasks SET review=?,reviewed_length=?,review_version=review_version+1 WHERE user_id=? AND task_id=? AND status='submitted' AND review_version=?")
        .bind(data.suggestion,countChapterText(data.suggestion),user,id,data.reviewVersion).run()
      if (!r.meta.changes) fail('另一处已编辑此建议。请保留当前修改并重新审阅。',409)
      return json({reviewVersion:data.reviewVersion+1})
    }
    return json(await submitWritingTask(db,user,id,data?.suggestion,bucket,null,data?.writerKey))
  } catch (e) {
    if (e instanceof LibraryError) return json({message:e.message},e.status)
    throw e
  }
}
