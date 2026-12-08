import {attachProjectFiles,installProjectFiles} from './world-project-files.mjs'
import {separateWorldProvenance,restoreWorldProvenance} from './world-provenance.mjs'
import {LibraryError,readLibrary} from './cloud-store.mjs'
import {normalizeCanvas} from './site/canvas-model.js'
import {worldEntryStatuses,worldEntryNatures,worldProjectTools} from './site/world-project-contract.js'
import {valid} from './workspace-tools.mjs'
import {safeReferenceActivation} from './site/world-reference-model.js'
import {applyCanvas} from './site/canvas-model.js'
import {worldStudioSources,worldLocations,searchWorldProject,worldSourceKinds,worldRelationEdge} from './site/world-navigation.js'

const encoder=new TextEncoder()
const maxProjectBytes=8_000_000
const maxBackupBytes=32_000_000
const partSize=160000
const uuid=()=>crypto.randomUUID()
const emptyCanvas=()=>normalizeCanvas(null)
const stop=(message,status=400)=>{throw new LibraryError(message,status)}
const conflict=()=>stop('这个世界观项目已在别处改变，请保留编辑文字，刷新项目后重新核对。',409)
const isRecord=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const length=v=>encoder.encode(v).byteLength
function str(v,label,max=120000,required=false){
  if(v===undefined&&!required)return ''
  if(typeof v!=='string'||v.length>max||(required&&!v.trim()))stop(label+'不能为空或超出允许长度。')
  return v
}
const key=v=>checkedId(v,200)
function checkedId(v,max){
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))stop('对象编号无效。')
  return v
}
function member(v,set,label){if(!set.includes(v))stop(label+'无效。');return v}
function items(v,label){
  if(!Array.isArray(v)||v.length>30000)stop(label+'格式或数目无效。')
  return v
}
function unique(rows){
  if(new Set(rows.map(row=>row.id)).size!==rows.length)stop('导入资料含重复编号。')
  return rows
}
function stamp(v){if(!Number.isSafeInteger(v)||v<0)stop('记录时间无效。');return v}
function canvasOrigins(raw){
  function sourceRows(rows){
    return unique(items(rows,'来源画布记录').map(n=>{
      const src={id:checkedId(n.id,220),title:str(n.title,'原画布名称',500,true)}
      if(n.spans)src.spans=items(n.spans,'生成文字区间').map(s=>{
        if(!Number.isSafeInteger(s.start)||!Number.isSafeInteger(s.end)||s.start<0||s.end<=s.start||s.end>1_500_000)stop('生成文字区间无效。')
        return {start:s.start,end:s.end,sample:str(s.sample,'原片段节选',220,true)}
      })
      return src
    }))
  }
  return {nodes:sourceRows(raw.nodes),...(raw.edges?.length?{edges:sourceRows(raw.edges)}:{})}
}
function entry(raw){
  if(!isRecord(raw))stop('条目格式无效。')
  return {id:key(raw.id),title:str(raw.title,'条目名称',300,true).trim(),body:str(raw.body,'条目正文',1500000),
    category:str(raw.category,'条目类别',200),status:member(raw.status??'candidate',worldEntryStatuses,'确认状态'),
    nature:member(raw.nature??'fact',worldEntryNatures,'信息性质'),scope:str(raw.scope,'适用范围'),
    time:str(raw.time,'世界时间'),knowledge:str(raw.knowledge,'知情范围'),source:str(raw.source,'来源与证据'),
    ...(raw.aliases?{aliases:str(raw.aliases,'别名',4000)}:{}),
    ...(raw.loadRule?{loadRule:member(raw.loadRule,['auto','always','keyword','location'],'激活规则')}:{}),
    ...(raw.activation?{activation:safeReferenceActivation(raw.activation)}:{}),
    ...(raw.canvasOrigin?{canvasOrigin:canvasOrigins(raw.canvasOrigin)}:{}),
    ...(raw.citation?{citation:chapterCitation(raw.citation)}:{})}
}
function chapterCitation(c){
  if(!isRecord(c)||!Number.isSafeInteger(c.start)||!Number.isSafeInteger(c.end)||c.start<0||c.end<=c.start||
    typeof c.quote!=='string'||c.quote.length!==c.end-c.start||c.quote.length>12000)stop('章节引文区间无效。')
  return {bookId:key(c.bookId),chapterId:key(c.chapterId),revision:key(c.revision),digest:key(c.digest),start:c.start,end:c.end,quote:c.quote}
}
function designSkill(raw){
  if(!isRecord(raw)||typeof raw.enabled!=='boolean'||!Number.isSafeInteger(raw.version)||raw.version<1)stop('世界专精 Skill 的状态或版本无效。')
  return {id:key(raw.id),title:str(raw.title,'专精 Skill 名称',200,true).trim(),instructions:str(raw.instructions,'有效指引',30000,true),version:raw.version,enabled:raw.enabled,
    ...Object.fromEntries(['source','license','versionNotes','installNotes'].filter(k=>raw[k]).map(k=>[k,str(raw[k],'管理说明',4000)]))}
}
function relationProposal(raw){
  const r=raw.relation
  if(!isRecord(r)||!r.label?.trim()||r.from===r.to)stop('请选择两个不同条目并写明关系。')
  return {id:key(raw.id),...(raw.edgeId?{edgeId:key(raw.edgeId)}:{}),...(raw.endpointCards?{endpointCards:{from:key(raw.endpointCards.from),to:key(raw.endpointCards.to)}}:{}),relation:{from:key(r.from),to:key(r.to),label:str(r.label,'关系',200,true),quote:str(r.quote,'依据原文',12000,true),source:key(r.source),digest:key(r.digest),
      ...(r.start!=null?{start:stamp(r.start)}:{}),...(r.sourceTitle?{sourceTitle:str(r.sourceTitle,'依据条目名称',300,true)}:{}),...(r.sourceRevision?{sourceRevision:key(r.sourceRevision)}:{})},
    status:member(raw.status,['pending','approved','rejected'],'关系提案状态'),createdAt:stamp(raw.createdAt)}
}
function topic(raw,entries){
  if(!isRecord(raw))stop('构思议题格式无效。')
  const entryIds=[...new Set(items(raw.entryIds??[],'关联条目').map(key))]
  if(entryIds.some(id=>!entries.has(id)))stop('议题关联的条目不在当前项目内。')
  return {id:key(raw.id),title:str(raw.title,'议题名称',300,true).trim(),question:str(raw.question,'设计问题'),
    constraints:str(raw.constraints,'作者约束'),options:str(raw.options,'候选方案'),decisions:str(raw.decisions,'构思决定'),
    rejected:str(raw.rejected,'否决方向'),openQuestions:str(raw.openQuestions,'未决问题'),entryIds}
}
function canvas(raw,entries,project){
  if(!isRecord(raw))stop('请提供完整的世界项目画布。')
  let graph
  try{graph=normalizeCanvas(raw)}catch(cause){stop(cause.message)}
  const secondary=new Map(worldStudioSources(project).map(s=>[s.type+':'+s.id,s]))
  for(const node of graph.nodes){
    if(!node.source)continue
    const linked=node.source.type==='world'?entries.get(node.source.id):secondary.get(node.source.type+':'+node.source.id)
    if(!linked)stop('画布来源必须引用本项目中的条目、议题、专精 Skill 或条目提案。')
    node.title=node.displayTitle||linked.title
  }
  return graph
}
function importedProposal(raw,entries,topics){
  if(!isRecord(raw))stop('待审提案格式无效。')
  const targetId=raw.targetId?key(raw.targetId):'',topicId=raw.topicId?key(raw.topicId):''
  const before=raw.before==null?null:entry(raw.before),next=entry(raw.entry)
  if(targetId&&(!entries.has(targetId)||!before||targetId!==before.id||next.id!==targetId)||
    !targetId&&before||topicId&&!topics.has(topicId))stop('待审提案包含失效引用。')
  return {id:key(raw.id),targetId,topicId,entry:next,reason:str(raw.reason,'提案理由',20000,true),before,
    status:member(raw.status,['pending','approved','rejected'],'提案状态'),createdAt:stamp(raw.createdAt),
    ...(raw.original?{original:{entry:entry(raw.original.entry),reason:str(raw.original.reason,'原提案理由',20000,true),topicId:raw.original.topicId?key(raw.original.topicId):''}}:{})}
}
function extractionInfo(raw){
  const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)?v:stop('世界书提取记录的摘要无效。')
  const rows=unique(items(raw.rows,'提取进度').map(r=>({id:str(r.id,'来源条目编号',240,true),sourceHash:hash(r.sourceHash),baseHash:hash(r.baseHash),outputIds:items(r.outputIds,'已生成条目').map(key)})))
  const batches=unique(items(raw.batches??[],'提取批次').map(r=>({id:key(r.id),hash:hash(r.hash),count:stamp(r.count)})))
  return {bookId:key(raw.bookId),rows,batches}
}
function documentFrom(raw){
  if(!isRecord(raw))stop('独立世界观数据无效。')
  const title=str(raw.title,'项目名称',240,true).trim()
  const entries=unique(items(raw.entries,'条目').map(entry)),byId=new Map(entries.map(e=>[e.id,e]))
  const topics=unique(items(raw.topics,'议题').map(t=>topic(t,byId))),topicIds=new Set(topics.map(t=>t.id))
  const proposals=unique(items(raw.proposals,'提案').map(p=>importedProposal(p,byId,topicIds)))
  const relations=unique(items(raw.relationProposals??[],'关系提案').map(relationProposal))
  const skills=unique(items(raw.designSkills??[],'世界专精 Skill').map(designSkill))
  if(relations.some(({relation:r})=>![r.from,r.to,r.source].every(id=>byId.has(id))))stop('关系提案引用缺失的条目。')
  return {title,entries,topics,proposals,canvas:canvas(raw.canvas,byId,{topics,proposals,designSkills:skills}),...(relations.length?{relationProposals:relations}:{}),
    ...(skills.length?{designSkills:skills}:{}),...(raw.extraction?{extraction:extractionInfo(raw.extraction)}:{}),
    ...(raw.derivedFrom?{derivedFrom:{id:key(raw.derivedFrom.id),versionId:key(raw.derivedFrom.versionId),title:str(raw.derivedFrom.title,'分支来源',500,true)}}:{}),
    ...(raw.sourceArchive?{sourceArchive:{bookId:key(raw.sourceArchive.bookId),digest:key(raw.sourceArchive.digest),files:raw.sourceArchive.files}}:{})}
}
function upsert(rows,item){
  const i=rows.findIndex(row=>row.id===item.id)
  if(i<0)rows.push(item);else rows[i]=item
}
const fields=project=>({title:project.title,entries:project.entries,topics:project.topics,proposals:project.proposals,canvas:project.canvas,
  ...(project.designSkills?.length?{designSkills:project.designSkills}:{}),
  ...(project.extraction?{extraction:project.extraction}:{}),
  ...(project.relationProposals?{relationProposals:project.relationProposals}:{}),...(project.sourceArchive?{sourceArchive:project.sourceArchive}:{}),...(project.derivedFrom?{derivedFrom:project.derivedFrom}:{})})
const header=project=>({id:project.id,title:project.title,revision:project.revision,updatedAt:project.updatedAt})
function stored(raw){
  const content=JSON.stringify(raw)
  if(length(content)>maxProjectBytes)stop('单个独立世界观的资料超过 8 MB，请拆分项目。',413)
  return content
}
function empty(title){return documentFrom({title,entries:[],topics:[],proposals:[],canvas:emptyCanvas()})}
function joinedParts(rows){
  if(!rows.length||rows.some((row,i)=>row.part!==i||typeof row.body!=='string'))stop('该版本的完整资料暂不可用。',503)
  return rows.map(row=>row.body).join('')
}
function parseContent(parts){
  const rows=parts.filter(p=>!p.provenance),metadata=parts.filter(p=>p.provenance)
  try{
    const project=JSON.parse(joinedParts(rows))
    if(rows[0].bindings){
      const sources=new Map(worldStudioSources(project).map(s=>[s.type+':'+s.id,s]))
      const bindings=new Map(JSON.parse(rows[0].bindings))
      for(const node of project.canvas.nodes){
        const ref=bindings.get(node.id),origin=ref&&sources.get(ref.type+':'+ref.id)
        if(!node.source&&origin){node.source=ref;node.title=node.displayTitle||origin.title}
      }
    }
    if(metadata.length)restoreWorldProvenance(project,JSON.parse(joinedParts(metadata)))
    return project
  }catch{stop('无法读取完整的世界观版本。',503)}
}
const readBindings='p.provenance,CASE WHEN p.provenance=0 AND p.part=0 THEN (SELECT bindings FROM world_canvas_sources WHERE user_id=p.user_id AND project_id=p.project_id AND content_revision=p.content_revision) END AS bindings'
const listVersions=async(db,user,id)=>(await db.prepare('SELECT id,title,created_at AS createdAt,revision,recovery FROM world_all_versions WHERE user_id=? AND project_id=? ORDER BY created_at DESC,id DESC').bind(user,id).all()).results
async function head(db,user,id){
  const row=await db.prepare('SELECT id,title,revision,content_revision AS pointer,updated_at AS updatedAt FROM world_projects WHERE user_id=? AND id=?').bind(user,id).first()
  if(!row)stop('找不到这个独立世界观项目。',404)
  return row
}
async function versionAt(db,user,id,vid){
  const row=await db.prepare('SELECT id,title,revision,content_revision AS pointer,created_at AS createdAt FROM world_all_versions WHERE user_id=? AND project_id=? AND id=?')
    .bind(user,id,key(vid)).first()
  if(!row)stop('未找到指定的世界观留档。',404)
  return row
}
async function loadContent(db,user,id,pointer){
  const {results}=await db.prepare('SELECT part,body,'+readBindings+' FROM world_document_parts p WHERE user_id=? AND project_id=? AND content_revision=? ORDER BY provenance,part')
    .bind(user,id,pointer).all()
  return parseContent(results)
}
async function view(db,user,id,versionId){
  key(id)
  // Join head, content, and parts in one read. Concurrent edits may collect
  // their previous unsnapshotted content as soon as they commit.
  const stmt=versionId
    ? db.prepare('SELECT h.revision,h.created_at AS updatedAt,p.part,p.body,'+readBindings+' FROM world_all_versions h JOIN world_document_parts p ON p.user_id=h.user_id AND p.project_id=h.project_id AND p.content_revision=h.content_revision WHERE h.user_id=? AND h.project_id=? AND h.id=? ORDER BY p.provenance,p.part').bind(user,id,key(versionId))
    : db.prepare('SELECT h.revision,h.updated_at AS updatedAt,p.part,p.body,'+readBindings+' FROM world_projects h JOIN world_document_parts p ON p.user_id=h.user_id AND p.project_id=h.id AND p.content_revision=h.content_revision WHERE h.user_id=? AND h.id=? ORDER BY p.provenance,p.part').bind(user,id)
  const {results}=await stmt.all()
  if(!results.length)stop('找不到这个独立世界观项目或指定的留档。',404)
  const data=parseContent(results),h=results[0]
  return {project:{id,revision:h.revision,updatedAt:h.updatedAt,...data},versions:await listVersions(db,user,id)}
}
const guard='EXISTS (SELECT 1 FROM world_projects WHERE user_id=? AND id=? AND revision=?)'
function partStatements(db,user,id,revision,pointer,raw){
  const ops=[]
  // Store versioned bindings separately so older clients can edit ordinary
  // cards without losing provenance.
  const project=JSON.parse(raw),bindings=[]
  const provenance=separateWorldProvenance(project)
  for(const n of project.canvas.nodes)if(n.source&&n.source.type!=='world'){
    bindings.push([n.id,n.source]);n.source=null
  }
  if(bindings.length){
    ops.push(db.prepare('INSERT INTO world_canvas_sources(user_id,project_id,content_revision,bindings) SELECT ?,?,?,? WHERE '+guard+' ON CONFLICT(user_id,project_id,content_revision) DO UPDATE SET bindings=excluded.bindings').bind(user,id,pointer,JSON.stringify(bindings),user,id,revision))
  }else ops.push(db.prepare('DELETE FROM world_canvas_sources WHERE user_id=? AND project_id=? AND content_revision=? AND '+guard).bind(user,id,pointer,user,id,revision))
  ops.push(db.prepare('DELETE FROM world_provenance_parts WHERE user_id=? AND project_id=? AND content_revision=? AND '+guard).bind(user,id,pointer,user,id,revision))
  for(const [table,body] of [['world_project_parts',bindings.length||provenance?JSON.stringify(project):raw],['world_provenance_parts',provenance]]){
    let n=0,start=0
    while(start<body.length){
      let end=Math.min(start+partSize,body.length)
      if(body.charCodeAt(end-1)>=0xd800&&body.charCodeAt(end-1)<=0xdbff)end--
      ops.push(db.prepare('INSERT INTO '+table+'(user_id,project_id,content_revision,part,body) SELECT ?,?,?,?,? WHERE '+guard)
        .bind(user,id,pointer,n++,body.slice(start,end),user,id,revision))
      start=end
    }
  }
  return ops
}
function addVersion(db,user,id,next,v,recovery=false){
  const table=recovery?'world_restore_saves':'world_project_versions'
  return db.prepare('INSERT INTO '+table+'(user_id,project_id,id,title,created_at,revision,content_revision) SELECT ?,?,?,?,?,?,? WHERE '+guard)
    .bind(user,id,v.id,v.title,v.createdAt,v.revision,v.pointer,user,id,next)
}
async function pinned(db,user,id){
  const {results}=await db.prepare('SELECT p.content_revision AS pointer,SUM(length(CAST(p.body AS BLOB))) AS bytes FROM world_document_parts p WHERE p.user_id=? AND p.project_id=? AND EXISTS (SELECT 1 FROM world_all_versions v WHERE v.user_id=p.user_id AND v.project_id=p.project_id AND v.content_revision=p.content_revision) GROUP BY p.content_revision')
    .bind(user,id).all()
  return new Map(results.map(r=>[r.pointer,r.bytes]))
}
function capacity(bytes,count,limit=128){
  if(bytes>30_000_000||count>limit)stop('留档容量已满。可在「版本」中导出项目，再选中不再使用的快照清理。',413)
}
async function commit(db,user,h,data,change={}){
  const next=uuid(),id=h.id,updatedAt=Date.now()
  const write=change.pointer===undefined
  const pointer=write?next:change.pointer
  const raw=write?stored(data):null
  const {removeVersion}=change
  let snapshot=change.snapshot,recovery=false
  if(!removeVersion){
    const held=await pinned(db,user,id)
    const before=(await listVersions(db,user,id)).length
    if(change.restoring&&before>=128&&held.has(h.pointer))snapshot=''
    if(snapshot&&!held.has(h.pointer))held.set(h.pointer,change.previousBytes)
    if(!held.has(pointer))held.set(pointer,write?length(raw):change.previousBytes)
    const count=before+Number(!!snapshot)
    capacity([...held.values()].reduce((sum,n)=>sum+n,0),count,change.restoring||!snapshot?129:128)
    recovery=!!snapshot&&count===129
  }
  const device=change.device
  const deviceGuard=device?" AND EXISTS (SELECT 1 FROM world_design_jobs j JOIN executor_hosts h ON h.user_id=j.user_id AND h.id=j.device_id WHERE j.user_id=? AND j.id=? AND j.project_id=? AND j.access_route='subscription_agents' AND j.device_id=? AND j.lease=? AND j.run_phase='running' AND j.lease_until>? AND h.revoked_at IS NULL AND h.valid_until>?)":''
  const deletionGuard=removeVersion?' AND (SELECT revision FROM writing_library WHERE user_id=?) IS ? AND NOT EXISTS (SELECT 1 FROM world_reference_grants WHERE owner=? AND project_id=? AND version_id=? AND revoked=0)':''
  const ops=[db.prepare('UPDATE world_projects SET title=?,revision=?,content_revision=?,updated_at=?,extraction_book=? WHERE user_id=? AND id=? AND revision=?'+deviceGuard+deletionGuard)
    .bind(data.title,next,pointer,updatedAt,extractionBook(data),user,id,h.revision,...(device?[user,device.jobId,id,device.deviceId,device.lease,updatedAt,updatedAt]:[]),...(removeVersion?[user,change.libraryRevision,user,id,removeVersion]:[]))]
  if(write)ops.push(...partStatements(db,user,id,next,pointer,raw))
  if(device)ops.push(db.prepare("UPDATE world_design_jobs SET run_phase='submitted',submission_hash=?,proposal_id=id,run_receipt=?,run_error=NULL WHERE user_id=? AND id=? AND "+guard)
    .bind(device.hash,device.receipt,user,device.jobId,user,id,next))
  if(snapshot)ops.push(addVersion(db,user,id,next,{id:uuid(),title:snapshot,createdAt:Date.now(),revision:h.revision,pointer:h.pointer},recovery))
  if(removeVersion)for(const table of ['world_restore_saves','world_project_versions'])ops.push(db.prepare('DELETE FROM '+table+' WHERE user_id=? AND project_id=? AND id=? AND '+guard)
    .bind(user,id,removeVersion,user,id,next))
  // Only collect unpinned content after winning the compare-and-swap.
  ops.push(db.prepare('DELETE FROM world_project_parts WHERE user_id=? AND project_id=? AND content_revision<>? AND '+guard+' AND NOT EXISTS (SELECT 1 FROM world_all_versions v WHERE v.user_id=world_project_parts.user_id AND v.project_id=world_project_parts.project_id AND v.content_revision=world_project_parts.content_revision)')
    .bind(user,id,pointer,user,id,next))
  const changes=await db.batch(ops)
  if(!changes[0].meta.changes)conflict()
  return {project:{id,revision:next,updatedAt,...data},versions:await listVersions(db,user,id)}
}
async function create(db,user,data,suppliedId,history=[]){
  const id=suppliedId?key(suppliedId):uuid(),revision=uuid(),at=Date.now()
  const raw=stored(data),rawPointers=new Map([[raw,revision]]),objectPointers=new Map([[data,revision]])
  const ops=[db.prepare('INSERT INTO world_projects(user_id,id,title,revision,content_revision,updated_at,extraction_book) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,id) DO NOTHING')
    .bind(user,id,data.title,revision,revision,at,extractionBook(data)),...partStatements(db,user,id,revision,revision,raw)]
  // Import creates an independent project and preserves stable object IDs
  // inside it. Equivalent saved documents can share immutable parts.
  const rescueId=history.length===129?(history.find(v=>v.recovery)?.id||history[history.length-1].id):null
  for(const version of history){
    let pointer=objectPointers.get(version.document)
    if(!pointer){
      const body=stored(version.document)
      pointer=rawPointers.get(body)
      if(!pointer){pointer=uuid();rawPointers.set(body,pointer);ops.push(...partStatements(db,user,id,revision,pointer,body))}
      objectPointers.set(version.document,pointer)
    }
    ops.push(addVersion(db,user,id,revision,{id:version.id,title:version.title,createdAt:version.createdAt,revision:version.revision,pointer},version.id===rescueId))
  }
  capacity([...rawPointers.keys()].reduce((n,s)=>n+length(s),0),history.length,129)
  const changes=await db.batch(ops)
  if(!changes[0].meta.changes)stop('该创建操作已经执行或编号已存在，请刷新列表。',409)
  return {project:{id,revision,updatedAt:at,...data},versions:await listVersions(db,user,id)}
}
async function portable(db,user,id){
  const h=await head(db,user,key(id))
  const {results}=await db.prepare('SELECT id,title,created_at AS createdAt,revision,content_revision AS documentId,recovery FROM world_all_versions WHERE user_id=? AND project_id=? ORDER BY created_at,id')
    .bind(user,id).all()
  const ids=new Set([h.pointer,...results.map(r=>r.documentId)])
  // Bound each D1 result independently, and stay below the invocation query
  // limit even with all 128 historical versions pointing at different data.
  const {results:sizes}=await db.prepare('SELECT content_revision AS pointer,SUM(length(CAST(body AS BLOB))) AS bytes FROM world_document_parts WHERE user_id=? AND project_id=? GROUP BY content_revision').bind(user,id).all()
  const batches=[]
  let group=[],bytes=0
  for(const size of sizes.filter(r=>ids.has(r.pointer))){
    if(group.length&&(bytes+size.bytes>maxProjectBytes||group.length>=90)){batches.push(group);group=[];bytes=0}
    group.push(size.pointer);bytes+=size.bytes
  }
  if(group.length)batches.push(group)
  const documents=[]
  for(const pointers of batches){
    const placeholders=pointers.map(()=>'?').join(',')
    const {results:parts}=await db.prepare('SELECT content_revision AS pointer,part,body,'+readBindings+' FROM world_document_parts p WHERE user_id=? AND project_id=? AND content_revision IN ('+placeholders+') ORDER BY content_revision,provenance,part')
      .bind(user,id,...pointers).all()
    const groups=new Map()
    for(const part of parts){
      if(!groups.has(part.pointer))groups.set(part.pointer,[])
      groups.get(part.pointer).push(part)
    }
    for(const [pointer,rows] of groups)documents.push({id:pointer,document:parseContent(rows)})
  }
  if((await head(db,user,id)).revision!==h.revision)conflict()
  if(documents.length!==ids.size)stop('备份缺少部分资料，请保留现状后重试。',503)
  return {format:'bailong-world-project',version:1,current:h.pointer,documents,versions:results}
}
function unpack(backup){
  if(!isRecord(backup)||backup.format!=='bailong-world-project'||backup.version!==1)stop('请选择独立世界项目导出的 JSON 备份。')
  const docs=new Map(unique(items(backup.documents,'备份文档').map(row=>({id:key(row?.id),data:documentFrom(row?.document)}))).map(r=>[r.id,r.data]))
  const data=docs.get(key(backup.current))
  if(!data)stop('备份缺少当前项目资料。')
  const history=unique(items(backup.versions,'版本记录').map(v=>{
    const document=docs.get(key(v?.documentId))
    if(!document)stop('备份缺少留档对应的资料。')
    return {id:key(v.id),title:str(v.title,'留档名称',240,true),createdAt:stamp(v.createdAt),revision:key(v.revision),document,recovery:v.recovery===1}
  }))
  if(new Set([backup.current,...backup.versions.map(v=>v.documentId)]).size!==docs.size)stop('备份含无归属的版本内容。')
  return {data,history}
}
export {view as readWorldProjectView}
export const extractionBook=data=>data.derivedFrom?null:data.extraction?.bookId||data.sourceArchive?.bookId||null
export {entry as normalizeExtractedEntry}
export async function appendExtractionBatch(db,user,id,expected,entries,extraction,archive){
  const {project}=await view(db,user,id),h=await head(db,user,id)
  if(h.revision!==expected||project.revision!==expected)conflict()
  if(extractionBook(project)!==extraction.bookId)stop('这不是此书已提取的世界项目。',409)
  const before=fields(project),ids=new Set(project.entries.map(e=>e.id))
  if(entries.some(e=>ids.has(e.id)))stop('目标条目已存在，请重新核对提取范围。',409)
  const next={...before,entries:[...project.entries,...entries],extraction:extractionInfo(extraction),...(archive?{sourceArchive:archive}:{})}
  return commit(db,user,h,next,{snapshot:'追加提取前',previousBytes:length(JSON.stringify(before))})
}
export async function createExtractedWorld(db,user,id,data){
  return create(db,user,documentFrom(data),id)
}

function proposed(raw,id,before){
  if(!isRecord(raw.entry))stop('请提供拟议条目。')
  const targetId=raw.targetId?key(raw.targetId):'',topicId=raw.topicId?key(raw.topicId):''
  if(targetId&&raw.entry.id&&raw.entry.id!==targetId)stop('拟修改条目的编号与目标不一致。')
  const next=entry({...before,status:before?.status??'confirmed',...raw.entry,id:targetId||raw.entry.id||id})
  return {id,targetId,topicId,entry:next,reason:str(raw.reason,'提案理由',20000,true),before}
}
function proposalFingerprint(p){return JSON.stringify([p.targetId,p.topicId,p.entry,p.reason])}
function duplicate(project,raw,id){
  const saved=project.proposals.find(p=>p.id===id)
  if(!saved)return false
  if(proposalFingerprint(saved.original?{...saved,...saved.original}:saved)!==proposalFingerprint(proposed(raw,id,saved.before)))stop('这个请求编号已被另一项提案使用。',409)
  return true
}
function submit(data,raw,id,entries){
  const before=raw.targetId?entries.get(key(raw.targetId)):null
  if(raw.targetId&&!before)stop('找不到要修改的条目。',404)
  const p=proposed(raw,id,before)
  if(!p.targetId&&entries.has(p.entry.id))stop('新增条目的编号已存在。',409)
  if(p.topicId&&!data.topics.some(t=>t.id===p.topicId))stop('关联议题不存在。',404)
  data.proposals.push({...p,status:'pending',createdAt:Date.now()})
}
function decide(data,op,entries){
  const p=data.proposals.find(p=>p.id===key(op.proposalId))
  if(!p)stop('找不到这份提案。',404)
  if(p.status!=='pending')stop('这份提案已经处理过了。',409)
  member(op.decision,['approve','reject'],'审核操作')
  if(op.decision==='reject'){p.status='rejected';return}
  const current=entries.get(p.entry.id)??null
  if(JSON.stringify(current)!==JSON.stringify(p.before))stop('条目原文已经改变。请根据当前原文重新提案，修改尚未写入。',409)
  upsert(data.entries,p.entry)
  p.status='approved'
}
async function editProject(db,user,op,device,legacyCanvas=false,legacyTitles=false){
  const id=key(op.projectId),expected=key(op.ifRevision)
  const {project,...rest}=await view(db,user,id)
  const proposal=op.action==='propose'?op.proposal:null
  if(op.action==='propose'&&!isRecord(proposal))stop('提案格式无效。')
  const proposalId=proposal?key(proposal.proposalId??proposal.id??uuid()):''
  if(proposal&&duplicate(project,proposal,proposalId))return {project,...rest}
  if(project.revision!==expected)conflict()
  const h=await head(db,user,id)
  if(h.revision!==expected)conflict()
  const data=fields(project),entries=new Map(data.entries.map(e=>[e.id,e]))
  switch(op.action){
    case 'saveDesignSkill':{
      const raw=op.skill,id=key(raw?.id??uuid()),rows=data.designSkills??=[],prior=rows.find(r=>r.id===id)
      const next=designSkill({...prior,...raw,id,enabled:raw?.enabled??prior?.enabled??true,version:prior?.version||1})
      if(prior&&JSON.stringify(next)===JSON.stringify(prior))return {project,...rest}
      if(prior)next.version++
      upsert(rows,next);data.designSkills=rows;break
    }
    case 'proposeRelation': {
      const r=op.relation||{}, src=entries.get(r.source)
      if(!src||!entries.has(r.from)||!entries.has(r.to)||typeof r.quote!=='string'||!src.body.includes(r.quote))stop('关系端点或原文依据已改变。',409)
      const at=src.body.indexOf(r.quote),start=r.start??at
      if(!Number.isSafeInteger(start)||start<0||src.body.slice(start,start+r.quote.length)!==r.quote)stop('原句位置无效，请重新核对。',409)
      if(r.start==null&&at!==src.body.lastIndexOf(r.quote))stop('原句出现多次，请提供准确的起始字符位置。',409)
      const row=relationProposal({id:op.proposalId||uuid(),status:'pending',createdAt:Date.now(),relation:{...r,start,sourceTitle:src.title,sourceRevision:expected,digest:await sourceHash(src.body)}})
      data.relationProposals??=[]
      if(data.relationProposals.some(p=>p.id===row.id))stop('关系提案编号已使用。',409)
      data.relationProposals.push(row)
      break
    }
    case 'decideRelation': {
      const row=data.relationProposals?.find(p=>p.id===op.proposalId)
      if(!row||row.status!=='pending')stop('这份关系提案已改变，请刷新。',409)
      if(op.decision==='reject'){row.status='rejected';break}
      member(op.decision,['approve'],'审核决定')
      const r=row.relation,src=entries.get(r.source)
      if(!src||await sourceHash(src.body)!==r.digest)stop('关系依据版本已改变，请重新核对原文。',409)
      const adapter={id,project:{title:data.title},records:{world:data.entries,skills:[],plots:[],characters:[]},chapters:[],canvas:data.canvas}
      const nodes=[r.from,r.to].map((srcId,i)=>{
        const matches=adapter.canvas.nodes.filter(n=>n.source?.type==='world'&&n.source.id===srcId)
        const chosen=op.endpoints?.[i?'to':'from']
        if(chosen&&!matches.some(n=>n.id===chosen))stop('选择的端点已变动，请重新核对分支。',409)
        if(!chosen&&matches.length>1)stop('同一条目有多个画布位置，请先选择要连线的分支。',409)
        return chosen||matches[0]?.id||applyCanvas(adapter,[{op:'upsert_node',source:{type:'world',id:srcId},x:48+250*i,y:48}]).ids[0]
      })
      row.edgeId=applyCanvas(adapter,[{op:'upsert_edge',from:nodes[0],to:nodes[1],direction:'forward',label:r.label,body:r.quote,status:'confirmed'}]).ids[0]
      row.endpointCards={from:nodes[0],to:nodes[1]}
      data.canvas=adapter.canvas;row.status='approved'
      break
    }
    case 'saveEntry': {
      const raw=op.entry,target=key(raw?.id??uuid())
      upsert(data.entries,entry({...entries.get(target),...raw,id:target}))
      break
    }
    case 'saveTopic': {
      const raw=op.topic,target=key(raw?.id??uuid())
      upsert(data.topics,topic({...data.topics.find(t=>t.id===target),...raw,id:target},entries))
      break
    }
    case 'saveCanvas': {
      if(legacyCanvas&&Array.isArray(op.canvas?.nodes)){
        const linked=new Map(data.canvas.nodes.filter(n=>n.source&&n.source.type!=='world').map(n=>[n.id,n.source]))
        for(const n of op.canvas.nodes)if(n&&!n.source&&linked.has(n.id))n.source=linked.get(n.id)
      }
      if(legacyTitles&&Array.isArray(op.canvas?.nodes)){
        const named=new Map(data.canvas.nodes.filter(n=>n.displayTitle).map(n=>[n.id,n]))
        for(const n of op.canvas.nodes){
          const saved=named.get(n?.id)
          if(saved&&n.source&&n.displayTitle===undefined&&saved.source?.type===n.source.type&&saved.source.id===n.source.id)n.displayTitle=saved.displayTitle
        }
      }
      data.canvas=canvas(op.canvas,entries,data);break
    }
    case 'propose':
      if(op.canvas&&proposal.entry?.canvasOrigin)data.canvas=canvas(op.canvas,entries,data)
      submit(data,proposal,proposalId,entries);break
    case 'editProposal': {
      const row=data.proposals.find(v=>v.id===key(op.proposalId))
      if(!row||row.status!=='pending')stop('仅可编辑当前待审候选。',409)
      const topicId=op.topicId?key(op.topicId):''
      if(topicId&&!data.topics.some(t=>t.id===topicId))stop('关联议题不存在。',404)
      row.original??={entry:row.entry,reason:row.reason,topicId:row.topicId}
      row.entry=entry({...row.entry,...op.entry,id:row.entry.id,citation:row.entry.citation})
      row.reason=str(op.reason,'提案理由',20000,true)
      row.topicId=topicId
      break
    }
    case 'decide': decide(data,op,entries);break
    case 'snapshot': return commit(db,user,h,data,{pointer:h.pointer,previousBytes:length(JSON.stringify(data)),snapshot:str(op.title,'版本名称',240,true).trim()})
    case 'restore': {
      const v=await versionAt(db,user,id,op.versionId)
      const restored=await loadContent(db,user,id,v.pointer)
      return commit(db,user,h,restored,{restoring:true,pointer:v.pointer,previousBytes:length(JSON.stringify(data)),snapshot:('恢复前 · '+v.title).slice(0,240)})
    }
    case 'deleteVersion': {
      const v=await versionAt(db,user,id,op.versionId)
      const lib=await readLibrary(db,user)
      const active=await db.prepare('SELECT 1 AS n FROM world_reference_grants WHERE owner=? AND project_id=? AND version_id=? AND revoked=0 LIMIT 1').bind(user,id,v.id).first()
      function hasPin(value){
        if(!value||typeof value!=='object')return false
        const ref=value.worldReference
        return !!(ref&&!ref.grantId&&ref.projectId===id&&ref.versionId===v.id)||Object.values(value).some(hasPin)
      }
      if(active||hasPin(lib.document))stop('这份快照仍有小说、归档或共享引用。请先调整引用，再清理留档。',409)
      return commit(db,user,h,data,{pointer:h.pointer,removeVersion:v.id,libraryRevision:lib.revision})
    }
    default: stop('未知的世界观项目操作。')
  }
  if(['saveEntry','saveTopic','saveDesignSkill','editProposal','decide'].includes(op.action))data.canvas=canvas(data.canvas,new Map(data.entries.map(e=>[e.id,e])),data)
  return commit(db,user,h,data,device?{device}:{})
}
async function sourceHash(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))),b=>b.toString(16).padStart(2,'0')).join('')}
export {editProject as editIndependentWorld}
function end(start,count,total){return start+count<total?start+count:null}
async function list(db,user,offset=0,limit=100){
  const total=(await db.prepare('SELECT count(*) AS n FROM world_projects WHERE user_id=?').bind(user).first()).n
  const {results}=await db.prepare('SELECT id,title,revision,updated_at AS updatedAt FROM world_projects WHERE user_id=? ORDER BY updated_at DESC,id LIMIT ? OFFSET ?')
    .bind(user,limit,offset).all()
  return {projects:results,offset,total,nextOffset:end(offset,results.length,total)}
}
function sliceText(source,offset,limit){
  // Offsets count UTF-16 code units, the same convention as browser textarea.
  let finish=Math.min(source.length,offset+limit)
  if(finish<source.length&&finish>offset&&source.charCodeAt(finish-1)>=0xd800&&source.charCodeAt(finish-1)<=0xdbff)finish++
  return {text:source.slice(offset,finish),offset,total:source.length,nextOffset:finish<source.length?finish:null}
}
const entryBrief=({id,title,category,status,nature})=>({id,title,category,status,nature})
function paged(rows,offset,limit){
  const items=rows.slice(offset,offset+limit)
  return {items,offset,total:rows.length,nextOffset:end(offset,items.length,rows.length)}
}
function readScope(project,versions,args){
  const scope=args.scope??'summary',offset=args.offset??0,limit=args.limit??(args.itemId?8000:50)
  const entries=args.confirmedOnly===false?project.entries:project.entries.filter(e=>e.status==='confirmed')
  const base={projectId:project.id,revision:project.revision,scope}
  if(args.revision&&key(args.revision)!==project.revision)conflict()
  if(offset>0&&!args.revision)stop('续读时请携带上一页的 revision。')
  if(scope==='search')return {...base,...searchWorldProject(project,versions,args.query,{offset,limit:Math.min(limit,100),confirmedOnly:args.confirmedOnly!==false})}
  if(scope==='locations'){
    const type=args.sourceType??'world',id=key(args.itemId)
    if(!Object.hasOwn(worldSourceKinds,type))stop('未知的资料类型。')
    const item=type==='world'?entries.find(e=>e.id===id):worldStudioSources(project).find(s=>s.type===type&&s.id===id)
    if(!item)stop('在该项目读取范围内未找到指定资料。',404)
    const positions=worldLocations(project,type,id)
    const rows=Object.entries(positions).flatMap(([kind,list])=>list.map(x=>({kind,...x})))
    return {...base,sourceType:type,itemId:id,...paged(rows,offset,Math.min(limit,100))}
  }
  if(scope==='summary')return {...base,...header(project),entryCount:entries.length,topicCount:project.topics.length,
    pendingProposalCount:project.proposals.filter(p=>p.status==='pending').length,pendingRelationCount:(project.relationProposals||[]).filter(p=>p.status==='pending').length,versionCount:versions.length,
    nodeCount:project.canvas.nodes.length,edgeCount:project.canvas.edges.length}
  const collections={entries,topics:project.topics,skills:project.designSkills||[],proposals:project.proposals,relations:(project.relationProposals||[]).map(r=>({...r,edgeState:worldRelationEdge(project,r).state})),versions}
  if(scope==='canvas')collections.canvas=[...project.canvas.nodes.map(x=>({...x,kind:'node'})),...project.canvas.edges.map(x=>({...x,kind:'edge'}))]
  const rows=collections[scope]
  if(args.itemId){
    const found=rows.find(row=>row.id===key(args.itemId))
    if(!found)stop('在该项目读取范围内未找到指定资料。',404)
    if(scope==='entries'){
      const {body,...metadata}=found
      return {...base,entry:metadata,...sliceText(body,offset,limit)}
    }
    return {...base,itemId:found.id,...sliceText(JSON.stringify(found),offset,limit)}
  }
  const page=paged(rows,offset,Math.min(limit,100))
  const brief={entries:entryBrief,topics:({id,title})=>({id,title}),skills:({id,title,version,enabled})=>({id,title,version,enabled}),proposals:({id,targetId,topicId,entry,status})=>({id,targetId,topicId,title:entry.title,status}),
    relations:({id,status,relation:r,edgeState})=>({id,status,from:r.from,to:r.to,source:r.source,label:r.label,edgeState}),versions:v=>v,canvas:({id,kind,title,source,from,to,label})=>({id,kind,title,source,from,to,label})}[scope]
  return {...base,...page,items:page.items.map(brief)}
}
function auth(db,user){
  if(typeof user!=='string'||!user.trim())stop('请先登录白龙书屋。',401)
  if(!db?.prepare||!db.batch)stop('当前无法连接独立世界项目存储。',503)
}
export async function runWorldProjectTool(name,args,db,user,device){
  auth(db,user)
  const def=worldProjectTools.find(t=>t.name===name)
  if(!def||!valid(args,def.inputSchema))stop('请按世界观工具说明提供参数。')
  if(name==='propose_world_relation'){
    const data=await editProject(db,user,{action:'proposeRelation',projectId:args.projectId,ifRevision:args.ifRevision,relation:args})
    return {projectId:args.projectId,revision:data.project.revision,proposalId:data.project.relationProposals.at(-1).id,status:'pending'}
  }
  if(name==='list_world_projects')return list(db,user,args.offset,Math.min(args.limit??50,100))
  if(name==='read_world_project'){
    const {project,versions}=await view(db,user,key(args.projectId),args.versionId)
    return readScope(project,versions,args)
  }
  const proposalId=key(args.proposalId??uuid()),proposal={...args,proposalId}
  if(args.passage){
    const {bookId,chapterId,revision,start,end,quote}=args.passage
    const library=await readLibrary(db,user)
    const chapter=library.document.books.find(b=>b.id===bookId)?.chapters.find(c=>c.id===chapterId)
    if(!chapter)stop('找不到当前账号内的章节来源。',404)
    if(library.revision!==revision||!quote||end<=start||end-start!==quote.length||chapter.manuscript.slice(start,end)!==quote)stop('章节版本或原句位置已改变，请重新读取。',409)
    proposal.entry={...args.entry,citation:chapterCitation({bookId,chapterId,revision,start,end,quote,digest:await sourceHash(chapter.manuscript)})}
  }
  let result
  try{result=await editProject(db,user,{action:'propose',projectId:args.projectId,ifRevision:args.ifRevision,proposal},device)}
  catch(error){
    if(error.status!==409)throw error
    result=await view(db,user,args.projectId)
    if(!duplicate(result.project,proposal,proposalId))throw error
  }
  const p=result.project.proposals.find(row=>row.id===proposalId)
  return {projectId:result.project.id,revision:result.project.revision,proposalId,status:p.status}
}
export async function worldProjectsHttp(request,db,user,url,readJson,json,bucket){
  auth(db,user)
  const legacy=request.headers.get('X-World-Canvas-Sources')!=='1'
  const projectJSON=out=>{
    if(legacy&&out.project)for(const n of out.project.canvas.nodes)if(n.source&&n.source.type!=='world')n.source=null
    return json(out)
  }
  if(request.method==='GET'){
    const id=url.searchParams.get('id')
    if(!id){
      const offset=Number(url.searchParams.get('offset')??0),limit=Number(url.searchParams.get('limit')??100)
      if(!Number.isSafeInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>100)stop('项目列表分页参数无效。')
      return json(await list(db,user,offset,limit))
    }
    if(url.searchParams.get('export')==='1')return json(await attachProjectFiles(await portable(db,user,id),bucket,user,maxBackupBytes))
    return projectJSON(await view(db,user,id,url.searchParams.get('versionId')))
  }
  if(request.method!=='POST')stop('此接口支持 GET 和 POST。',405)
  if(request.headers.get('origin')!==url.origin)stop('请从当前书屋页面提交操作。',403)
  const op=await readJson(request,maxBackupBytes)
  if(!isRecord(op))stop('项目请求无效或超出备份容量。')
  if(op.action==='create')return projectJSON(await create(db,user,empty(op.title),op.projectId))
  if(op.action==='import'){
    const {data,history}=unpack(op.backup)
    await installProjectFiles(op.backup,bucket,user)
    return projectJSON(await create(db,user,data,op.projectId,history))
  }
  if(op.action==='tool')return json(await runWorldProjectTool(op.name,op.args,db,user))
  return projectJSON(await editProject(db,user,op,undefined,legacy,request.headers.get('X-World-Provenance')!=='1'))
}
