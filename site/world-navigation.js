export const worldSourceKinds={world:'世界条目',world_topic:'构思议题',world_skill:'专精 Skill',world_proposal:'条目提案'}
export function worldRelationEdge(project,row){
  if(row.status!=='approved')return {state:row.status,id:''}
  const g=project.canvas,r=row.relation
  const refs=new Map(g.nodes.filter(n=>n.source?.type==='world').map(n=>[n.id,n.source.id]))
  function matches(e){
    if(!['forward','reverse'].includes(e.direction)||e.label!==r.label||e.body!==r.quote)return false
    const from=e.direction==='forward'?e.from:e.to,to=e.direction==='forward'?e.to:e.from
    return refs.get(from)===r.from&&refs.get(to)===r.to&&(!row.endpointCards||(row.endpointCards.from===from&&row.endpointCards.to===to))
  }
  const matched=row.endpointCards?'matched':'unverified'
  if(row.edgeId){
    const e=g.edges.find(e=>e.id===row.edgeId)
    return {state:e?(matches(e)?matched:'changed'):'removed',id:e?.id||''}
  }
  const edges=g.edges.filter(matches)
  return edges.length===1?{state:matched,id:edges[0].id}:{state:'unresolved',id:''}
}
const norm=s=>String(s??'').normalize('NFKC').toLocaleLowerCase('zh-CN')
const joined=(...fields)=>fields.filter(Boolean).join('\n')

export function worldCanvasOrigins(entry,graph){
  if(entry?.canvasOrigin)return [...entry.canvasOrigin.nodes,...entry.canvasOrigin.edges||[]]
  // Earlier releases wrote the selected IDs into this exact generated field.
  // Refuse ambiguous legacy lists when an ID itself contains the separator.
  const prefix='世界画布选区：'
  if(!entry?.source?.startsWith(prefix)||graph.nodes.some(n=>n.id.includes('、')))return []
  const ids=entry.source.slice(prefix.length).split('、'),byId=new Map(graph.nodes.map(n=>[n.id,n]))
  if(!ids.length||ids.some(id=>!byId.has(id)))return []
  return ids.map(id=>({id,title:byId.get(id).title}))
}
export function worldDerivedRecords(project,nodeId){
  const linked=entry=>worldCanvasOrigins(entry,project.canvas).some(n=>n.id===nodeId)
  return [...project.entries.filter(linked).map(e=>({type:'world',id:e.id,title:e.title})),
    ...project.proposals.filter(p=>linked(p.entry)).map(p=>({type:'world_proposal',id:p.id,title:p.entry.title}))]
}

export function worldStudioSources(project){
  const row=(type,id,title,body)=>({type,id,title,body,kind:worldSourceKinds[type],lane:'world'})
  return [
    ...project.topics.map(t=>row('world_topic',t.id,t.title,joined(t.question,t.constraints,t.options,t.decisions,t.rejected,t.openQuestions))),
    ...(project.designSkills||[]).map(s=>row('world_skill',s.id,s.title,s.instructions)),
    ...project.proposals.map(p=>row('world_proposal',p.id,p.entry.title,joined(p.entry.body,p.reason))),
  ]
}

export function worldLocations(project,type,id){
  const {nodes,edges}=project.canvas
  const byNode=new Map(nodes.map(n=>[n.id,n])),byEdge=new Map(edges.map(e=>[e.id,e]))
  const path=n=>{
    const names=[],seen=new Set()
    while(n&&!seen.has(n.id)){
      seen.add(n.id);names.unshift(n.title)
      if(!n.parentId&&n.spaceId){const e=byEdge.get(n.spaceId);if(e)names.unshift((byNode.get(e.from)?.title||'')+' · '+(byNode.get(e.to)?.title||''))}
      n=byNode.get(n.parentId)
    }
    return names.join(' / ')
  }
  const entry=type==='world'?project.entries.find(e=>e.id===id):type==='world_proposal'?project.proposals.find(p=>p.id===id)?.entry:null
  const origins=new Map(worldCanvasOrigins(entry,project.canvas).map(o=>[o.id,o]))
  const cards=nodes.filter(n=>n.source?.type===type&&n.source.id===id||origins.has(n.id))
  const ids=new Set(cards.map(n=>n.id))
  const relations=type==='world'?(project.relationProposals||[]).filter(r=>[r.relation.source,r.relation.from,r.relation.to].includes(id)):[]
  const evidenceEdges=new Set(relations.filter(r=>r.status==='approved'&&r.edgeId).map(r=>r.edgeId))
  const wires=edges.filter(e=>ids.has(e.from)||ids.has(e.to)||evidenceEdges.has(e.id)||origins.has(e.id)).map(e=>({id:e.id,title:e.label||'关联',from:path(byNode.get(e.from)),to:path(byNode.get(e.to)),...(origins.get(e.id)?.spans?{spans:origins.get(e.id).spans}:{})}))
  return {cards:cards.map(n=>({id:n.id,title:n.title,path:path(n),isOrigin:origins.has(n.id),...(origins.get(n.id)?.spans?{spans:origins.get(n.id).spans}:{})})),edges:wires,relations:relations.map(row=>({id:row.id,status:row.status,title:row.relation.label,...(row.status==='approved'?{edgeState:worldRelationEdge(project,row).state}:{})})),missing:[...origins.values()].filter(o=>!byNode.has(o.id)&&!byEdge.has(o.id))}
}

export function searchWorldProject(project,versions,query,{offset=0,limit=40,confirmedOnly=false}={}){
  const needle=norm(query).trim()
  const items=[];let total=0
  const add=(type,id,title,kind,fields)=>{
    if(needle&&![title,id,kind,...fields].some(text=>text&&norm(text).includes(needle)))return
    if(total>=offset&&items.length<limit)items.push({type,id,title,kind})
    total++
  }
  const entries=new Map(project.entries.map(e=>[e.id,e])),sources=worldStudioSources(project)
  const sourceMap=new Map(sources.map(s=>[s.type+':'+s.id,s]))
  const available=source=>source?.type!=='world'||!confirmedOnly||entries.get(source.id)?.status==='confirmed'
  const visible=id=>!confirmedOnly||entries.get(id)?.status==='confirmed'
  for(const e of project.entries)if(visible(e.id))add('world',e.id,e.title,worldSourceKinds.world,[e.aliases,e.body,e.scope,e.category,e.time,e.knowledge,e.source,e.citation?.quote])
  for(const s of sources)add(s.type,s.id,s.title,s.kind,[s.body])
  for(const r of project.relationProposals||[])if([r.relation.from,r.relation.to,r.relation.source].every(visible))add('relation',r.id,r.relation.label,'关系提案',[r.relation.quote,...[r.relation.from,r.relation.to,r.relation.source].map(id=>entries.get(id)?.title)])
  const nodes=new Map(project.canvas.nodes.map(n=>[n.id,n]))
  for(const n of nodes.values()){
    if(!available(n.source))continue
    const s=n.source?.type==='world'?entries.get(n.source.id):sourceMap.get(n.source?.type+':'+n.source?.id)
    add('node',n.id,n.title,'画布卡片',[n.body,n.kind,s?.title,s?.aliases,s?.body])
  }
  for(const e of project.canvas.edges){
    const from=nodes.get(e.from),to=nodes.get(e.to)
    if(available(from?.source)&&available(to?.source))add('edge',e.id,e.label||'关联','画布连线',[e.body,e.notes?.from,e.notes?.to,e.entryTitles?.from,e.entryTitles?.to,from?.title,to?.title])
  }
  for(const v of versions)add('version',v.id,v.title,'命名快照',[])
  return {items,offset,total,nextOffset:offset+items.length<total?offset+items.length:null}
}
