import { routeWire, roundedWire, wireLabel } from './canvas-layout.js'

const PAGE_SIZE = 12
const html = value => String(value ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const attribute = (group,edge='') => `data-group="${html(group.key)}" data-id="${html(edge)}"`
const titleOf = (anchor,real,node) => anchor.kind==='boundary' && real ? node(real)?.title || anchor.title : anchor.title

export function wireList(groups) {
  if (!groups.length) return ''
  return `<details class="nc-list-wires"><summary>本层连线 · ${groups.reduce((total,g)=>total+g.members.length,0)}</summary><div>${groups.map(group=>{
    const many=group.members.length>1, edge=group.members[0].edge
    const text=many?`${group.members.length} 条关系`:edge.label
    return `<button type="button" data-nc="${many?'wire-expand':'wire-detail'}" ${attribute(group,many?'':edge.id)}><small>${html(group.from.title)} · ${html(group.to.title)}</small><strong>${html(text)}</strong></button>`
  }).join('')}</div></details>`
}

// Keep unrelated wires, labels and boundary markers stable while the pointer
// moves. The full obstacle-aware layout is calculated again on drop.
export function prepareWireDrag(svg,labels,routes,ids){
  const lines=svg.querySelectorAll('.nc-wire'),tags=labels.querySelectorAll('.nc-wire-tag')
  const previews=[]
  const distance=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y)
  for(const [i,{from,to,points,mark}] of routes.entries()){
    const start=Number(ids.has(from)),end=Number(ids.has(to))
    if(!start&&!end)continue
    const lengths=[0]
    let anchor=0
    for(let j=1;j<points.length;j++){
      const a=points[j-1],b=points[j],segment=distance(a,b)
      if(distance(a,mark.anchor)+distance(mark.anchor,b)===segment)anchor=lengths[j-1]+distance(a,mark.anchor)
      lengths.push(lengths[j-1]+segment)
    }
    const weight=len=>start+(end-start)*len/(lengths.at(-1)||1)
    const line=lines[i],hit=line.nextElementSibling,tag=tags[i],leader=mark.leader?hit.nextElementSibling:null
    const dots=[]
    for(let dot=tag.nextElementSibling;dot?.classList.contains('nc-end-dot');dot=dot.nextElementSibling){
      const first=dot.dataset.end==='from'
      if(first?start:end)dots.push({dot,point:first?points[0]:points.at(-1)})
    }
    previews.push({points,weights:lengths.map(weight),line,hit,mark,tag,labelWeight:weight(anchor),leader,dots})
  }
  return ({x,y})=>{
    for(const {points,weights,line,hit,mark,tag,labelWeight,leader,dots} of previews){
      const vertices=points.map((p,i)=>({x:p.x+x*weights[i],y:p.y+y*weights[i]}))
      const path=roundedWire(vertices.filter((p,i)=>!i||p.x!==vertices[i-1].x||p.y!==vertices[i-1].y))
      line.setAttribute('d',path);hit.setAttribute('d',path)
      const dx=x*labelWeight,dy=y*labelWeight
      tag.style.left=mark.x+dx+'px';tag.style.top=mark.y+dy+'px'
      if(leader)leader.setAttribute('transform',`translate(${dx} ${dy})`)
      for(const {dot,point} of dots){dot.style.left=point.x+x+'px';dot.style.top=point.y+y+'px'}
    }
  }
}

// Card coordinates remain author-owned. Only the endpoint markers below are
// temporary layout objects, scoped to this particular frame of the canvas.
export function drawConnectionMap({groups,positions,node,laneOf,expanded,selected,page,width,measure}) {
  const rects=[...positions.values()], pins=new Map(), strokes=[]
  const rightmost=rects.reduce((end,r)=>Math.max(end,r.x+r.w),0)
  const bottom=rects.reduce((end,r)=>Math.max(end,r.y+r.h),0)
  const rail=Math.max(width-9,rightmost?rightmost+238:270)
  const pinWidthLimit=!positions.size && width<460?Math.floor((rail-76)/2):224
  const horizontalGap=width<540?8:32
  let leftSlot=0
  function endpoint(anchor,realId,group,edge) {
    if (anchor.kind==='card') return positions.get(anchor.id)
    const outside=anchor.kind==='boundary'
    const id=JSON.stringify(outside?[anchor.kind,group.key,realId]:[anchor.kind,anchor.id])
    if (pins.has(id)) return pins.get(id)
    const title=titleOf(anchor,realId,node)
    const lane=laneOf(realId||anchor.id)
    const caption=outside?(lane==='world'?'画布外 · 世界线':lane==='plot'?'画布外 · 剧情线':'画布外')
      :anchor.kind==='inherited'?'来自上层':'当前卡片'
    const w=Math.min(pinWidthLimit,outside?Math.min(192,Math.max(119,Math.ceil(measure(title))+37)):Math.max(145,Math.ceil(measure(title))+45))
    const h=outside?49:59
    const pin={x:outside?rail-w:horizontalGap,y:outside?30:Math.max(48,bottom+30)+leftSlot++*81,w,h,anchor,realId,group,edge,caption,title,outside,wants:[]}
    pins.set(id,pin);rects.push(pin)
    return pin
  }
  for(const group of groups) {
    const isOpen=group.members.length>1 && group.key===expanded
    const bundled=group.members.length>1 && !isOpen
    const members=bundled?[null]:isOpen?group.members.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE):group.members
    for(const member of members) {
      const record=member?.edge
      const from=endpoint(member?.from||group.from,record?.from,group,record)
      const to=endpoint(member?.to||group.to,record?.to,group,record)
      if(!from || !to)continue
      if(from.outside)from.wants.push(to)
      if(to.outside)to.wants.push(from)
      strokes.push({group,record,from,to,isOpen,bundled})
    }
  }
  // Keep terminals close to their local cards and place terminal labels in
  // distinct vertical slots even when many branches lead to the same peer.
  const terminals=[...pins.values()].filter(pin=>pin.outside)
  for(const pin of terminals) {
    const local=pin.wants[0]
    pin.y=local?Math.max(38,local.y+(local.h-pin.h)/2):38
  }
  terminals.sort((a,b)=>a.y-b.y)
  let nextY=38
  for (const pin of terminals) {pin.y=Math.max(nextY,pin.y);nextY=pin.y+pin.h+13}

  const arrow=(id,refX)=>`<marker id="${id}" viewBox="0 0 10 10" refX="${refX}" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="var(--nc-edge)" stroke-width="1.7"/></marker>`
  const tags=[], svg=['<defs>'+arrow('nc-arrowhead',9)+arrow('nc-branch-arrow',17)+'</defs>']
  const routes=[],cardIds=new Map([...positions].map(([id,rect])=>[rect,id]))
  const occupied=[...rects]
  let minX=Infinity,minY=Infinity,maxX=0,maxY=0
  function include(x,y,w=0,h=0) {minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x+w);maxY=Math.max(maxY,y+h)}
  for(const r of rects)include(r.x,r.y,r.w,r.h)
  if(terminals.length) {
    const y=terminals[0].y-13, end=terminals.at(-1).y+terminals.at(-1).h+13
    svg.push(`<path class="nc-perimeter" d="M${rail-7} ${y} H${rail} V${end} H${rail-7}"/>`)
    include(rail-7,y,7,end-y)
  }
  // Long routes can share an entire short connection as an entrance or exit.
  // Draw them first so its own stroke still receives taps beside its label.
  const span=({from,to})=>Math.abs(from.x+from.w/2-to.x-to.w/2)+Math.abs(from.y+from.h/2-to.y-to.h/2)
  strokes.sort((a,b)=>span(b)-span(a))
  for(const pin of pins.values()) {
    const mode=!pin.edge?'wire-expand':'wire-detail'
    const title=`${pin.caption} · ${pin.title}`
    const styles=`style="left:${pin.x}px;top:${pin.y}px;width:${pin.w}px;height:${pin.h}px"`
    const content=`<small>${html(pin.caption)}</small><strong>${html(pin.title)}</strong>`
    const cls='nc-frame-pin nc-frame-'+pin.anchor.kind
    tags.push(`<button type="button" class="${cls}" ${styles} data-nc="${mode}" ${attribute(pin.group,pin.edge?.id)} aria-label="查看${html(title)}" title="${html(title)}">${content}</button>`)
  }
  const parallel=new Map()
  for(const {group,record,from,to,isOpen,bundled} of strokes) {
    const count=parallel.get(group.key)||0
    parallel.set(group.key,count+1)
    const points=routeWire(from,to,rects,count)
    if(!points?.length)continue
    const path=roundedWire(points)
    for(const p of points)include(p.x,p.y)
    const direction=record?.direction || (group.mixedDirections?'none':group.direction)
    const marker=isOpen?'nc-branch-arrow':'nc-arrowhead'
    const ends=(['both','forward'].includes(direction)?` marker-end="url(#${marker})"`:'')+(['both','reverse'].includes(direction)?` marker-start="url(#${marker})"`:'')
    const mode=bundled?'wire-expand':'wire-detail'
    const attrs=`data-nc="${mode}" ${attribute(group,record?.id)}`
    const label=bundled?`${group.members.length} 条关系`:record?.label||'关系'
    const allProposed=bundled?group.members.every(m=>m.edge.status==='proposed'):record?.status==='proposed'
    const cls=(allProposed?' nc-proposed':'')+(bundled?' nc-bundled':'')+(record && selected===record.id?' nc-highlight-wire':'')
    svg.push(`<path class="nc-wire${cls}" d="${path}"${ends}/><path ${attrs} class="nc-hit" d="${path}"/>`)
    const title=bundled?`展开 ${group.from.title} 与 ${group.to.title} 的 ${label}`:`${node(record.from)?.title} · ${label} · ${node(record.to)?.title}`
    const tagWidth=Math.min(155,Math.max(48,Math.ceil(measure(label))+(bundled?34:21)))
    const mark=wireLabel(points,tagWidth,occupied)
    routes.push({from:cardIds.get(from),to:cardIds.get(to),points,mark})
    occupied.push(mark.rect);include(mark.rect.x,mark.rect.y,mark.rect.w,mark.rect.h)
    if(mark.leader)svg.push(`<path class="nc-leader" d="M${mark.anchor.x} ${mark.anchor.y} L${mark.x} ${mark.y}"/>`)
    const markCount=bundled?'<span class="nc-bundle-symbol" aria-hidden="true">≋</span>':''
    tags.push(`<button type="button" class="nc-wire-tag ${bundled?'nc-bundle-tag':record?.kind==='module'?'nc-module-tag':''}" ${attrs} style="left:${mark.x}px;top:${mark.y}px;width:${tagWidth}px" title="${html(title)}" aria-label="${html(title)}" ${bundled?'aria-expanded="false"':''}>${markCount}<span>${html(label)}</span></button>`)
    if(isOpen && record) {
      for (const [point,id,rect] of [[points[0],record.from,from],[points.at(-1),record.to,to]]) {
        if(rect.outside || rect.anchor)continue
        const title='预览端点 · '+(node(id)?.title||id)
        tags.push(`<button class="nc-end-dot" type="button" data-end="${id===record.from?'from':'to'}" style="left:${point.x}px;top:${point.y}px" ${attrs} aria-label="${html(title)}" title="${html(title)}"></button>`)
      }
    }
  }
  return {svg:svg.join(''),tags:tags.join(''),routes,bounds:Number.isFinite(minX)?{x:minX,y:minY,w:maxX-minX,h:maxY-minY}:null}
}
