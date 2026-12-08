import { LibraryError, maxLibraryBytes, readLibrary } from './cloud-store.mjs'
import { textDigest } from './site/manuscript.js'
export { outlineTool } from './site/outline-contract.js'

const fail=(message,status=400)=>{throw new LibraryError(message,status)}
const onlyNew={onlyIf:{etagDoesNotMatch:'*'}}
function resolveTarget(rows,key,title,label) {
  if(typeof key!=='string' || !key.trim()) fail('请指定'+label+'。')
  const exact=rows.find(row=>row.id===key)
  if(exact) return exact
  const matches=rows.filter(row=>title(row)===key)
  if(matches.length!==1) fail(matches.length?'有重名'+label+'，请使用 ID。':'找不到'+label+'。',matches.length?409:404)
  return matches[0]
}

function checkFields(args,allowed) {
  if(!args || typeof args!=='object' || Array.isArray(args) || Object.keys(args).some(key=>!allowed.includes(key))) fail('构思委托参数无效。')
}

export async function latest(bucket,prefix) {
  const object=await bucket.get(prefix+'latest')
  if(!object) return {sequence:0}
  return {...await object.json(),etag:object.etag}
}

export async function publishLatest(bucket,prefix,current,sessionId,sequence) {
  while(current.sequence < sequence) {
    const condition=current.etag ? {onlyIf:{etagMatches:current.etag}} : current.sessionId ? undefined : onlyNew
    const written=await bucket.put(prefix+'latest',JSON.stringify({sessionId,sequence}),condition)
    if(written!==null) return
    current=await latest(bucket,prefix)
  }
}

async function create(args,bucket,prefix,identity,revision) {
  if(typeof args.context!=='string' || !args.context.trim()) fail('请先确认本次构思资料。')
  if(args.instruction!==undefined && typeof args.instruction!=='string' || args.revision!=null && typeof args.revision!=='string') fail('构思请求或书库版本无效。')
  const rows=args.manifest??[]
  if(!Array.isArray(rows) || rows.some(row=>!row || typeof row!=='object' || Array.isArray(row))) fail('来源清单须为条目数组。')
  const payload={context:args.context,manifestText:JSON.stringify(rows),instruction:args.instruction??''}
  const content=JSON.stringify([identity,args.revision??null,payload])
  if(new TextEncoder().encode(content).length>maxLibraryBytes) fail('构思资料超过书库单次传输上限。',413)
  const sessionId=await textDigest(content), path=prefix+sessionId
  const previous=await latest(bucket,prefix)
  let record=await (await bucket.get(path))?.json()
  if(!record) {
    if(args.revision && args.revision!==revision) fail('编译后书库已有更新，请重新确认构思资料。',409)
    record={...payload,revision,sequence:previous.sequence+1}
    const inserted=await bucket.put(path,JSON.stringify(record),onlyNew)
    if(inserted===null) record=await (await bucket.get(path)).json()
  }
  await publishLatest(bucket,prefix,previous,sessionId,record.sequence)
  return {...identity,sessionId,revision:record.revision}
}

// Offsets describe one stream: first the compiled scene text, then the JSON
// manifest. A long source range list therefore never forces a giant first page.
function page(record,offset,limit) {
  const n=record.context.length, manifest=record.manifestText, total=n+manifest.length
  if(offset>total) fail('分页起点超出构思资料范围。')
  let end=Math.min(total,offset+limit)
  const part=end<=n ? record.context : manifest
  const at=end<=n ? end : end-n
  if(at>0 && at<part.length && /[\uD800-\uDBFF]/u.test(part[at-1])) end++
  const manifestStart=Math.max(0,offset-n),manifestEnd=Math.max(0,end-n)
  return {context:record.context.slice(offset,Math.min(n,end)),contextLength:n,
    manifestPage:{text:manifest.slice(manifestStart,manifestEnd),offset:manifestStart,total:manifest.length,nextOffset:manifestEnd<manifest.length?manifestEnd:null},
    offset,total,nextOffset:end<total?end:null}
}

export async function outlineSession(action,args,db,bucket,user) {
  if(!user) fail('请使用有权限的书屋账号。',401)
  if(!db || !bucket) fail('构思存储暂不可用。',503)
  if(!['create','read'].includes(action)) fail('未知构思操作。')
  checkFields(args,action==='create'?['book','chapter','context','manifest','revision','instruction']:['book','chapter','sessionId','offset','limit'])
  const {document,revision}=await readLibrary(db,user)
  const book=resolveTarget(document.books,args.book,row=>row.project.title,'书籍')
  const chapter=resolveTarget(book.chapters,args.chapter,row=>row.title,'章节')
  const identity={book:book.id,chapter:chapter.id}
  const prefix='outline-session/'+[user,book.id,chapter.id].map(encodeURIComponent).join('/')+'/'
  if(action==='create') return create(args,bucket,prefix,identity,revision)
  const offset=args.offset??0,limit=args.limit??8000
  if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>16000) fail('请使用有效的分页范围。')
  if(offset && !args.sessionId) fail('续读时请带上上一页的 sessionId。',409)
  if(args.sessionId!==undefined && !/^[0-9a-f]{64}$/u.test(args.sessionId)) fail('构思编号无效。')
  const sessionId=args.sessionId || (await latest(bucket,prefix)).sessionId
  const record=sessionId && await (await bucket.get(prefix+sessionId))?.json()
  if(!record) fail('本书章没有这份构思委托。请先在网页确认并交给助手讨论。',404)
  return {phase:'outline_discussion',...identity,sessionId,revision:record.revision,
    ...(offset===0 && record.instruction ? {instruction:record.instruction} : {}),...page(record,offset,limit)}
}
