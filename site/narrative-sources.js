import {textDigest} from './manuscript.js'
import {narrativeTypes} from './narrative-contract.js'

function ownEvidence(n){
  const rows=[n.story.origin,...n.story.references||[]].filter(Boolean).map(ref=>({kind:'source',ref}))
  const a=n.story.anchor
  if(a)rows.push({kind:'passage',ref:{type:'chapters',id:a.chapterId,field:'manuscript',start:a.start,end:a.end,quote:a.quote,version:a.version,before:a.before,after:a.after}})
  return rows
}
export function storyIndex(book){
  const nodes=new Map(),adjacent=new Map()
  for(const n of book.canvas?.nodes||[])if(n.story){nodes.set(n.id,n);adjacent.set(n.id,[])}
  for(const e of book.canvas?.edges||[]){
    if(!e.storyRole||!nodes.has(e.from)||!nodes.has(e.to))continue
    adjacent.get(e.from).push({id:e.to,role:e.storyRole,out:true})
    adjacent.get(e.to).push({id:e.from,role:e.storyRole,out:false})
  }
  return {nodes,adjacent}
}
// An appearance records where something happens. Collect those citations and
// preserve their owner so a mark's passage is not reported as a line's source.
function evidenceOwners(index,id){
  const {nodes,adjacent}=index,root=nodes.get(id)
  if(!root)return []
  const seen=new Set([id])
  if(['line','hook'].includes(root.story.type)){
    for(const edge of adjacent.get(id)){
      if(root.story.type==='line'&&!edge.out&&['line','hookLine'].includes(edge.role))seen.add(edge.id)
      if(root.story.type==='hook'&&(!edge.out&&edge.role==='hook'||edge.out&&['target','hookLine'].includes(edge.role)))seen.add(edge.id)
    }
    for(const other of [...seen]){
      if(nodes.get(other).story.type==='hook')for(const e of adjacent.get(other))if(!e.out&&e.role==='hook')seen.add(e.id)
    }
    for(const other of [...seen]){
      if(nodes.get(other).story.type==='mark')for(const e of adjacent.get(other))if(e.out&&e.role==='event')seen.add(e.id)
    }
  }
  return [...seen].map(key=>nodes.get(key))
}
export function storyEvidence(book,id,index=storyIndex(book)){
  return evidenceOwners(index,id).flatMap(owner=>ownEvidence(owner).map(item=>({...item,ownerId:owner.id,ownerTitle:owner.title,ownerType:owner.story.type,direct:owner.id===id})))
}
function sourceField(ref){
  if(ref.type==='chapters')return ref.field==='brief'||ref.field==='scene.brief'?'brief':'manuscript'
  return ref.field||'body'
}
const sourceKey=ref=>JSON.stringify([ref.type,ref.id,ref.chapterId||'',sourceField(ref),ref.start??null,ref.end??null,ref.quote||''])
export function sameStoryReference(a,b){return sourceKey(a)===sourceKey(b)}
export function storyBacklinks(book,ref){
  const index=storyIndex(book)
  const match=q=>q.type===ref.type&&q.id===ref.id&&(q.chapterId||'')===(ref.chapterId||'')&&(!ref.field||sourceField(q)===sourceField(ref))
  return [...index.nodes.values()].filter(n=>storyEvidence(book,n.id,index).some(e=>match(e.ref)))
}
export async function chapterStoryLinks(book,chapter,selection){
  const index=storyIndex(book),rows=[],version=selection&&await textDigest(chapter.manuscript)
  for(const node of index.nodes.values()){
    const refs=storyEvidence(book,node.id,index).map(row=>row.ref).filter(ref=>ref.type==='chapters'&&ref.id===chapter.id&&sourceField(ref)==='manuscript')
    if(!selection){if(refs.length)rows.push(node);continue}
    for(const ref of refs){
      const p=await locateReference(ref,chapter.manuscript,version)
      if(p.start!=null&&p.start<selection.end&&p.end>selection.start){rows.push(node);break}
    }
  }
  return rows
}
export function searchStoryRecords(book,query='',type=''){
  const q=query.trim().normalize('NFKC').toLocaleLowerCase(),index=storyIndex(book)
  const matches=value=>value&&value.normalize('NFKC').toLocaleLowerCase().includes(q),results=[]
  for(const n of index.nodes.values()){
    if(type&&n.story.type!==type)continue
    if(!q){results.push(n);continue}
    const fields=[n.id,n.title,n.body,narrativeTypes[n.story.type],n.story.category,n.story.belief,n.story.evidence,n.story.publicStatement,n.story.dateLabel]
    for(const edge of index.adjacent.get(n.id))fields.push(index.nodes.get(edge.id).title)
    const matchesByOwner=new Map()
    for(const {ref,ownerId,ownerTitle,ownerType,direct} of storyEvidence(book,n.id,index)){
      if(matches(ref.quote)||matches(ref.title))matchesByOwner.set(ownerId,{ownerId,ownerTitle,ownerType,direct})
    }
    if(matchesByOwner.size)results.push({...n,matchedEvidence:[...matchesByOwner.values()]})
    else if(fields.some(matches))results.push(n)
  }
  return results
}
export function localReference(book,ref){
  if(ref.type==='world_sources')return null
  if(ref.type==='chapters'){
    const c=book.chapters.find(c=>c.id===ref.id)
    return c?{title:c.title,body:sourceField(ref)==='brief'?c.scene?.brief||'':c.manuscript}:null
  }
  if(ref.type==='narrative'){
    const n=book.canvas?.nodes.find(n=>n.id===ref.id&&n.story)
    return n?{title:n.title,body:ref.field&&ref.field!=='body'?n.story[ref.field]||'':n.body}:null
  }
  const r=book.records[ref.type]?.find(r=>r.id===ref.id)
  if(!r)return null
  const record=ref.chapterId?book.stages?.[ref.type]?.find(s=>s.recordId===r.id&&s.chapterId===ref.chapterId):r
  return record?{title:r.title,body:record[ref.field||'body']||''}:null
}
export async function locateReference(ref,body,version){
  if(body==null)return {status:'missing'}
  if(!ref.quote)return {status:'entry'}
  if(!version)version=await textDigest(body)
  if(version===ref.version&&Number.isInteger(ref.start)&&body.slice(ref.start,ref.end)===ref.quote)return {status:'exact',start:ref.start,end:ref.end}
  let best=-1,score=-1,tie=false,at=-1
  while((at=body.indexOf(ref.quote,at+1))!==-1){
    let left=0,right=0
    while(left<(ref.before?.length||0)&&body[at-left-1]===ref.before[ref.before.length-left-1])left++
    while(right<(ref.after?.length||0)&&body[at+ref.quote.length+right]===ref.after[right])right++
    if(left+right>score){best=at;score=left+right;tie=false}else if(left+right===score)tie=true
  }
  return best<0?{status:'changed'}:tie?{status:'ambiguous'}:{status:ref.start===best?'exact':'moved',start:best,end:best+ref.quote.length}
}

export function validateAppliedSources(rows){
  if(!Array.isArray(rows)||rows.length>5000)throw Error('章节取材记录无效。')
  return rows.map(s=>{
    if(typeof s?.taskId!=='string'||!s.taskId||s.taskId.length>220||!Number.isInteger(s.start)||s.start<0||
      !Number.isInteger(s.length)||s.length<1||s.length>120000||!/^([0-9a-f]{64})$/u.test(s.digest)||!/^([0-9a-f]{64})$/u.test(s.version)||
      typeof s.prefix!=='string'||s.prefix.length!==Math.min(64,s.length))throw Error('章节取材定位信息无效。')
    return {taskId:s.taskId,start:s.start,length:s.length,prefix:s.prefix,version:s.version,digest:s.digest}
  })
}
export async function appliedSource(body,text,start,taskId){
  return {taskId,start,length:text.length,prefix:text.slice(0,64),version:await textDigest(body),digest:await textDigest(text)}
}
export async function sourceSpans(chapter,selection){
  const body=chapter.manuscript,version=await textDigest(body),out=[]
  for(const s of chapter.appliedSources||[]){
    let at=-1
    if(version===s.version)at=s.start
    else {
      let i=-1
      while((i=body.indexOf(s.prefix,i+1))!==-1){
        if(i+s.length>body.length||await textDigest(body.slice(i,i+s.length))!==s.digest)continue
        if(at>=0){at=-1;break}
        at=i
      }
    }
    if(at>=0&&(!selection||(selection.start<at+s.length&&selection.end>at)))out.push({...s,start:at,end:at+s.length})
  }
  return out
}
export function searchLocalSources(book,chapter,query){
  const q=query.trim().toLocaleLowerCase()
  if(!q)return []
  const out=[]
  function search(type,id,title,body,extra={}){
    const text=String(body||''),offset=text.toLocaleLowerCase().indexOf(q)
    if(offset<0&&!title.toLocaleLowerCase().includes(q))return
    out.push({type,id,title,textMatch:offset>=0,start:Math.max(0,offset-45),end:offset>=0?Math.min(text.length,offset+q.length+70):Math.min(150,text.length),body:text,...extra})
  }
  for(const type of ['world','plots','characters','skills'])for(const r of book.records[type]||[]) {
    search(type,r.id,r.title,r.body,{field:'body'})
    const fields=type==='characters'?['role','voice','relationships']:[]
    for(const field of fields)if(r[field]?.toLocaleLowerCase().includes(q))search(type,r.id,r.title,r[field],{field})
    for(const stage of book.stages?.[type]||[])if(stage.recordId===r.id){
      const title=r.title+' · '+(book.chapters.find(c=>c.id===stage.chapterId)?.title||'归档阶段')
      search(type,r.id,title,stage.body,{stageId:stage.chapterId,field:'body'})
      for(const field of fields)if(stage[field]?.toLocaleLowerCase().includes(q))search(type,r.id,title,stage[field],{stageId:stage.chapterId,field})
    }
  }
  for(const c of book.chapters){
    search('chapters',c.id,c.title,c.manuscript,{field:'manuscript'})
    if(c.scene?.brief)search('chapters',c.id,c.title+' · 章纲',c.scene.brief,{field:'brief'})
  }
  for(const n of book.canvas?.nodes||[])if(n.story){
    search('narrative',n.id,n.title,n.body,{recordType:n.story.type,field:'body'})
    for(const field of ['belief','evidence','publicStatement'])if(n.story[field]?.toLocaleLowerCase().includes(q))search('narrative',n.id,n.title,n.story[field],{recordType:n.story.type,field})
  }
  return out
}
