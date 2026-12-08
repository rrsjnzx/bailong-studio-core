import {LibraryError,readLibrary,saveLibrary} from './cloud-store.mjs'
import {worldArchiveKey as archiveKey} from './world-project-files.mjs'
import {appendExtractionBatch,createExtractedWorld,extractionBook,normalizeExtractedEntry,editIndependentWorld,readWorldProjectView,runWorldProjectTool} from './world-projects.mjs'
import {loadWorldbook,migrationBodies,migrationRegionPieces,worldbookFile} from './worldbook.mjs'
import {newRecord} from './site/model.js'
import {referenceFields} from './site/world-reference-model.js'
import {textDigest} from './site/manuscript.js'
import {storyEvidence,storyIndex} from './site/narrative-sources.js'
import {narrativeTypes} from './site/narrative-contract.js'
import {canvasMappings} from './site/book-canvas-links.js'

const fail=(message,status=400)=>{throw new LibraryError(message,status)}
const uid=()=>crypto.randomUUID()
const key=(v,label='编号')=>typeof v==='string'&&v.length>0&&v.length<=240&&!/[\u0000-\u001f]/u.test(v)?v:fail(label+'无效。')
const checked=(v,limit=10000)=>{if(!Array.isArray(v)||v.length>limit||new Set(v).size!==v.length)fail('勾选范围无效。');return v.map(id=>key(id))}
const safeText=(s,max=200)=>typeof s==='string'&&s.trim()&&s.length<=max?s.trim():fail('请填写有效文字。')
async function getBook(db,user,id){
  const library=await readLibrary(db,user)
  const book=library.document.books.find(b=>b.id===key(id,'书籍编号'))
  if(!book)fail('没有找到当前账号的这本在架作品。',404)
  return {...library,book}
}
async function grants(db,user,id){
  if(id)return (await db.prepare('SELECT id,title,version_id AS versionId,revoked,created_at AS createdAt FROM world_reference_grants WHERE owner=? AND project_id=? ORDER BY created_at DESC LIMIT 250').bind(user,id).all()).results
  return (await db.prepare('SELECT id AS grantId,project_id AS projectId,version_id AS versionId,title FROM world_reference_grants WHERE recipient=? AND revoked=0 ORDER BY created_at DESC LIMIT 250').bind(user).all()).results
}
async function grantAccess(db,user,data){
  const target=await db.prepare('SELECT owner,project_id AS projectId,version_id AS versionId FROM world_reference_grants WHERE recipient=? AND id=? AND revoked=0').bind(user,key(data.grantId)).first()
  if(!target||target.projectId!==data.projectId||data.versionId&&target.versionId!==data.versionId)fail('此共享版本未获授权或已经撤销。',403)
  return target
}
async function versions(db,user,data){
  if(data.grantId){
    const access=await grantAccess(db,user,data)
    const {versions}=await readWorldProjectView(db,access.owner,access.projectId,access.versionId)
    return versions.filter(v=>v.id===access.versionId)
  }
  return (await readWorldProjectView(db,user,key(data.projectId))).versions.filter(v=>!v.recovery)
}
async function sourceVersion(db,user,data){
  const projectId=key(data.projectId),versionId=key(data.versionId,'请先选择命名快照')
  const owner=data.grantId?(await grantAccess(db,user,data)).owner:user
  const {project,versions}=await readWorldProjectView(db,owner,projectId,versionId)
  return {project,version:versions.find(v=>v.id===versionId),owner}
}
// Use the book's existing scene selection, local overrides, and portable backup.
// This snapshot remains readable through an upstream edit, deletion, or revoked grant.
function material(entry){
  const details=[entry.nature&&entry.nature!=='fact'?'信息性质：'+({belief:'人物认知',legend:'传说',record:'文献记载',hypothesis:'推测'}[entry.nature]):'',
    ...[['适用范围',entry.scope],['生效时期',entry.time],['知情范围',entry.knowledge]].filter(([,v])=>v).map(([k,v])=>k+'：'+v)].filter(Boolean)
  const aliases=entry.aliases||'',rule=entry.activation?'source':(entry.loadRule&&entry.loadRule!=='auto'?entry.loadRule:(entry.scope||aliases?'keyword':'always'))
  return {title:entry.title,body:[...details,entry.body].join('\n'),category:entry.category||'其他',aliases,
    rule,pattern:rule==='keyword'||rule==='location'?[entry.scope,entry.title,aliases].filter(Boolean).join('、'):'',enabled:!entry.activation?.disable&&!entry.activation?.manualOnly,priority:50,
    ...(entry.activation?{referenceActivation:entry.activation}:{})}
}
const fieldValue=(record,k)=>record[k]??(k==='aliases'?'':null)
const hashFields=record=>textDigest(JSON.stringify(referenceFields.map(k=>fieldValue(record,k))))
function localRows(book,projectId,grantIds){
  return new Map(book.records.world.filter(r=>r.worldReference?.projectId===projectId&&grantIds.has(r.worldReference.grantId||'')).map(r=>[r.worldReference.entryId,r]))
}
function difference(before,after){
  let start=0,oldEnd=before.length,newEnd=after.length
  while(start<oldEnd&&start<newEnd&&before[start]===after[start])start++
  while(oldEnd>start&&newEnd>start&&before[oldEnd-1]===after[newEnd-1]){oldEnd--;newEnd--}
  const excerpt=(body,end)=>body.slice(Math.max(0,start-50),Math.min(body.length,start+Math.min(360,end-start)+60))
  return {start,oldEnd,newEnd,oldSample:excerpt(before,oldEnd),newSample:excerpt(after,newEnd)}
}
async function compare(local,project){
  const known=new Set(),rows=[]
  for(const entry of project.entries.filter(e=>e.status==='confirmed')){
    known.add(entry.id)
    const old=local.get(entry.id),body=material(entry),hash=await hashFields(body)
    const overridden=!!old&&await hashFields(old)!==old.worldReference.baseHash
    rows.push({id:entry.id,title:entry.title,scope:entry.scope,nature:entry.nature,category:body.category,
      before:old?.worldReference.versionTitle||'',change:old?(hash===old.worldReference.baseHash?'same':'changed'):'new',overridden,
      ...(old&&(overridden||hash!==old.worldReference.baseHash)?{
        changedFields:referenceFields.filter(k=>JSON.stringify(fieldValue(old,k))!==JSON.stringify(fieldValue(body,k))),
        ...(old.body!==body.body?difference(old.body,body.body):{})
      }:{})})
  }
  for(const [id,old] of local)if(!known.has(id))rows.push({id,title:old.title,before:old.worldReference.versionTitle,change:'retired',overridden:await hashFields(old)!==old.worldReference.baseHash})
  return rows
}
function referenceImpacts(book){
  const result=new Map(),chapters=new Map(book.chapters.map(c=>[c.id,c.title])),story=storyIndex(book)
  const cards=new Map([...(book.canvas?.nodes||[]),...(book.canvas?.edges||[])].map(c=>[c.id,c]))
  const add=(id,kind,itemId,label)=>{
    if(!result.has(id))result.set(id,new Map())
    result.get(id).set(kind+'/'+itemId,{kind,id:itemId,label})
  }
  for(const s of book.stages?.world||[])if(chapters.has(s.chapterId))add(s.recordId,'stage',s.chapterId,'世界阶段 · '+chapters.get(s.chapterId))
  for(const {item,source} of canvasMappings(book))if(source.type==='world'&&cards.has(item)){
    const c=cards.get(item);add(source.id,'canvas',c.id,'画布 · '+(c.title||c.label))
  }
  for(const n of story.nodes.values())for(const {ref} of storyEvidence(book,n.id,story)){
    if(ref.type==='world')add(ref.id,'story',n.id,narrativeTypes[n.story.type]+' · '+n.title)
  }
  return result
}
async function bookReference(env,user,data){
  const {book,document,revision}=await getBook(env.DB,user,data.bookId)
  const {project,version,owner}=await sourceVersion(env.DB,user,data)
  if(version.recovery)fail('这份恢复留档暂存在预留位。清理一份普通快照后可在小说中引用。',409)
  // Grant IDs rotate on version upgrades. Scope identity to the same owner,
  // recipient and project so the book keeps its original record and overrides.
  const authorizedIds=data.grantId?(await env.DB.prepare('SELECT id FROM world_reference_grants WHERE owner=? AND recipient=? AND project_id=?').bind(owner,user,project.id).all()).results.map(r=>r.id):['']
  const local=localRows(book,project.id,new Set(authorizedIds))
  if(data.action==='compareEntry'){
    if(data.ifRevision!==revision)fail('书内资料已改变，请重新预览。',409)
    const prior=local.get(data.entryId),next=project.entries.find(e=>e.id===data.entryId&&e.status==='confirmed')
    if(!prior||!next)fail('当前范围内没有这份版本对照。',404)
    const updated=material(next),pick=row=>Object.fromEntries(referenceFields.map(k=>[k,fieldValue(row,k)]))
    return {before:pick(prior),after:pick(updated)}
  }
  const rows=await compare(local,project)
  if(data.action==='preview'){
    const impacts=referenceImpacts(book)
    return {revision,projectTitle:project.title,versionTitle:version.title,rows:rows.map(r=>{
      const recordId=local.get(r.id)?.id,impactRecords=[...impacts.get(recordId)?.values()||[]]
      return {...r,recordId,affects:impactRecords.map(x=>x.label),impactRecords}
    })}
  }
  if(revision!==data.ifRevision)fail('书稿或本书引用已改变，请重新预览后核对。',409)
  const selected=checked(data.selected),accept=new Set(checked(data.replaceOverrides??[])),retire=new Set(checked(data.detachRetired??[]))
  const byId=new Map(project.entries.filter(e=>e.status==='confirmed').map(e=>[e.id,e]))
  const changes=new Map(rows.map(r=>[r.id,r]))
  if(selected.some(id=>!byId.has(id))||[...accept].some(id=>!selected.includes(id)||!changes.get(id)?.overridden)||[...retire].some(id=>changes.get(id)?.change!=='retired'))fail('所选条目与预览不一致。',409)
  if(!selected.length&&!retire.size)fail('请至少选择一项要引用或解除的设定。')
  for(const id of selected){
    const entry=byId.get(id),base=material(entry),previous=local.get(id)
    const ref={projectId:project.id,versionId:version.id,entryId:id,projectTitle:project.title,versionTitle:version.title,grantId:data.grantId||'',baseHash:await hashFields(base),
      ...(!data.grantId&&(data.follow??previous?.worldReference.follow)===true?{follow:true}:{})}
    if(previous){
      if(!changes.get(id).overridden||accept.has(id)){
        delete previous.referenceActivation
        Object.assign(previous,base)
      }
      previous.worldReference=ref
    }else book.records.world.push({...newRecord('world'),...base,worldReference:ref})
  }
  for(const id of retire)delete local.get(id).worldReference
  const guard={id:data.grantId||'',projectId:project.id,versionId:version.id}
  return {revision:await saveLibrary(env.DB,user,revision,document,undefined,guard),count:selected.length,detached:retire.size}
}
async function followUpdates(db,user,book){
  const tracked=new Map()
  for(const row of book.records.world){const r=row.worldReference;if(!r?.follow||r.grantId)continue
    if(!tracked.has(r.projectId))tracked.set(r.projectId,[]);tracked.get(r.projectId).push(r)}
  if(!tracked.size)return []
  const {results}=await db.prepare("SELECT project_id AS projectId,id,title FROM (SELECT project_id,id,title,ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at DESC,id DESC) AS n FROM world_project_versions WHERE user_id=? AND project_id IN (SELECT value FROM json_each(?))) WHERE n=1").bind(user,JSON.stringify([...tracked.keys()])).all()
  return results.flatMap(v=>{const outdated=tracked.get(v.projectId).filter(r=>r.versionId!==v.id)
    return outdated.length?[{projectId:v.projectId,projectTitle:outdated[0].projectTitle,versionId:v.id,title:v.title,count:outdated.length}]:[]})
}
function extractedIndex(book,index){
  return [...book.records.world.map(e=>({id:'book:'+e.id,title:e.title,kind:'书内设定',status:e.enabled?'confirmed':'tentative'})),
    ...(index?.entries||[]).filter(e=>e.kind!=='full').map(e=>({id:'raw:'+e.id,title:e.title,kind:e.kind,status:e.status==='superseded'?'deprecated':e.status==='proposal'?'candidate':e.status==='canon'?'confirmed':'tentative',
      territories:(index.regions||[]).filter(r=>r.canonical.includes(e.id)||r.sources.includes(e.id)).map(r=>r.name)}))]
}
async function extractionGroups(env,user,book,index,revision,selectedRows){
  const groups=new Map(),rawIds=new Set(selectedRows.filter(r=>r.id.startsWith('raw:')).map(r=>r.id.slice(4)))
  const bodies=await migrationBodies(env.BUCKET,user,book.id,index,rawIds)
  const localMap=new Map(book.records.world.map(e=>[e.id,e])),rawMap=new Map(index?.entries.map(e=>[e.id,e])||[])
  for(const row of selectedRows){
    const local=row.id.startsWith('book:'),sourceId=row.id.slice(row.id.indexOf(':')+1),rec=local?localMap.get(sourceId):rawMap.get(sourceId)
    const id=row.id.length<=200?row.id:'source:'+await textDigest(row.id)
    const regions=local?[]:(index.regions||[]).filter(r=>(r.sources||[]).includes(sourceId))
    const aliases=local?rec.aliases||'':[...(rec.activation?.key||[]),...regions.flatMap(r=>r.aliases||[])].join('、')
    const activation=local?rec.referenceActivation||{key:(rec.pattern||'').split(/[,，、;；\n]+/u).filter(Boolean),constant:rec.rule==='always',disable:!rec.enabled,manualOnly:rec.rule==='source'}:rec.activation
    const imported={id,title:row.title,body:local?rec.body:bodies.get(sourceId),status:row.status,nature:'fact',category:local?rec.category:row.kind,
      source:book.project.title+' · '+sourceId+(index&&!local?' · '+index.digest+' · '+JSON.stringify(rec.source):' · 书架版 '+revision),aliases,
      ...(activation?{activation}:{}),scope:regions.map(r=>r.name).join('、')}
    const entries=[imported]
    if(!local&&!rec.activation&&['regions','canon'].includes(rec.kind)){
      const {parts,multiRegion}=migrationRegionPieces(index,rec,imported.body)
      if((parts.length||multiRegion)&&imported.status==='confirmed')imported.status='tentative'
      for(const part of parts)entries.push({...imported,id:'region:'+await textDigest(JSON.stringify([id,part.regionId])),
        title:part.regionName+'｜'+row.title,status:row.status,body:part.body,loadRule:'keyword',scope:part.regionName,aliases:part.aliases,
        source:imported.source+' · 原文字符区间 '+part.ranges.map(r=>r.start+'–'+r.end).join('、')})
    }
    const normalized=entries.map(normalizeExtractedEntry)
    const sourceHash=await textDigest(JSON.stringify(normalized.map(e=>({...e,source:e.source.slice(imported.source.length)})).concat(local?[]:[rec.source])))
    groups.set(row.id,{entries:normalized,sourceHash})
  }
  return groups
}
const rowsHash=rows=>textDigest(JSON.stringify(rows))
async function classifyRows(rows,groups,project){
  const saved=new Map((project?.extraction?.rows||[]).map(row=>[row.id,row]))
  const destination=new Map((project?.entries||[]).map(e=>[e.id,e]))
  const result=[]
  for(const row of rows){
    const record=saved.get(row.id),group=groups.get(row.id)
    let transfer='new'
    if(record){
      const sourceChanged=record.sourceHash!==group.sourceHash
      const localChanged=record.baseHash!==await rowsHash(record.outputIds.map(id=>destination.get(id)||null))
      transfer=sourceChanged?(localChanged?'conflict':'sourceChanged'):(localChanged?'projectEdited':'processed')
    }else if(group?.entries.some(e=>destination.has(e.id)))transfer='unverified'
    result.push({...row,transfer})
    saved.delete(row.id)
  }
  for(const row of saved.values())result.push({id:row.id,title:destination.get(row.outputIds[0])?.title||row.id,kind:'原书已移除',transfer:'removed'})
  return result
}
async function extraction(env,user,data){
  const {book,revision}=await getBook(env.DB,user,data.bookId),index=await loadWorldbook(env.BUCKET,user,book),rows=extractedIndex(book,index),digest=index?.digest||''
  const preview=data.action==='previewExtract',targetId=data.targetProjectId?key(data.targetProjectId):''
  const id=targetId||(preview?'':key(data.newProjectId))
  let target=null
  if(id){
    try{target=(await readWorldProjectView(env.DB,user,id)).project}
    catch(error){if(targetId||error.status!==404)throw error}
    if(target&&extractionBook(target)!==book.id)fail('目标项目没有此书的可核实提取来源。',409)
  }
  let selected=[],requestHash='',batchId=''
  if(!preview){
    selected=checked(data.selected,30000)
    if(!selected.length)fail('请至少勾选一个尚未提取的条目。')
    batchId=key(data.batchId||data.newProjectId)
    requestHash=await textDigest(JSON.stringify([book.id,id,targetId?'append':'create',data.ifRevision,data.digest,selected.slice().sort(),targetId?'':data.title]))
    const replay=target?.extraction?.batches.find(b=>b.id===batchId)
    if(replay){
      if(replay.hash!==requestHash)fail('本批编号已用于其他提取范围。',409)
      return {project:id,count:replay.count,replayed:true}
    }
    if(target&&!targetId)fail('该目标项目已经存在。',409)
    if(data.ifRevision!==revision||data.digest!==digest)fail('书内资料或原件已更新，请重新查看迁移范围。',409)
    if(targetId&&target.revision!==data.targetRevision)fail('目标项目已经更新，请重新预览。',409)
  }
  const wanted=new Set(selected),scope=preview?(target?rows:[]):rows.filter(r=>wanted.has(r.id))
  if(!preview&&scope.length!==wanted.size)fail('所选来源不在当前原书。',409)
  const groups=await extractionGroups(env,user,book,index,revision,scope)
  const classified=await classifyRows(preview?rows:scope,groups,target)
  if(preview){
    const {results:targets}=await env.DB.prepare('SELECT id,title FROM world_projects WHERE user_id=? AND extraction_book=? ORDER BY updated_at DESC,id').bind(user,book.id).all()
    const remaining=classified.filter(r=>r.transfer==='new').length
    return {revision,digest,bookTitle:book.project.title,rows:classified,files:index?.files||null,targets,targetRevision:target?.revision||'',remaining,handled:classified.filter(r=>!['new','unverified'].includes(r.transfer)).length,needsReview:classified.filter(r=>!['processed','new'].includes(r.transfer)).length}
  }
  if(classified.some(r=>wanted.has(r.id)&&r.transfer!=='new'))fail('勾选范围包含已提取或待核对的条目，已有项目内容会保留，请重新预览。',409)
  const entries=[],records=[]
  for(const [sourceId,g] of groups){
    records.push({id:sourceId,sourceHash:g.sourceHash,baseHash:await rowsHash(g.entries),outputIds:g.entries.map(e=>e.id)})
    entries.push(...g.entries)
  }
  const progress={bookId:book.id,rows:[...(target?.extraction?.rows||[]),...records],batches:[...(target?.extraction?.batches||[]),{id:batchId,hash:requestHash,count:entries.length}]}
  let archive=target?.sourceArchive
  if(index&&archive?.digest!==digest){
    for(const kind of ['catalog','canon']){
      if(index.files[kind]?.provided===false)continue
      const file=await worldbookFile(env.BUCKET,user,book.id,index,kind)
      await env.BUCKET.put(archiveKey(user,digest,kind),file.body)
    }
    archive={bookId:book.id,digest,files:index.files}
  }
  try{
    if(target)await appendExtractionBatch(env.DB,user,id,data.targetRevision,entries,progress,archive)
    else await createExtractedWorld(env.DB,user,id,{title:safeText(data.title),entries,topics:[],proposals:[],canvas:{version:1,nodes:[],edges:[]},extraction:progress,...(archive?{sourceArchive:archive}:{})})
  }catch(error){
    if(error.status!==409)throw error
    const current=(await readWorldProjectView(env.DB,user,id)).project.extraction?.batches.find(b=>b.id===batchId)
    if(current?.hash===requestHash)return {project:id,count:current.count,replayed:true}
    throw error
  }
  return {project:id,count:entries.length}
}
async function passage(env,user,data){
  const {book,revision}=await getBook(env.DB,user,data.bookId),chapter=book.chapters.find(c=>c.id===key(data.chapterId))
  if(!chapter)fail('找不到原章节。',404)
  const {start,end,quote}=data
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start||end>chapter.manuscript.length||end-start>12000||chapter.manuscript.slice(start,end)!==quote||data.digest!==await textDigest(chapter.manuscript))fail('原句或章稿版本改变，请重新框选。',409)
  if(!['fact','record','belief','legend','hypothesis'].includes(data.nature))fail('请选择陈述性质。')
  const citation={bookId:book.id,chapterId:chapter.id,revision,digest:data.digest,start,end,quote}
  const entry={title:safeText(data.title),body:safeText(data.body,30000),nature:data.nature,citation,source:book.project.title+' · '+chapter.title+'\n'+quote}
  const result=await editIndependentWorld(env.DB,user,{action:'propose',projectId:key(data.projectId),ifRevision:key(data.ifRevision),
    proposal:{proposalId:key(data.proposalId),reason:'作者从章节原句提出设定，须审定其性质与适用范围。',entry}})
  return {projectId:result.project.id,proposalId:data.proposalId,status:'pending'}
}
async function sharing(db,user,data){
  if(data.action==='requestShare'){
    const code=uid(),hash=await textDigest(code),expiresAt=Date.now()+86400000
    await db.prepare('INSERT INTO world_reference_requests(code_hash,recipient,expires_at,claimed) VALUES(?,?,?,0)').bind(hash,user,expiresAt).run()
    return {code,expiresAt}
  }
  const id=key(data.projectId)
  if(data.action==='revokeShare'){
    const result=await db.prepare('UPDATE world_reference_grants SET revoked=1 WHERE id=? AND owner=? AND project_id=?').bind(key(data.grantId),user,id).run()
    if(!result.meta.changes)fail('找不到这项共享授权。',404)
    return {revoked:true}
  }
  const {version,project}=await sourceVersion(db,user,{projectId:id,versionId:key(data.versionId)})
  if(version.recovery)fail('请先清理一份普通快照，让恢复留档转为可共享的命名版本。',409)
  const code=await textDigest(key(data.code).trim()),grant=uid(),now=Date.now()
  const grantQ=db.prepare('INSERT INTO world_reference_grants(id,owner,recipient,project_id,version_id,title,created_at,revoked) SELECT ?,?,recipient,?,?,?,?,0 FROM world_reference_requests WHERE code_hash=? AND claimed=0 AND expires_at>? AND recipient<>? AND EXISTS (SELECT 1 FROM world_project_versions WHERE user_id=? AND project_id=? AND id=?)')
    .bind(grant,user,project.id,version.id,project.title+' · '+version.title,now,code,now,user,user,project.id,version.id)
  const consumed=db.prepare('UPDATE world_reference_requests SET claimed=1 WHERE code_hash=? AND EXISTS (SELECT 1 FROM world_reference_grants WHERE id=?)').bind(code,grant)
  const [result]=await db.batch([grantQ,consumed])
  if(!result.meta.changes)fail('接收码已经使用、过期或属于本账号。',409)
  return {grantId:grant}
}
export async function worldReferenceHttp(request,env,user,url,readJson,json){
  if(!user)fail('请先登录书屋。',401)
  if(!env.DB)fail('世界引用存储暂不可用。',503)
  if(request.method==='GET'){
    const bookId=url.searchParams.get('book'),projectId=url.searchParams.get('projectId')
    if(url.searchParams.has('bookUses')){
      const {project}=await readWorldProjectView(env.DB,user,key(projectId)),entryId=key(url.searchParams.get('bookUses'))
      if(!project.entries.some(e=>e.id===entryId))fail('条目不在当前世界中。',404)
      const {document}=await readLibrary(env.DB,user)
      const books=document.books.flatMap(b=>b.records.world.filter(r=>r.worldReference?.projectId===projectId&&r.worldReference.entryId===entryId&&!r.worldReference.grantId).map(r=>({bookId:b.id,bookTitle:b.project.title,recordId:r.id,title:r.title,versionTitle:r.worldReference.versionTitle})))
      return json({books})
    }
    if(url.searchParams.has('pinnedEntry')){
      const {book}=await getBook(env.DB,user,bookId)
      const ref=book.records.world.find(r=>r.id===key(url.searchParams.get('pinnedEntry')))?.worldReference
      if(!ref)fail('这项书内资料没有固定世界版本。',404)
      const {project,version}=await sourceVersion(env.DB,user,ref)
      const entry=project.entries.find(e=>e.id===ref.entryId&&e.status==='confirmed')
      if(!entry)fail('固定版本中没有这项已确认条目。',404)
      return json({projectId:project.id,projectTitle:project.title,versionId:version.id,versionTitle:version.title,owner:!ref.grantId,
        entry:{id:entry.id,title:entry.title,body:entry.body,category:entry.category,scope:entry.scope,time:entry.time,nature:entry.nature}})
    }
    if(url.searchParams.has('original')){
      const {project}=await readWorldProjectView(env.DB,user,key(projectId)),kind=url.searchParams.get('original')
      if(!['catalog','canon'].includes(kind)||!project.sourceArchive?.files?.[kind]||project.sourceArchive.files[kind].provided===false)fail('没有这项世界原件。',404)
      const file=await env.BUCKET?.get(archiveKey(user,project.sourceArchive.digest,kind))
      if(!file)fail('项目原件不可用。',404)
      return new Response(file.body,{headers:{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(project.sourceArchive.files[kind].name)}})
    }
    if(projectId){
      if(url.searchParams.get('shares')==='1')return json({shares:await grants(env.DB,user,projectId)})
      return json({versions:await versions(env.DB,user,{projectId,grantId:url.searchParams.get('grantId')})})
    }
    if(bookId){const {book}=await getBook(env.DB,user,bookId);if(url.searchParams.get('updates')==='1')return json({updates:await followUpdates(env.DB,user,book)})}
    const page=await runWorldProjectTool('list_world_projects',{offset:Number(url.searchParams.get('offset')||0),limit:100},env.DB,user)
    return json({...page,grants:await grants(env.DB,user)})
  }
  if(request.method!=='POST')fail('请使用 GET 或 POST。',405)
  if(request.headers.get('origin')!==url.origin)fail('请在当前书屋页面操作。',403)
  const data=await readJson(request,2000000)
  if(!data||typeof data.action!=='string')fail('请求无效。')
  if(['preview','compareEntry','apply'].includes(data.action))return json(await bookReference(env,user,data))
  if(['previewExtract','extract'].includes(data.action))return json(await extraction(env,user,data))
  if(data.action==='passage')return json(await passage(env,user,data))
  if(data.action==='branch'){
    const {project,version}=await sourceVersion(env.DB,user,{projectId:data.projectId,versionId:data.versionId})
    const copy=await createExtractedWorld(env.DB,user,key(data.newProjectId),{...project,title:safeText(data.title),
      derivedFrom:{id:project.id,versionId:version.id,title:project.title+' · '+version.title}})
    return json({projectId:copy.project.id})
  }
  if(['requestShare','share','revokeShare'].includes(data.action))return json(await sharing(env.DB,user,data))
  fail('未知世界引用操作。')
}
