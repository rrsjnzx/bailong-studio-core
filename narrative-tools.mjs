import {LibraryError,readLibrary,saveLibrary} from './cloud-store.mjs'
import {loadWorldbook,searchWorldbook,readWorldbookEntry} from './worldbook.mjs'
import {actorKnowledge,eventAxis,locatePassage,storyNodes,reviewStorySpeech,saveStoryNode,capturePassage} from './site/narrative-model.js'
import {rolesFor} from './site/narrative-contract.js'
import {createCanvasSnapshot} from './site/canvas-history.js'
import {checkBookVersionCapacity} from './site/cloud-document.js'
import {chapterStoryLinks,localReference,locateReference,searchLocalSources,searchStoryRecords,sourceSpans,storyBacklinks,storyEvidence} from './site/narrative-sources.js'
import {textDigest} from './site/manuscript.js'

import {narrativeTools} from './site/narrative-tool-contract.js'
export {narrativeTools} from './site/narrative-tool-contract.js'

const reject=(s,status=400)=>{throw new LibraryError(s,status)}
function validArgs(schema,v){
  if(!schema||schema.enum&&!schema.enum.includes(v))reject('工具参数无效。')
  if(schema.type==='object'){
    if(!v||typeof v!=='object'||Array.isArray(v)||schema.required.some(k=>!Object.hasOwn(v,k)))reject('工具参数不完整。')
    for(const [key,child] of Object.entries(v)){
      if(!Object.hasOwn(schema.properties,key))reject('不支持的字段：'+key)
      validArgs(schema.properties[key],child)
    }
  }else if(schema.type==='array'){
    if(!Array.isArray(v)||v.length>schema.maxItems)reject('选项数量超出范围。')
    for(const item of v)validArgs(schema.items,item)
  }else if(schema.type==='string'&&(typeof v!=='string'||v.length<(schema.minLength??0)||v.length>(schema.maxLength??Infinity))||
    schema.type==='integer'&&(!Number.isSafeInteger(v)||v<schema.minimum||v>(schema.maximum??Infinity))||
    schema.type==='boolean'&&typeof v!=='boolean')reject('工具参数无效。')
}
const summary=n=>({id:n.id,title:n.title,type:n.story.type,chapterId:n.timing?.chapterId||'',storyOrder:n.timing?.storyOrder??null,presentationOrder:n.timing?.narrativeOrder??null,...(n.matchedEvidence?{matchedEvidence:n.matchedEvidence}:{})})
function page(results,offset,limit){const items=results.slice(offset,offset+limit);return {items,total:results.length,nextOffset:offset+items.length<results.length?offset+items.length:null}}
function ordered(value){
  if(Array.isArray(value))return value.map(ordered)
  if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])]))
  return value
}
async function verifiedReference(book,input,bucket,user){
  const ref={...input}
  if(ref.chapterId&&!['characters','world'].includes(ref.type))reject('只有角色或世界阶段可以带阶段章节编号。')
  const fields={chapters:['manuscript','brief','scene.brief'],characters:['body','role','voice','relationships'],narrative:['body','belief','evidence','publicStatement']}
  if(ref.field&&!(fields[ref.type]||['body']).includes(ref.field))reject('此类资料没有该引用字段。')
  let title,body,version
  if(ref.type==='world_sources'){
    if(!bucket)reject('世界书原件暂不可读。',503)
    const index=await loadWorldbook(bucket,user,book)
    const entry=index?.entries.find(row=>row.id===ref.id)
    if(!entry)reject('本书没有这份世界书原件。',404)
    title=entry.title;version=index.digest
    if(ref.quote)body=(await readWorldbookEntry(bucket,user,book.id,index,entry.id,0,entry.length)).body
  }else{
    const source=localReference(book,ref)
    if(!source)reject('本书找不到引用的资料、章节或阶段。',404)
    title=source.title;body=source.body;version=await textDigest(body)
  }
  if(ref.version&&ref.version!==version)reject('出处的版本已变化，请重新读取并预览。',409)
  if((ref.start==null)!==(ref.end==null)||ref.start!=null&&!ref.quote)reject('登记位置时必须同时提供引文和起止位置。')
  if(ref.quote){
    const at=ref.start??body.indexOf(ref.quote)
    if(at<0||body.slice(at,at+ref.quote.length)!==ref.quote||ref.end!=null&&ref.end!==at+ref.quote.length)reject('引文与来源原句不符。')
    if(ref.start==null&&body.indexOf(ref.quote,at+1)!==-1)reject('有多个相同原句，请提供准确的起止位置。')
    Object.assign(ref,{start:at,end:at+ref.quote.length,before:body.slice(Math.max(0,at-48),at),after:body.slice(at+ref.quote.length,at+ref.quote.length+48)})
  }
  return {...ref,title,version}
}
function recordView(book,id){
  const n=storyNodes(book).find(x=>x.id===id)
  if(!n)return null
  const links=(book.canvas?.edges||[]).filter(e=>e.from===id&&e.storyRole).map(e=>({role:e.storyRole,id:e.to,title:book.canvas.nodes.find(x=>x.id===e.to)?.title}))
  return {...summary(n),status:n.status,body:n.body,fields:n.story,timing:n.timing,links}
}
async function editRecord(args,db,user,bucket,document,revision,book){
  if(args.ifRevision&&args.ifRevision!==revision)reject('作品已变化，请重新读取并预览。',409)
  if(args.mode==='apply'&&(!args.authorConfirmed||!args.ifRevision||!args.previewKey))reject('保存前需要作者明确确认，及本次预览返回的版本和 previewKey。',409)
  const draft={...args.record}
  const before=draft.id?recordView(book,draft.id):null
  if(draft.id&&!before)reject('指定的叙事记录不在本书内。',404)
  if(before&&before.type!==draft.type)reject('不能更换已有叙事记录的类型。')
  if((draft.chapterId||draft.anchor?.chapterId)&&![draft.chapterId,draft.anchor?.chapterId].filter(Boolean).every(id=>book.chapters.some(c=>c.id===id)))reject('本书找不到指定的章节。')
  if(Object.keys(draft.links||{}).some(role=>!Object.hasOwn(rolesFor[draft.type],role)))reject('此类叙事记录没有指定的关系。')
  const perType={visibility:['line'],category:['object'],chapterId:['event','citation'],storyOrder:['event'],presentationOrder:['event'],dateLabel:['event'],occurrence:['event'],
    state:['knowledge'],belief:['knowledge'],evidence:['knowledge'],credibility:['knowledge'],publicStatement:['knowledge'],stage:['mark'],judgment:['citation']}
  for(const [key,types] of Object.entries(perType))if(Object.hasOwn(draft,key)&&!types.includes(draft.type))reject('此类叙事记录没有字段：'+key)
  if((draft.clearOrigin&&draft.origin)||(draft.clearAnchor&&draft.anchor))reject('不能同时清除和替换同一项依据。')
  if(draft.id&&[draft.origin,...draft.references||[]].some(r=>r?.type==='narrative'&&r.id===draft.id))reject('请选择本记录以外的来源。')
  if(draft.clearOrigin)draft.origin=null
  if(draft.clearAnchor)draft.anchor=null
  if(draft.origin)draft.origin=await verifiedReference(book,draft.origin,bucket,user)
  if(draft.references){
    const refs=[]
    for(const ref of draft.references)refs.push(await verifiedReference(book,ref,bucket,user))
    draft.references=refs
  }
  if(draft.anchor){
    const {chapterId,start,end,quote,version}=draft.anchor
    const chapter=book.chapters.find(c=>c.id===chapterId)
    try{draft.anchor=await capturePassage(chapter,{start,end,source:quote})}catch(e){reject(e.message)}
    if(version&&version!==draft.anchor.version)reject('章节原文已变化，请重新读取并预览。',409)
  }
  draft.title??=before?.title
  const key=await textDigest(JSON.stringify(ordered([user,book.id,revision,draft])))
  if(args.mode==='apply'&&args.previewKey!==key)reject('变更内容或原文已变化，请重新预览。',409)
  const trial={...book}
  let recordId
  try{recordId=saveStoryNode(trial,draft,'story-'+key)}catch(e){reject(e.message)}
  const after=recordView(trial,recordId)
  const result={recordId,before,after,previewKey:key,ifRevision:revision,saved:false}
  if(args.mode==='preview')return result
  if(JSON.stringify(before)===JSON.stringify(after))return {...result,saved:true,changed:false,revision}
  let backup
  try{backup=createCanvasSnapshot(book,('AI 叙事编辑前 · '+after.title).slice(0,240),next=>checkBookVersionCapacity(document,next),{canvasOnly:true})}catch(e){reject(e.message)}
  book.canvas=trial.canvas
  const nextRevision=await saveLibrary(db,user,revision,document)
  return {...result,saved:true,changed:true,revision:nextRevision,backupId:backup.id}
}
export async function runNarrativeTool(name,args,db,user,bucket){
  if(!user)reject('请先登录白龙书屋。',401)
  const def=narrativeTools.find(t=>t.name===name);if(!def)reject('未知叙事工具。')
  validArgs(def.inputSchema,args)
  const {document,revision}=await readLibrary(db,user)
  const book=document.books.find(b=>b.id===args.bookId)
  if(!book)reject('本账号找不到这部作品。',404)
  if(name==='edit_story_record')return editRecord(args,db,user,bucket,document,revision,book)
  const chapter=book.chapters.find(c=>c.id===args.chapterId)
  if(args.chapterId&&!chapter)reject('未找到当前章节。',404)
  const start=args.offset||0,size=args.limit||25
  if(name==='read_story_structure'){
    if(args.scope==='speech'){
      try{return reviewStorySpeech(book,args)}catch(error){reject(error.message)}
    }
    if(args.scope==='knowledge'){
      if(!args.actorId||!chapter)reject('需要人物、章节以及可选的场景事件编号。')
      return {items:actorKnowledge(book,args.actorId,chapter.id,args.eventId)}
    }
    if(args.scope==='record'){
      const n=storyNodes(book).find(n=>n.id===args.recordId)
      if(!n)reject('记录不存在。',404)
      return {revision,...summary(n),body:n.body,fields:n.story,links:book.canvas.edges.filter(e=>e.storyRole&&(e.from===n.id||e.to===n.id)).map(({from,to,storyRole})=>({from,to,role:storyRole})),
        ...(n.story.anchor?{location:await locatePassage(book,n.story.anchor)}:{})}
    }
    if(args.scope==='evidence'){
      if(!args.recordId||!storyNodes(book).some(n=>n.id===args.recordId))reject('找不到本书的这条叙事记录。',404)
      const slice=page(storyEvidence(book,args.recordId),start,size)
      let index
      // Resolve at most one remote original at a time to bound Worker memory.
      for(const row of slice.items){
        const ref=row.ref
        if(ref.type!=='world_sources'){row.location=await locateReference(ref,localReference(book,ref)?.body);continue}
        if(!bucket){row.location={status:'unavailable'};continue}
        index??=await loadWorldbook(bucket,user,book)
        const entry=index?.entries.find(e=>e.id===ref.id)
        if(!entry){row.location={status:'missing'};continue}
        if(!ref.quote){row.location={status:'entry'};continue}
        const source=await readWorldbookEntry(bucket,user,book.id,index,entry.id,0,entry.length)
        row.location=await locateReference(ref,source.body,index.digest)
      }
      return {revision,...slice}
    }
    if(args.scope==='backlinks'){
      if(!args.sourceType||!args.sourceId)reject('请指定本书资料的来源类型与编号。')
      const rows=storyBacklinks(book,{type:args.sourceType,id:args.sourceId,chapterId:args.sourceChapterId,field:args.sourceField})
      return {revision,...page(rows.map(summary),start,size)}
    }
    const selected=args.scope==='axes'?eventAxis(book,args):searchStoryRecords(book,args.query,args.recordType)
    return {revision,...page(selected.map(summary),start,size)}
  }
  if((args.start==null)!==(args.end==null)||args.start!=null&&(args.end<=args.start||args.end>chapter.manuscript.length))reject('所给选段不在当前正文内。')
  const selection=args.start!=null?{start:args.start,end:args.end}:null
  const query=args.query?.trim(),results=[],scope=await sourceSpans(chapter,selection)
  for(const span of scope)results.push({kind:'appliedTask',taskId:span.taskId,chapterVersion:span.version,start:span.start,end:span.end,
    tool:'get_writing_task',arguments:{taskId:span.taskId,receipt:true}})
  for(const n of storyNodes(book,'citation')){
    const a=n.story.anchor
    if((a?.chapterId||n.story.chapterId)!==chapter.id)continue
    const p=a?await locatePassage(book,a):{status:'chapter',chapterId:chapter.id}
    if(selection&&(p.start==null||p.start>=selection.end||p.end<=selection.start))continue
    results.push({kind:'authorJudgment',id:n.id,title:n.title,judgment:n.story.judgment,source:n.story.origin||n.story.references?.[0]||null,location:p})
  }
  for(const n of await chapterStoryLinks(book,chapter,selection)){
    if(n.story.type!=='citation')results.push({kind:'storyLink',...summary(n),tool:'read_story_structure',arguments:{bookId:book.id,scope:'evidence',recordId:n.id}})
  }
  if(query){
    for(const r of searchLocalSources(book,chapter,query)){
      const preview=r.body.slice(r.start,r.end)
      results.push({kind:'searchResult',sourceType:r.type,id:r.id,title:r.title,stageId:r.stageId,field:r.field,version:await textDigest(r.body),
        ...(r.textMatch?{match:'text',start:r.start,end:r.end,excerpt:preview}:{match:'title',preview})})
    }
    if(bucket){
      const index=await loadWorldbook(bucket,user,book)
      if(index){
        const localTotal=results.length,skip=Math.max(0,start-localTotal),room=size-Math.max(0,Math.min(size,localTotal-start))
        const first=await searchWorldbook(bucket,user,book.id,index,query,'',skip,Math.max(1,room))
        const items=results.slice(start,start+size)
        if(room)items.push(...first.items.map(r=>({kind:'searchResult',sourceType:'world_sources',id:r.id,title:r.title,version:index.digest,excerpt:r.sample,previewTruncated:r.previewTruncated})))
        const total=localTotal+first.total
        return {revision,items,total,nextOffset:start+items.length<total?start+items.length:null}
      }
    }
  }
  return {revision,...page(results,start,size)}
}
