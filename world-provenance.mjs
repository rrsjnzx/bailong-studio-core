function entriesWithOrigins(project){
  const rows=project.entries.map(entry=>[JSON.stringify(['entry',entry.id]),entry])
  for(const p of project.proposals)for(const [slot,entry] of [['draft',p.entry],['before',p.before],['original',p.original?.entry]]){
    if(entry)rows.push([JSON.stringify([p.id,slot,entry.id]),entry])
  }
  return rows.filter(([,entry])=>entry.canvasOrigin)
}

// Old binaries can continue writing their card and origin format. Keep the
// extra fields in immutable, versioned parts alongside the actual document.
export function separateWorldProvenance(project){
  const aliases=[],records=[],origins=[],unique=new Map()
  for(const n of project.canvas.nodes)if(n.source&&n.displayTitle){
    aliases.push([n.id,n.source.type,n.source.id,n.displayTitle])
    delete n.displayTitle
  }
  for(const [key,entry] of entriesWithOrigins(project)){
    const origin=entry.canvasOrigin
    if(!origin.edges?.length&&!origin.nodes.some(n=>n.spans?.length))continue
    const data=JSON.stringify(origin)
    if(!unique.has(data)){unique.set(data,origins.length);origins.push(origin)}
    records.push([key,unique.get(data)])
    entry.canvasOrigin={nodes:origin.nodes.map(({id,title})=>({id,title}))}
  }
  return aliases.length||records.length?JSON.stringify({aliases,records,origins}):''
}

export function restoreWorldProvenance(project,metadata){
  const aliases=new Map(metadata.aliases.map(([id,type,source,title])=>[id,{type,source,title}]))
  for(const n of project.canvas.nodes){
    const alias=aliases.get(n.id)
    if(alias&&n.source?.type===alias.type&&n.source.id===alias.source){n.title=alias.title;n.displayTitle=alias.title}
  }
  const bySlot=new Map(metadata.records),approved=new Map()
  for(const p of project.proposals)if(p.status==='approved'&&p.entry?.canvasOrigin){
    const i=bySlot.get(JSON.stringify([p.id,'draft',p.entry.id]))
    if(i!==undefined)approved.set(p.entry.id,i)
  }
  for(const [key,entry] of entriesWithOrigins(project)){
    // An older client may have approved a pending proposal. Its new
    // world entry inherits the captured provenance of that exact proposal.
    const i=bySlot.get(key)??(key===JSON.stringify(['entry',entry.id])?approved.get(entry.id):undefined)
    const baseline=entry.canvasOrigin.nodes,origin=metadata.origins[i]
    if(origin&&origin.nodes.length===baseline.length&&origin.nodes.every((n,j)=>n.id===baseline[j].id&&n.title===baseline[j].title)){
      entry.canvasOrigin=structuredClone(origin)
    }
  }
}
