import {LibraryError,readLibrary,saveLibrary} from './cloud-store.mjs'
import {normalizeLibrary} from './site/books.js'
import {cloudDocument} from './site/cloud-document.js'
import {requestRelations,submitRelations,decideRelation} from './site/world-relations.js'
import {loadWorldbook,readWorldbookEntry} from './worldbook.mjs'

const string = description => ({type:'string',description})
const schema = (properties,required) => ({type:'object',properties,required,additionalProperties:false})
const book = string('书名或书籍编号。')
const taskId = string('原文分析任务编号。')
const source = schema({type:{type:'string',enum:['world','world_sources']},id:string('本书世界书编辑条目或导入原件的准确编号。')},['type','id'])
const offset = {type:'integer',minimum:0}
const ifRevision = string('最近读取的书库 revision。')
const row = schema({
  from:string('原文出现的起点名称。'),to:string('原文出现的终点名称。'),label:string('从起点到终点的关系动词。'),
  fromKind:string('起点分类，如人物、地点或势力。'),toKind:string('终点分类。'),
  basis:{type:'string',enum:['stated','inferred']},reason:string('为什么引文支持这条关系。推测要说明不确定性。'),
  quote:string('逐字引文，至多 2400 个字符，两端应在引文或条目标题中能找到。'),
  start:{type:'integer',minimum:0,description:'引文多次出现时指定 UTF-16 字符偏移，从 0 开始。引文唯一时可省略，书屋会定位准确区间。'},
},['from','to','label','basis','reason','quote'])

const def = (name,title,description,properties,required,readOnlyHint) => ({
  name,title,description,inputSchema:schema(properties,required),
  annotations:{readOnlyHint,destructiveHint:false,idempotentHint:true,untrustedContentHint:true},
})
export const worldRelationTools = [
  def('start_world_relation_analysis','选取关系分析原文','作者在聊天中指定原文时可开始任务。若网站已发起，请先 read_world_relation_task。只登记该书的一份原文。',{book,source,ifRevision},['book','source','ifRevision'],false),
  def('read_world_relation_task','读取待分析的世界书原文','处理白龙书屋关系分析时先调用。仅传 book 列出任务；带 taskId 读取原文，按 nextOffset 继续到末尾。由你在对话中分析原文，区分明示与推测，逐条附引文，再用 submit_world_relations 回传。view=proposals 可查以往提案及作者决定。',{book,taskId,offset,view:{type:'string',enum:['original','proposals']}},['book'],true),
  def('submit_world_relations','送回有原文依据的关系提案','只能提交待审提案。每批最多40项，complete=false 可分批，全文分析完成后 complete=true（确无关系可交空数组）。告诉作者到该书世界书的「关系提案」逐条确认，禁止替作者将推断写入画布。',{book,taskId,ifRevision,proposals:{type:'array',items:row,maxItems:40},complete:{type:'boolean'}},['book','taskId','ifRevision','proposals','complete'],false),
]

function guarded(fn) {
  try {return fn()} catch(error) {throw new LibraryError(error.message)}
}
function getTask(book,id) {
  const task = book.worldRelations?.requests.find(item=>item.id===id)
  if (!task) throw new LibraryError('找不到这本书的关系分析任务。',404)
  return task
}
function summary(task) {
  return {taskId:task.id,source:task.source,title:task.title,complete:task.complete,proposals:task.proposals.length,
    pending:task.proposals.filter(row=>row.status==='pending').length,createdAt:task.createdAt}
}
async function original(book,ref,{bucket,user}) {
  let source
  if (ref?.type === 'world') {
    const entry = book.records.world.find(item=>item.id===ref.id)
    if (entry) source = {title:entry.title,text:entry.body}
  } else if (ref?.type === 'world_sources') {
    if (!bucket) throw new LibraryError('世界书原件存储暂不可用。',503)
    const index = await loadWorldbook(bucket,user,book)
    const entry = index?.entries.find(item=>item.id===ref.id)
    if (entry) source = {title:entry.title,text:(await readWorldbookEntry(bucket,user,book.id,index,entry.id,0,entry.length)).body}
  }
  if (!source) throw new LibraryError('找不到这本书中的原文，条目可能已归档。',404)
  const bytes = new TextEncoder().encode(JSON.stringify([source.title,source.text]))
  source.fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
  return source
}
async function start(book,ref,env) {
  const data = await original(book,ref,env)
  if (!data.text.trim()) throw new LibraryError('这份世界书还没有正文。')
  return summary(guarded(()=>requestRelations(book,ref,data.title,data.fingerprint)))
}
async function verified(book,task,env) {
  const data = await original(book,task.source,env)
  if (task.fingerprint !== data.fingerprint) throw new LibraryError('原文已修订，请从最新原文重新发起分析。',409)
  return data
}
async function readTask(book,args,env) {
  if (!args.taskId) {
    const requests = [...(book.worldRelations?.requests || [])].reverse()
    const start = args.offset ?? 0
    return {tasks:requests.slice(start,start+40).map(summary),total:requests.length,nextOffset:start+40<requests.length?start+40:null}
  }
  const task = getTask(book,args.taskId)
  if(args.view==='proposals'){
    const start=args.offset??0, total=task.proposals.length
    return {...summary(task),items:task.proposals.slice(start,start+12),offset:start,total,nextOffset:start+12<total?start+12:null}
  }
  const data = await verified(book,task,env)
  const start = args.offset || 0, length = data.text.length
  if (!Number.isSafeInteger(start) || start<0 || start>length) throw new LibraryError('原文偏移无效。')
  let end = Math.min(length,start+6000)
  if (end<length && /[\uD800-\uDBFF]/u.test(data.text[end-1])) end++
  return {...summary(task),length,offset:start,nextOffset:end<length?end:null,text:data.text.slice(start,end)}
}
async function submit(book,args,env) {
  const task = getTask(book,args.taskId), data = await verified(book,task,env)
  const added = guarded(()=>submitRelations(task,data.text,args.proposals,args.complete))
  return {...summary(task),added}
}

export function worldRelationHandlers(getBook) {
  return {
    start_world_relation_analysis:(s,args,env)=>start(getBook(s,args.book),args.source,env),
    read_world_relation_task:(s,args,env)=>readTask(getBook(s,args.book),args,env),
    submit_world_relations:(s,args,env)=>submit(getBook(s,args.book),args,env),
  }
}

export async function worldRelationHttp(request,env,user,url) {
  if (!user) throw new LibraryError('请先登录书库。',401)
  if(request.method!=='POST') throw new LibraryError('请选择原文，或确认一条待审关系。',405)
  if(request.headers.get('origin')!==url.origin) throw new LibraryError('请从当前书屋页面确认。',403)
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new LibraryError('请选择有效操作。')
  const raw = await request.text()
  if(raw.length>6000) throw new LibraryError('关系操作数据过大。',413)
  let input
  try {input = JSON.parse(raw)} catch {throw new LibraryError('关系操作格式无效。')}
  const current = await readLibrary(env.DB,user), shelf = normalizeLibrary(current.document)
  const book = shelf.books.find(item=>item.id===url.searchParams.get('book'))
  if (!book) throw new LibraryError('找不到本书，请先同步。',404)
  const context = {bucket:env.BUCKET,user}
  if (input?.action==='check-source') {
    const task = getTask(book,input.taskId)
    await verified(book,task,context)
    return Response.json({taskId:task.id},{headers:{'Cache-Control':'no-store'}})
  }
  let result
  if (input?.action==='start') result = await start(book,input.source,context)
  else if (input?.action==='decide') {
    const task = getTask(book,input.taskId)
    const row = task.proposals.find(item=>item.id===input.proposalId)
    if (input.decision==='accepted' && row?.status!=='accepted') await verified(book,task,context)
    const decision = guarded(()=>decideRelation(book,task,input.proposalId,input.decision,input.choices || {}))
    result={taskId:task.id,proposalId:decision.id,status:decision.status,edgeId:decision.edgeId}
  } else throw new LibraryError('请选择有效的关系分析操作。')
  const revision = await saveLibrary(env.DB,user,current.revision,cloudDocument(shelf))
  return Response.json({...result,revision},{headers:{'Cache-Control':'no-store'}})
}
