// Keep the direction of an author's link: a source cited by a card and text
// generated from that card have different meanings, even for the same item.
export function equalSource(a,b){
  return !!a && !!b && a.type===b.type && a.id===b.id && (a.chapterId||'')===(b.chapterId||'')
}

export function* canvasMappings(book){
  for(const node of book.canvas?.nodes||[]){
    if(node.source)yield {item:node.id,source:node.source,role:'资料引用'}
  }
  for(const link of book.canvasTextLinks?.imports||[]){
    for(const part of link.parts){
      const source={...link.source,field:link.source.type==='chapters'?'scene.brief':'body',
        start:part.start,end:part.end,fragmentHash:part.hash}
      yield {item:part.nodeId,source,role:'原文片段'}
    }
  }
  for(const link of book.canvasTextLinks?.exports||[]){
    const source={type:link.type,id:link.recordId,field:link.type==='chapters'?'scene.brief':'body'}
    for(const id of link.nodeIds)yield {item:id,source,role:'画布生成的文字'}
  }
  for(const task of book.worldRelations?.requests||[])for(const p of task.proposals||[]){
    if(p.status==='accepted' && p.edgeId)yield {item:p.edgeId,source:{...task.source,start:p.start,end:p.end,quote:p.quote},role:'连线依据'}
  }
}

export function canvasSourceLinks(book,ref){
  const matches=new Map()
  for(const row of canvasMappings(book)){
    if(!equalSource(row.source,ref))continue
    if(ref.field){
      const field=row.source.field||(row.source.type==='chapters'?'':'body')
      if(field!==(ref.field==='brief'?'scene.brief':ref.field))continue
    }
    if(!matches.has(row.item))matches.set(row.item,new Set())
    matches.get(row.item).add(row.role)
  }
  const result=[]
  const objects=new Map([...(book.canvas?.nodes||[]),...(book.canvas?.edges||[])].map(r=>[r.id,r]))
  for(const [kind,items] of [['node',book.canvas?.nodes],['edge',book.canvas?.edges]]){
    for(const item of items||[])if(matches.has(item.id)){
      const path=[],seen=new Set()
      for(let n=objects.get(item.parentId||item.spaceId);n&&!seen.has(n.id);n=objects.get(n.parentId||n.spaceId)){
        seen.add(n.id);path.unshift(n.title||n.label)
      }
      if(kind==='edge')path.push([objects.get(item.from)?.title,objects.get(item.to)?.title].filter(Boolean).join(' · '))
      result.push({id:item.id,kind,label:item.title||item.label,role:[...matches.get(item.id)].join('、'),path:path.join(' / ')||'主画布'})
    }
  }
  return result
}

export function canvasItemSources(book,itemId){
  if(!(book.canvas?.nodes||[]).some(n=>n.id===itemId)&&!(book.canvas?.edges||[]).some(e=>e.id===itemId))return []
  const rows=[],seen=new Set()
  for(const row of canvasMappings(book))if(row.item===itemId){
    const key=JSON.stringify([row.role,row.source.type,row.source.id,row.source.chapterId,row.source.start,row.source.end])
    if(seen.has(key))continue
    seen.add(key)
    const {type,id,chapterId}=row.source
    const title=type==='chapters'?book.chapters?.find(c=>c.id===id)?.title:book.records?.[type]?.find(r=>r.id===id)?.title
    const stage=chapterId&&book.chapters?.find(c=>c.id===chapterId)?.title
    rows.push({...row.source,label:[title||id,stage].filter(Boolean).join(' · '),role:row.role})
  }
  return rows
}
