import {applyCanvas,canvasOccurrenceScope,unconfirmedCanvasItems} from './canvas-model.js'
import {timeline} from './books.js'
import {textDigest} from './manuscript.js'

import {narrativeTypes,knowledgeStates,roles,rolesFor,validateStoryRecord,check,trim,enumValue} from './narrative-contract.js'
export {narrativeTypes,knowledgeStates,hookStages,sourceJudgments} from './narrative-contract.js'

export async function capturePassage(chapter,selection){
  check(chapter&&selection&&Number.isSafeInteger(selection.start)&&Number.isSafeInteger(selection.end)&&selection.start>=0&&selection.end>selection.start&&selection.end<=chapter.manuscript.length,'先在当前章节选中要关联的原句。')
  const {start,end}=selection,quote=chapter.manuscript.slice(start,end)
  check(quote===selection.source&&quote.trim(),'选段已经变化，请重新框选。')
  return validateStoryRecord({type:'event',anchor:{chapterId:chapter.id,start,end,quote,before:chapter.manuscript.slice(Math.max(0,start-64),start),after:chapter.manuscript.slice(end,end+64),version:await textDigest(chapter.manuscript)}}).anchor
}
export async function locatePassage(book,a){
  const chapter=book.chapters.find(c=>c.id===a?.chapterId)
  if(!chapter)return {status:'missing'}
  const body=chapter.manuscript
  if(await textDigest(body)===a.version&&body.slice(a.start,a.end)===a.quote)return {status:'exact',chapterId:chapter.id,start:a.start,end:a.end}
  let start=-1,index=-1,score=-1,tie=false
  while((index=body.indexOf(a.quote,index+1))>=0){
    let left=0,right=0
    while(left<a.before.length&&body[index-1-left]===a.before[a.before.length-1-left])left++
    while(right<a.after.length&&body[index+a.quote.length+right]===a.after[right])right++
    if(left+right>score){start=index;score=left+right;tie=false}
    else if(left+right===score)tie=true
  }
  return start<0?{status:'changed'}:tie?{status:'ambiguous'}:{status:'moved',chapterId:chapter.id,start,end:start+a.quote.length}
}
export function storyNodes(book,type){return (book.canvas?.nodes||[]).filter(n=>n.story&&(!type||n.story.type===type))}
export function related(book,id,role){return (book.canvas?.edges||[]).filter(e=>e.from===id&&e.storyRole===role).map(e=>e.to)}
function node(book,id){return book.canvas?.nodes.find(n=>n.id===id)}
function reaches(edges,from,to){
  const seen=new Set([from])
  for(const id of seen)for(const next of edges.get(id)||[]){if(next===to)return true;seen.add(next)}
  return false
}
function precedence(book,role='before',records=book.canvas?.edges||[]){
  const edges=new Map()
  for(const edge of records)if(edge.storyRole===role){if(!edges.has(edge.from))edges.set(edge.from,[]);edges.get(edge.from).push(edge.to)}
  return edges
}
// Each boundary joins adjacent dated groups in linear space. Relative events
// therefore inherit known chronology even when a dated event intervenes.
function chronology(book,events,edges){
  const graph=precedence(book,'before',edges),groups=new Map(),barriers=[]
  for(const n of events)if(n.timing?.storyOrder){const at=n.timing.storyOrder;if(!groups.has(at))groups.set(at,[]);groups.get(at).push(n)}
  const dates=[...groups.keys()].sort((a,b)=>a-b)
  for(let i=1;i<dates.length;i++){
    const boundary={id:Symbol('time'),timing:{storyOrder:dates[i]}}
    barriers.push(boundary);graph.set(boundary.id,groups.get(dates[i]).map(n=>n.id))
    for(const n of groups.get(dates[i-1])){if(!graph.has(n.id))graph.set(n.id,[]);graph.get(n.id).push(boundary.id)}
  }
  return {graph,barriers}
}
function checkOrder(book){
  for(const role of ['before','parent']){
    const graph=precedence(book,role),nodes=new Map(storyNodes(book).map(n=>[n.id,n]))
    for(const [from,targets] of graph) {
      check(!reaches(graph,from,from),role==='before'?'事件先后关系形成循环。':'主线与子线关系形成循环。')
      if(role==='before'&&nodes.get(from)?.timing?.storyOrder) {
        const seen=new Set(targets),first=nodes.get(from).timing.storyOrder
        for(const id of seen){
          const time=nodes.get(id)?.timing?.storyOrder
          check(!time||time>first,'事件先后关系与填写的故事时点冲突。')
          for(const next of graph.get(id)||[])seen.add(next)
        }
      }
    }
  }
}
const required={hook:['hookLine','target'],mark:['hook','event'],knowledge:['actor','fact','event'],reveal:['fact','event']}
export function saveStoryNode(book,input,newId){
  const prior=node(book,input.id),id=prior?.id||newId||crypto.randomUUID(),type=enumValue(input.type,narrativeTypes)
  check(!prior||prior.story?.type===type,'当前卡片类型已变化，请重新打开。')
  const story=validateStoryRecord({...prior?.story,...input,type})
  const title=trim(input.title,500,true),body=trim(input.body??prior?.body??'',120000)
  const links=input.links||{},ops=[],desired=rolesFor[type]
  const targets=Object.fromEntries(Object.keys(desired).map(role=>[role,[...new Set(links[role]??related(book,id,role))]]))
  for(const [role,ids] of Object.entries(targets)){
    check(ids.length<=80&&ids.every(x=>x!==id&&node(book,x)?.story?.type===desired[role]),'关联对象已变化，请重新选择。')
    if((required[type]||[]).includes(role))check(ids.length===1,'请为这条记录选择唯一的'+roles[role]+'。')
  }
  if(type==='knowledge')check(node(book,targets.actor[0])?.story.category==='人物','请选择一名人物作为认知持有人。')
  const timing={...prior?.timing}
  if(type==='event'){
    timing.occurrence=input.occurrence||timing.occurrence||'planned'
    if(input.chapterId!==undefined)timing.chapterId=input.chapterId
    if(input.storyOrder!==undefined)timing.storyOrder=input.storyOrder===''?null:Number(input.storyOrder)
    if(input.presentationOrder!==undefined)timing.narrativeOrder=input.presentationOrder===''?null:Number(input.presentationOrder)
  }
  const count=storyNodes(book).length
  const origin=input.source||prior?.source
  const prospective={op:'upsert_node',id,title,body,kind:narrativeTypes[type],story,timing,status:prior?.status||'confirmed',lane:['fact','object','knowledge'].includes(type)?'world':'plot',...(origin?{source:origin}:{}),...(!prior?{x:70+count%4*235,y:65+Math.floor(count/4)*152}:{})}
  if(origin&&!prior)check(!(book.canvas?.nodes||[]).some(n=>n.source?.type===origin.type&&n.source.id===origin.id&&!n.parentId&&!n.spaceId),'该资料已有画布卡片；请从已有卡片建立对象。')
  ops.push(prospective)
  for(const [role,ids] of Object.entries(targets)){
    const current=(book.canvas?.edges||[]).filter(e=>e.from===id&&e.storyRole===role)
    for(const edge of current)if(!ids.includes(edge.to))ops.push({op:'remove_edge',id:edge.id,confirmed:true})
    for(const target of ids){
      const edge=current.find(e=>e.to===target),note=role==='line'?input.lineNotes?.[target]:undefined
      if(!edge||note!==undefined&&note!==edge.body)ops.push({op:'upsert_edge',...(edge||{id:crypto.randomUUID(),from:id,to:target,kind:'line',storyRole:role,label:roles[role],status:'confirmed',direction:'forward'}),...(note!==undefined?{body:trim(note,12000)}:{})})
    }
  }
  const temp={...book}
  applyCanvas(temp,ops);checkOrder(temp)
  for(const role of required[type]||[])check(related(temp,id,role).length===1,'没有保存完整的'+roles[role]+'，请重新选择。')
  book.canvas=temp.canvas
  return id
}

export function eventAxis(book,{axis='story',lineId='',objectId='',chapterId=''}={}){
  const order=new Map(timeline(book).map((c,i)=>[c.id,i]))
  const all=storyNodes(book,'event')
  const allowed=new Set(),inferred=new Set(),lineEvents=new Set()
  if(objectId)for(const k of storyNodes(book,'knowledge')){
    if(related(book,k.id,'actor').includes(objectId))for(const id of related(book,k.id,'event'))inferred.add(id)
  }
  if(objectId||lineId)for(const mark of storyNodes(book,'mark')){
    const hook=related(book,mark.id,'hook')[0],event=related(book,mark.id,'event')[0]
    if(objectId&&related(book,hook,'target').includes(objectId))inferred.add(event)
    if(lineId&&related(book,hook,'hookLine').includes(lineId))lineEvents.add(event)
  }
  for(const n of all)if((!chapterId||n.timing?.chapterId===chapterId)&&(!lineId||lineEvents.has(n.id)||related(book,n.id,'line').includes(lineId))&&(!objectId||inferred.has(n.id)||related(book,n.id,'object').includes(objectId)))allowed.add(n.id)
  const num=n=>n??Number.MAX_SAFE_INTEGER
  if(axis==='chapter')return all.filter(n=>allowed.has(n.id)).sort((a,b)=>num(order.get(a.timing?.chapterId))-num(order.get(b.timing?.chapterId))||num(a.timing?.narrativeOrder)-num(b.timing?.narrativeOrder))
  const {graph:lines,barriers}=chronology(book,all),vertices=[...all,...barriers],byId=new Map(vertices.map(n=>[n.id,n]))
  const incoming=new Map(vertices.map(n=>[n.id,0])),ready=[],ordered=[]
  for(const [from,tos] of lines)if(byId.has(from))for(const to of tos)if(byId.has(to))incoming.set(to,incoming.get(to)+1)
  function enqueue(n){
    let lo=0,hi=ready.length
    while(lo<hi){const mid=(lo+hi)>>>1;if(num(ready[mid].timing?.storyOrder)<=num(n.timing?.storyOrder))lo=mid+1;else hi=mid}
    ready.splice(lo,0,n)
  }
  for(const n of vertices)if(!incoming.get(n.id))enqueue(n)
  while(ready.length){
    const n=ready.shift()
    if(allowed.has(n.id)){ordered.push(n);allowed.delete(n.id)}
    for(const to of lines.get(n.id)||[])if(incoming.has(to)){incoming.set(to,incoming.get(to)-1);if(!incoming.get(to))enqueue(byId.get(to))}
  }
  return [...ordered,...all.filter(n=>allowed.has(n.id))]
}
export function reorderChapter(book,chapterId,beforeId=''){
  const chapter=book.chapters.find(c=>c.id===chapterId)
  check(chapter,'待移动章节不存在。')
  const target=beforeId&&book.chapters.find(c=>c.id===beforeId)
  check(!beforeId||target,'目标章节不存在。')
  check(!target||chapter.scene.volume===target.scene.volume,'请先将章节归入同一分卷，再调整其呈现顺序。')
  const siblings=book.chapters.filter(c=>c.scene.volume===chapter.scene.volume)
  const previous=siblings.indexOf(chapter)
  if(chapterId===beforeId||(siblings[previous+1]?.id||'')===beforeId)return
  // Freeze the original chronological fallback before the first flashback.
  // Explicit event/card dates still take precedence.
  let nextSequence=book.chapters.reduce((max,c)=>Math.max(max,c.storySequence||0),0)
  for(const c of timeline(book))if(!c.storySequence)c.storySequence=++nextSequence
  const next=siblings.filter(c=>c.id!==chapterId)
  const position=target?next.findIndex(c=>c.id===target.id):next.length
  next.splice(position,0,chapter)
  let slot=0
  book.chapters=book.chapters.map(c=>c.scene.volume===chapter.scene.volume?next[slot++]:c)
}
function before(a,b,graph){return a.id!==b.id&&((a.timing?.storyOrder&&b.timing?.storyOrder&&a.timing.storyOrder<b.timing.storyOrder)||reaches(graph,a.id,b.id))}
export function actorKnowledge(book,actorId,chapterId,eventId=''){
  const actors=storyNodes(book,'object').filter(n=>n.story.category==='人物'&&(n.id===actorId||(n.story.origin||n.source)?.id===actorId))
  if(actors.length!==1)return []
  const inactive=unconfirmedCanvasItems(book.canvas),occurrence=canvasOccurrenceScope(book.canvas)
  const visible=id=>!inactive.has(id)&&!['discarded','idea'].includes(occurrence.get(id))
  const actual=id=>visible(id)&&occurrence.get(id)!=='planned'
  if(!actual(actors[0].id))return []
  const events=storyNodes(book,'event').filter(n=>visible(n.id)),map=new Map(events.map(n=>[n.id,n]))
  const targets=events.filter(e=>e.timing?.chapterId===chapterId&&(!eventId||e.id===eventId))
  if(!targets.length)return []
  const clocks=events.filter(n=>actual(n.id)||targets.includes(n)),clockIds=new Set(clocks.map(n=>n.id))
  const edges=book.canvas.edges.filter(e=>visible(e.id)&&clockIds.has(e.from)&&clockIds.has(e.to))
  const {graph}=chronology(book,clocks,edges)
  const associations=new Map()
  for(const e of book.canvas.edges)if(e.storyRole&&actual(e.id)){
    if(!associations.has(e.from))associations.set(e.from,{})
    associations.get(e.from)[e.storyRole]=e.to
  }
  const groups=new Map()
  for(const k of storyNodes(book,'knowledge')){
    const links=associations.get(k.id)
    if(!actual(k.id)||links?.actor!==actors[0].id)continue
    const event=map.get(links.event),factId=links.fact
    if(!factId||!event||event.timing?.occurrence!=='occurred'||!targets.every(t=>before(event,t,graph)))continue
    if(!groups.has(factId))groups.set(factId,[])
    groups.get(factId).push({event,k})
  }
  const rows=[]
  for(const [factId,list] of groups){
    const latest=list.filter(a=>!list.some(b=>before(a.event,b.event,graph)))
    if(latest.length!==1||latest[0].k.story.state==='unknown')continue
    const {k,event}=latest[0],{state,belief,evidence}=k.story
    // A mistaken character is certain of their belief. Never tell the actor that it is false.
    rows.push({factId,state:state==='mistaken'?'certain':state,belief,evidence,eventId:event.id,knowledgeId:k.id})
  }
  return rows
}

export function viewpointRows(book,chapterId,viewpoint,eventId){
  if(!book.modules?.characters||!viewpoint?.trim())return []
  const actors=storyNodes(book,'object').filter(n=>n.story.category==='人物'&&[n.title,n.id,(n.story.origin||n.source)?.id].includes(viewpoint.trim()))
  if(actors.length!==1)return []
  const actor=actors[0],chapter=book.chapters.find(c=>c.id===chapterId)
  const ref=actor.story.origin||actor.source
  if(ref?.type==='characters'&&(!book.records.characters.some(c=>c.id===ref.id&&c.enabled)||chapter?.muted?.characters?.includes(ref.id)))return []
  return actorKnowledge(book,actor.id,chapterId,eventId).map(row=>({
    id:'knowledge:'+row.knowledgeId,itemId:row.knowledgeId,title:actor.title+' · '+knowledgeStates[row.state],
    raw:row.belief+'\n本人取得的依据：'+row.evidence,status:'confirmed',reason:'视角人物在场景开始前持有的信息',actorBelief:true,
  }))
}
export const speechActs={assert:'作确定判断',question:'提问或试探',inference:'提出猜测',bluff:'诈问或故意说谎'}
export function reviewStorySpeech(book,{actorId,factId,chapterId,eventId='',speechAct,statement}){
  check(node(book,factId)?.story?.type==='fact'&&book.chapters.some(c=>c.id===chapterId),'请选择事实和章节。')
  check(eventId===''||node(book,eventId)?.timing?.chapterId===chapterId,'请选择本章的场景事件。')
  check(storyNodes(book,'object').some(n=>n.story.category==='人物'&&(n.id===actorId||(n.story.origin||n.source)?.id===actorId)),'请选择人物。')
  enumValue(speechAct,speechActs);trim(statement,12000,true)
  const known=actorKnowledge(book,actorId,chapterId,eventId).find(r=>r.factId===factId)
  const words=s=>s.normalize('NFKC').replace(/[\s“”"'，,。！？!?]/gu,'')
  const matches=known&&words(known.belief)===words(statement)
  let outcome='needs_author',reason='请核对这句话与已知依据之间的推理。'
  if(speechAct==='bluff'||speechAct==='question'){outcome='no_change';reason='按作者选定的言语意图处理。提问和说谎本身不会让人物获得新知识。'}
  else if(speechAct==='inference'){outcome=known?'possible_inference':'needs_evidence';reason=known?'人物已有相关信息，可核对这个猜测的推理过程。':'尚无此人在场景前获得相关信息的记录。请补充可观察的线索或保留疑问。'}
  else if(!known||['suspect','rumor'].includes(known.state)){outcome='unsupported_certainty';reason='目前的认知记录不足以支撑人物作确定判断。'}
  else if(matches){outcome='consistent_belief';reason='这句话与人物此刻记录的信念一致。'}
  return {outcome,reason,...(known?{currentBelief:known.belief,evidence:known.evidence}:{}),updatesKnowledge:false}
}
