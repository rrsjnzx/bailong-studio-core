// Screen coordinates are kept separate from the order and meaning of a story.
const columnGap = 116
const rowGap = 66
const padding = 32
const overlaps = (a, b, gap = 0) => a.x < b.x+b.w+gap && a.x+a.w+gap > b.x && a.y < b.y+b.h+gap && a.y+a.h+gap > b.y

export function arrangeCards(cards, obstacles, mode, viewportWidth, edges = [], viewportHeight=520) {
  if (!cards.length) return []
  const x0 = Math.min(...cards.map(c => c.x)), y0 = Math.min(...cards.map(c => c.y))
  const width = Math.max(...cards.map(c => c.w)), height = Math.max(...cards.map(c => c.h))
  let columns = Math.max(1, Math.min(6, Math.floor((viewportWidth - 2*padding + columnGap)/(width + columnGap))))
  const byPosition = [...cards].sort((a,b) => a.y-b.y || a.x-b.x)
  let ordered = byPosition
  if (mode === 'top') ordered = [...cards].sort((a,b) => a.x-b.x || a.y-b.y)
  if (mode === 'story') {
    const plot = cards.filter(c => c.lane !== 'world').sort((a,b) =>
      (a.chapterOrder ?? Infinity)-(b.chapterOrder ?? Infinity) ||
      (a.narrativeOrder ?? Infinity)-(b.narrativeOrder ?? Infinity) ||
      (a.storyOrder ?? Infinity)-(b.storyOrder ?? Infinity))
    const world = new Map(cards.filter(c => c.lane === 'world').map(c => [c.id,c]))
    const neighbors = new Map()
    for (const {from,to} of edges) {
      if (!neighbors.has(from)) neighbors.set(from,[])
      if (!neighbors.has(to)) neighbors.set(to,[])
      neighbors.get(from).push(to); neighbors.get(to).push(from)
    }
    // Visit world clusters attached to early plot points first, then standalone clusters.
    const related = []
    for (const first of [...plot.map(c => c.id), ...world.keys()]) {
      const queue = [first]
      if (world.has(first)) { related.push(world.get(first)); world.delete(first) }
      for (let i=0; i<queue.length; i++) {
        for (const next of neighbors.get(queue[i]) || []) {
          if (!world.has(next)) continue
          related.push(world.get(next)); world.delete(next); queue.push(next)
        }
      }
    }
    ordered = [...plot,...related]
  }
  const plotCount=ordered.filter(c=>c.lane!=='world').length,worldCount=ordered.length-plotCount
  const separateLanes=mode==='story' && Math.min(plotCount,worldCount)>=2
  if(mode==='grid'||mode==='story'){
    let best=Infinity
    for(let count=1;count<=Math.min(ordered.length,Math.max(12,columns));count++){
      const rows=separateLanes&&count<ordered.length?Math.ceil(plotCount/count)+Math.ceil(worldCount/count):Math.ceil(ordered.length/count)
      const w=count*width+(count-1)*columnGap,h=rows*height+(rows-1)*rowGap
      const fit=Math.min((viewportWidth-32)/w,(viewportHeight-32)/h)
      // Prefer a legible zoom and a footprint close to the available canvas shape.
      const score=1/Math.max(.0001,fit)+.10*Math.abs(Math.log((w/h)/(viewportWidth/viewportHeight)))+.01*count
      if(score<best){best=score;columns=count}
    }
  }
  let slot = 0, nextX = x0, nextY = y0, previousLane = ''
  const positions = []
  for (const card of ordered) {
    if (separateLanes && columns<ordered.length && previousLane && previousLane !== card.lane) slot = Math.ceil(slot/columns)*columns
    previousLane = card.lane
    let x = x0, y = y0
    if (mode === 'left') y = Math.max(card.y,nextY)
    if (mode === 'top') x = Math.max(card.x,nextX)
    for (;;) {
      if (mode === 'grid' || mode === 'story') {
        x = x0 + slot%columns*(width+columnGap)
        y = y0 + Math.floor(slot/columns)*(height+rowGap)
        slot++
      }
      const block = obstacles.find(other => overlaps({x,y,w:card.w,h:card.h},other,20))
      if (!block) break
      if (mode === 'left') y = block.y+block.h+rowGap
      if (mode === 'top') x = block.x+block.w+columnGap
    }
    nextX = x+card.w+columnGap; nextY = y+card.h+rowGap
    positions.push({id:card.id,x:Math.round(x),y:Math.round(y)})
  }
  return positions
}

const distance = (a,b) => Math.abs(a.x-b.x)+Math.abs(a.y-b.y)
const point = (x,y) => ({x,y})
const endGap = 14

function port(rect,side,offset) {
  const {x,y,w,h} = rect
  const horizontal = side === 'left' || side === 'right'
  const sign = side === 'right' || side === 'bottom' ? 1 : -1
  const span = Math.max(0,(horizontal ? h : w)/2-12)
  const shift = Math.max(-span,Math.min(span,offset))
  const tip = horizontal ? point(x+(sign>0?w:0),y+h/2+shift) : point(x+w/2+shift,y+(sign>0?h:0))
  const exit = point(tip.x+(horizontal?sign*endGap:0),tip.y+(horizontal?0:sign*endGap))
  return {tip,exit}
}

function cleanPath(points) {
  const result = []
  for (const p of points) {
    const last = result.at(-1)
    if (last && !distance(last,p)) continue
    const prev = result.at(-2)
    if (prev && (prev.x===last.x && last.x===p.x || prev.y===last.y && last.y===p.y) &&
      distance(prev,p)===distance(prev,last)+distance(last,p)) result.pop()
    result.push(p)
  }
  return result
}

function blocked(a,b,rect,margin=0) {
  const x=rect.x-margin, y=rect.y-margin, right=rect.x+rect.w+margin, bottom=rect.y+rect.h+margin
  if (a.x===b.x) return a.x>x && a.x<right && Math.max(a.y,b.y)>y && Math.min(a.y,b.y)<bottom
  return a.y>y && a.y<bottom && Math.max(a.x,b.x)>x && Math.min(a.x,b.x)<right
}

// A busy cluster can require more than one detour. Walk the free corridors formed
// by the nearby card borders when the simple routes all intersect an obstacle.
function corridorRoute(a,b,rects,spread) {
  const sides=['left','right','top','bottom']
  const ports=r=>sides.map(side=>port(r,side,spread)).filter(({tip,exit})=>
    exit.x>=3 && exit.y>=3 && rects.every(other=>other===r||!blocked(tip,exit,other,6)))
  const starts=ports(a),ends=ports(b)
  if(!starts.length||!ends.length)return null
  const bounds={x:Math.min(a.x,b.x)-300,y:Math.min(a.y,b.y)-230}
  bounds.w=Math.max(a.x+a.w,b.x+b.w)+300-bounds.x;bounds.h=Math.max(a.y+a.h,b.y+b.h)+230-bounds.y
  const nearby=rects.filter(r=>overlaps(r,bounds,8))
  function axis(key,size) {
    const coords=nearby.flatMap(r=>[r[key]-8,r[key]+r[size]+8])
    coords.push(...[...starts,...ends].map(p=>p.exit[key]))
    return [...new Set(coords.filter(v=>v>=3))].sort((x,y)=>x-y)
  }
  const xs=axis('x','w'),ys=axis('y','h')
  const toKey=p=>ys.indexOf(p.y)*xs.length+xs.indexOf(p.x)
  const pt=id=>point(xs[id%xs.length],ys[Math.floor(id/xs.length)])
  const goal=new Map(ends.map(p=>[toKey(p.exit),p.tip]))
  const source=new Map(starts.map(p=>[toKey(p.exit),p.tip]))
  const previous=new Map(),queue=[...source.keys()]
  for(const id of queue)previous.set(id,-1)
  const rowTests=new Map(),columnTests=new Map()
  function clear(p,q){
    const horizontal=p.y===q.y,cache=horizontal?rowTests:columnTests
    const key=horizontal?'y':'x',size=horizontal?'h':'w',v=p[key]
    if(!cache.has(v))cache.set(v,rects.filter(r=>v>r[key]-6 && v<r[key]+r[size]+6))
    return cache.get(v).every(r=>!blocked(p,q,r,6))
  }
  for(let i=0;i<queue.length && i<24000;i++){
    const id=queue[i],ix=id%xs.length,iy=Math.floor(id/xs.length),here=pt(id)
    if(goal.has(id)){
      const result=[goal.get(id)]
      let cur=id
      while(previous.get(cur)!==-1){result.push(pt(cur));cur=previous.get(cur)}
      result.push(pt(cur),source.get(cur));return cleanPath(result.reverse())
    }
    const adjacent=[]
    if(ix>0)adjacent.push(id-1)
    if(ix<xs.length-1)adjacent.push(id+1)
    if(iy>0)adjacent.push(id-xs.length)
    if(iy<ys.length-1)adjacent.push(id+xs.length)
    for(const next of adjacent){
      if(previous.has(next)||!clear(here,pt(next)))continue
      previous.set(next,id);queue.push(next)
    }
  }
  return null
}

export function routeWire(a,b,rects,order=0) {
  const cx=a.x+a.w/2, cy=a.y+a.h/2, dx=b.x+b.w/2-cx, dy=b.y+b.h/2-cy
  const horizontal = Math.abs(dx)/Math.max(a.w,b.w) >= Math.abs(dy)/Math.max(a.h,b.h)
  const h1=dx>=0?'right':'left', h2=dx>=0?'left':'right', v1=dy>=0?'bottom':'top', v2=dy>=0?'top':'bottom'
  const pairs = horizontal ? [[h1,h2],['top','top'],['bottom','bottom'],[v1,v2],[h1,v2],[v1,h2]] :
    [[v1,v2],['left','left'],['right','right'],[h1,h2],[v1,h2],[h1,v2]]
  const spread = order%2===1 ? Math.ceil(order/2)*16 : -Math.ceil(order/2)*16
  const nearby = rects.filter(r => r!==a && r!==b && r.x+r.w>=Math.min(a.x,b.x)-60 && r.x<=Math.max(a.x+a.w,b.x+b.w)+60 &&
    r.y+r.h>=Math.min(a.y,b.y)-60 && r.y<=Math.max(a.y+a.h,b.y+b.h)+60)
  const middleX=(cx+b.x+b.w/2)/2, middleY=(cy+b.y+b.h/2)/2
  const clearance=24+Math.min(48,Math.abs(spread))
  function channels(axis,size,middle) {
    const values=[...new Set(nearby.flatMap(r=>[r[axis]-clearance,r[axis]+r[size]+clearance]))]
    values.sort((x,y)=>Math.abs(x-middle)-Math.abs(y-middle))
    // Bound the set for a crowded canvas; outside lanes are always candidates.
    const lo=Math.min(a[axis],b[axis],...nearby.map(r=>r[axis]))-clearance
    const hi=Math.max(a[axis]+a[size],b[axis]+b[size],...nearby.map(r=>r[axis]+r[size]))+clearance
    return [...new Set([middle,lo,hi,...values.slice(0,8)])]
  }
  const xs=channels('x','w',middleX),ys=channels('y','h',middleY)
  let best=null, bestCost=Infinity
  for (const [from,to] of pairs) {
    const start=port(a,from,spread),end=port(b,to,spread),p=start.exit,q=end.exit
    function candidate(inner) {
      const points=cleanPath([start.tip,p,...inner,q,end.tip])
      const total=points.slice(1).reduce((sum,t,i)=>sum+distance(points[i],t),0)
      let cost=total+Math.max(0,points.length-2)*12
      if (cost>=bestCost) return
      for (let i=1;i<points.length;i++) {
        const prev=points[i-1],next=points[i]
        if (prev.x<4 || prev.y<4 || next.x<4 || next.y<4) cost+=250000
        // Obstacle rows include off-corridor cards when a path takes an outside lane.
        if (blocked(prev,next,a) || blocked(prev,next,b)) cost+=2000000
        for (const r of rects) {
          if (r!==a && r!==b && blocked(prev,next,r,6)) cost+=1000000
          if (cost>=bestCost) return
        }
        if (cost>=bestCost) return
      }
      best=points; bestCost=cost
    }
    if (p.x===q.x || p.y===q.y) candidate([])
    candidate([point(p.x,q.y)]); candidate([point(q.x,p.y)])
    for (const x of xs) candidate([point(x,p.y),point(x,q.y)])
    for (const y of ys) candidate([point(p.x,y),point(q.x,y)])
    if (bestCost===Math.abs(start.tip.x-end.tip.x)+Math.abs(start.tip.y-end.tip.y) && from===pairs[0][0] && to===pairs[0][1]) break
  }
  return bestCost>=250000 ? corridorRoute(a,b,rects,spread)||best : best
}

export function roundedWire(points) {
  let path='M'+points[0].x+' '+points[0].y
  for (let i=1;i<points.length-1;i++) {
    const a=points[i-1], b=points[i], c=points[i+1]
    const entering=distance(a,b),leaving=distance(b,c),r=Math.min(9,entering/2,leaving/2)
    const x1=b.x+(a.x-b.x)*r/entering,y1=b.y+(a.y-b.y)*r/entering
    const x2=b.x+(c.x-b.x)*r/leaving,y2=b.y+(c.y-b.y)*r/leaving
    path+=' L'+x1+' '+y1+' Q'+b.x+' '+b.y+' '+x2+' '+y2
  }
  return path+' L'+points.at(-1).x+' '+points.at(-1).y
}

export function wireLabel(points,width,occupied) {
  const h=23
  const segments=points.slice(1).map((p,i)=>({from:points[i],to:p,length:distance(points[i],p)}))
  segments.sort((a,b)=>b.length-a.length)
  for (const gap of [0,20,-20,40,-40,70,-70,104,-104,142,-142,190,-190,245,-245]) {
    for (const {from,to} of segments) {
      for (const t of [.5,.3,.7]) {
        const anchor=point(from.x+(to.x-from.x)*t,from.y+(to.y-from.y)*t)
        const x=from.x===to.x?Math.max(width/2+4,anchor.x+gap):anchor.x
        const y=from.y===to.y?Math.max(h/2+4,anchor.y+gap):anchor.y
        const rect={x:x-width/2,y:y-h/2,w:width,h}
        if (rect.x<3 || rect.y<3 || occupied.some(r=>overlaps(rect,r,3))) continue
        if(occupied.some(r=>blocked(anchor,{x,y},r,1)))continue
        return {x,y,rect,anchor,leader:distance(anchor,{x,y})>15}
      }
    }
  }
  // A dense cluster can occupy every nearby label slot. Keep its title outside the cluster.
  const anchor=segments.length?segments[0].from:points[0]
  const x=Math.max(width/2+4,anchor.x), y=Math.max(anchor.y,...occupied.map(r=>r.y+r.h))+22
  return {x,y,rect:{x:x-width/2,y:y-h/2,w:width,h},anchor,leader:false}
}

export function fitScale(width,height,availableWidth,availableHeight) {
  return Math.min(1, Math.max(1,availableWidth-40)/Math.max(1,width), Math.max(1,availableHeight-40)/Math.max(1,height))
}
