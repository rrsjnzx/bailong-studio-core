import { connectionLane, connectionPath } from './canvas-connections.js'
import { occurrenceLabels } from './canvas-model.js'

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]))
const relationStatus = {plan:'计划中', proposed:'AI 提案', confirmed:'已确认'}
const pageSize = 12

export function wireEndpointChoices(graph, lanes) {
  const rows = graph.nodes.map(node => {
    const path = connectionPath(graph,node.id).join(' / ')
    return {id:node.id, label:lanes[connectionLane(graph,node.id)]+' · '+path}
  })
  const counts = new Map()
  for (const row of rows) counts.set(row.label,(counts.get(row.label) || 0)+1)
  return Object.fromEntries(rows.map(({id,label}) => [id,counts.get(label)>1 ? label+' · '+id : label]))
}

function detailButton(action, label, key, value) {
  const attribute = key ? ' data-'+key+'="'+escape(value)+'"' : ''
  return '<button class="nc-btn nc-inspect-action" type="button" data-nc="'+action+'"'+attribute+'>'+escape(label)+'</button>'
}

function excerpt(text, length = 120) {
  const value = (text || '').trim()
  if (value.length <= length) return value
  const part = Array.from(value.slice(0,2*length+2))
  return part.length>length ? part.slice(0,length).join('')+'…' : value
}

function endpoint(book, node, anchor, role, chapters) {
  const path = connectionPath(book.canvas,node.id)
  const lane = connectionLane(book.canvas,node.id)
  const parentPath = [lane === 'world' ? '世界线' : '剧情线', ...path.slice(0,-1)].join(' / ')
  const timing = node.timing || {}
  const details = [chapters.get(timing.chapterId),occurrenceLabels[timing.occurrence],
    timing.storyOrder && '故事 '+timing.storyOrder,timing.narrativeOrder && '叙述 '+timing.narrativeOrder].filter(Boolean)
  const copy = excerpt(node.body || node.arc?.stateChange || node.arc?.action || '')
  const inherited = anchor.kind === 'inherited' ? '<small class="nc-inspect-origin">来自上层 · '+escape(anchor.title)+'</small>' : ''
  return `<div class="nc-inspect-end" data-lane="${escape(lane)}">
    <div class="nc-inspect-end-top"><small>${role} · ${escape(node.kind)}</small>${inherited}</div>
    <button type="button" class="nc-inspect-destination" data-nc="wire-jump" data-id="${escape(node.id)}" title="${escape(path.join(' / '))}" aria-label="打开端点 · ${escape(path.join(' / '))}"><strong>${escape(node.title)}</strong><span>跳转</span></button>
    ${parentPath ? '<span class="nc-inspect-path">'+escape(parentPath)+'</span>' : ''}
    ${details.length ? '<small class="nc-inspect-stage">'+details.map(escape).join(' · ')+'</small>' : ''}
    ${copy ? '<details class="nc-endpoint-excerpt"><summary>卡片摘录</summary><p>'+escape(copy)+'</p></details>' : ''}
  </div>`
}

function memberMarkup(book, member, byId, chapters, full) {
  const {edge} = member
  const from = byId.get(edge.from), to = byId.get(edge.to)
  if (!from || !to) return ''
  const reverse=edge.direction==='reverse', oneWay=reverse || edge.direction==='forward'
  const label=edge.label || '关系'
  const status = [edge.direction==='both' && '双向',edge.direction==='none' && '无方向',relationStatus[edge.status]].filter(Boolean).join(' · ')
  const description = excerpt(edge.body,full?240:110)
  const original = full && edge.body?.trim() !== description && description
    ? '<details><summary>完整关系说明</summary><p class="nc-inspect-description">'+escape(edge.body)+'</p></details>' : ''
  const left = endpoint(book,reverse?to:from,reverse?member.to:member.from,oneWay?'起点':'一端',chapters)
  const right = endpoint(book,reverse?from:to,reverse?member.from:member.to,oneWay?'终点':'另一端',chapters)
  return `<article class="nc-inspect-relation" aria-label="${escape(label)}">
    <header><h4>${escape(label)}</h4><small>${escape(status)}</small>
      ${full ? detailButton('wire-edit','编辑这条线','id',edge.id) : detailButton('wire-detail','查看关系','id',edge.id)}
    </header>
    <div class="nc-inspect-pair">${left}${right}</div>
    ${description ? '<p class="nc-inspect-description">'+escape(description)+'</p>' : ''}${original}
  </article>`
}

export function wireInspector(book, group, edgeId='', page=0) {
  if (!group?.members.length) return ''
  const {members}=group
  const selected = edgeId && members.find(member => member.edge.id===edgeId)
  const pages = Math.ceil(members.length/pageSize)
  const current = Math.min(pages-1,Math.max(0,Math.trunc(Number(page))||0))
  const rows = selected ? [selected] : members.slice(current*pageSize,(current+1)*pageSize)
  const chapters = new Map((book.chapters || []).map(c=>[c.id,c.title]))
  const byId = new Map(book.canvas.nodes.map(n=>[n.id,n]))
  const many = members.length>1
  const title = many ? '合线明细' : '关系两端'
  const back = selected && many ? detailButton('wire-detail','查看全部 '+members.length+' 条关系','id','') : ''
  const pager = !selected && pages>1 ? `<nav class="nc-inspect-pager" aria-label="关系分页">
    ${current>0?detailButton('wire-page','上一页','page',current-1):''}<span>${current+1} / ${pages}</span>${current+1<pages?detailButton('wire-page','下一页','page',current+1):''}</nav>` : ''
  return `<section class="nc-wire-inspector" aria-label="连线端点预览">
    <div class="nc-inspect-head"><h3 tabindex="-1">${title}</h3>${many?'<span>'+members.length+' 条关系</span>':''}
    <div>${back}${detailButton('wire-close','关闭预览')}</div></div>
    ${rows.map(row=>memberMarkup(book,row,byId,chapters,Boolean(selected)||!many)).join('')}${pager}
  </section>`
}
