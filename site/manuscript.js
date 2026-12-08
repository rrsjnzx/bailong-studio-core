export function appendManuscript(original, addition) {
  if (!original) return addition
  const gap = /(?:\r?\n){2}$/.test(original) ? '' : /\n$/.test(original) ? '\n' : '\n\n'
  return original + gap + addition
}

export async function textDigest(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}
export function selectionContext(body,start,end){
  const source=body.slice(start,end)
  return {before:body.slice(Math.max(0,start-48),start),after:body.slice(end,end+48),repeated:body.indexOf(source)!==body.lastIndexOf(source)}
}
// Textarea offsets count one UTF-16 code unit for each displayed line break.
export function editorText(body) {
  return body.includes('\r') ? body.replace(/\r\n?/g,'\n') : body
}
export function editorOffset(body,rawOffset) {
  return body.includes('\r') ? editorText(body.slice(0,rawOffset)).length : rawOffset
}
function manuscriptOffset(body,offset) {
  for(let at=body.indexOf('\r\n');at>=0 && at<offset;at=body.indexOf('\r\n',at+2)) offset++
  return offset
}
export function manuscriptSelection(editor,body) {
  if(!editor || typeof body!=='string' || editor.selectionStart===editor.selectionEnd || editor.value!==editorText(body))return null
  const start=manuscriptOffset(body,editor.selectionStart),end=manuscriptOffset(body,editor.selectionEnd)
  return {start,end,source:body.slice(start,end),wholeChapter:false,boundary:selectionContext(body,start,end)}
}
export async function isSameTarget(body,target,source){
  if(!target||target.needsReview||body.slice(target.start,target.end)!==source||target.wholeChapter&&body!==source)return false
  const ctx=target.boundary
  if(!ctx||target.wholeChapter||ctx.version&&await textDigest(body)===ctx.version)return true
  if(!ctx.repeated&&body.indexOf(source)===body.lastIndexOf(source))return true
  const full=ctx.before+source+ctx.after
  return body.indexOf(full)===target.start-ctx.before.length&&body.indexOf(full)===body.lastIndexOf(full)&&body.indexOf(full)>=0
}
// Prefer the longest title at a position, retaining same-name records for
// the author to disambiguate. Offsets use the editor's UTF-16 convention.
export function manuscriptMentions(text,records) {
  const root=new Map()
  for(const name of new Set(records.map(r=>r.title.trim()).filter(Boolean))) {
    let branch=root
    for(let i=0;i<name.length;i++) {
      if(!branch.has(name[i])) branch.set(name[i],new Map())
      branch=branch.get(name[i])
    }
    branch.set(null,name)
  }
  const hits=[]
  for(let start=0;start<text.length;start++) {
    let branch=root,title
    for(let at=start;at<text.length && branch.has(text[at]);at++) {
      branch=branch.get(text[at])
      if(branch.has(null)) title=branch.get(null)
    }
    if(title) {
      hits.push({start,end:start+title.length,title})
      start+=title.length-1
    }
  }
  return hits
}
