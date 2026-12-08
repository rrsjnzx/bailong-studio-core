import {canvasSearchMatcher,canvasEdgeSearchMatcher} from './canvas-model.js'
import {narrativeTypes} from './narrative-contract.js'
import {searchStoryRecords} from './narrative-sources.js'

export const directoryKinds={'':'全部类型',...narrativeTypes,card:'其他画布卡片',edge:'画布连线'}
const pageSize=30

export function canvasDirectoryPage(books,query,kind,page=0){
  const found=[]
  for(const book of books){
    const graph=book.canvas
    if(!graph)continue
    const stories=kind==='card'||kind==='edge'?[]:searchStoryRecords(book,query,kind)
    for(const node of stories)found.push({book,id:node.id,title:node.title,kind:node.story.type,record:true,matchedEvidence:node.matchedEvidence})
    if(!kind||kind==='card'){
      const matches=canvasSearchMatcher(book,query,{includeStories:false})
      for(const node of graph.nodes)if(!node.story&&matches(node))found.push({book,id:node.id,title:node.title,kind:'card'})
    }
    if(!kind||kind==='edge'){
      const matches=canvasEdgeSearchMatcher(book,query)
      for(const edge of graph.edges)if(matches(edge))found.push({book,id:edge.id,title:edge.label,kind:'edge'})
    }
  }
  const last=Math.max(0,Math.ceil(found.length/pageSize)-1)
  const current=Math.min(Math.max(page,0),last)
  return {rows:found.slice(current*pageSize,(current+1)*pageSize),total:found.length,current,last}
}

export function renderCanvasDirectory(result,html){
  if(!result.total)return '<p class="empty">没有符合条件的线索或画布记录。</p>'
  const grouped=new Map()
  for(const row of result.rows){
    if(!grouped.has(row.book))grouped.set(row.book,[])
    grouped.get(row.book).push(row)
  }
  const groups=Array.from(grouped,([book,rows])=>`<section class="center-book"><h2>${html(book.project.title)}</h2>
    <div class="center-records">${rows.map(r=>{
      const attrs=`data-book="${html(book.id)}" data-id="${html(r.id)}"`
      const matched=r.matchedEvidence||[]
      const labels=matched.slice(0,3).map(e=>e.direct?'本记录的依据':'关联依据来自「'+e.ownerTitle+'」')
      const evidence=matched.length?`<small class="directory-evidence">${html(labels.join(' · '))}${matched.length>3?' 等 '+matched.length+' 项':''}</small>`:''
      return `<article class="record"><div><strong>${html(r.title)}</strong><small class="directory-kind">${html(directoryKinds[r.kind])}</small>${evidence}</div><div class="left-actions">${r.record?`<button class="btn plain small" type="button" data-action="center-story" ${attrs}>查看记录</button>`:''}<button class="btn plain small" type="button" data-action="center-canvas" ${attrs}>在画布定位</button></div></article>`
    }).join('')}</div></section>`).join('')
  const nav=result.last?`<nav class="left-actions" aria-label="线索分页"><button type="button" class="btn outline small" data-action="center-turn" data-id="${result.current-1}" ${result.current?'':'disabled'}>上一页</button><small>${result.current+1} / ${result.last+1} · 共 ${result.total} 项</small><button type="button" class="btn outline small" data-action="center-turn" data-id="${result.current+1}" ${result.current<result.last?'':'disabled'}>下一页</button></nav>`:''
  return groups+nav
}
