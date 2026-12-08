// Older releases preserve the IDs and ordinary card/chapter edits, but trim
// unrecognised fields. Keep just those fields under the shelf's same CAS.
function records(shelf,visit){
  function chapter(key,c){visit(key,c,'appliedSources');visit(key,c,'storySequence')}
  function graph(key,g){
    for(const n of g?.nodes||[])visit(key+'n/'+n.id,n,'story')
    for(const e of g?.edges||[])visit(key+'e/'+e.id,e,'storyRole')
  }
  function book(b){
    const key=JSON.stringify(b.id)+'/'
    function world(scope,items){
      for(const r of items||[]){
        visit(scope+'wr/'+r.id,r,'worldReference')
        visit(scope+'wa/'+r.id,r,'referenceActivation')
      }
    }
    graph(key,b.canvas)
    world(key,b.records?.world)
    for(const c of b.chapters||[])chapter(key+'c/'+c.id,c)
    for(const v of b.canvasHistory||[]){
      const scope=key+'v/'+JSON.stringify(v.id)+'/'
      graph(scope,v.canvas)
      world(scope,v.writing?.records?.world)
      for(const c of v.writing?.chapters||[])chapter(scope+'c/'+c.id,c)
    }
  }
  for(const b of shelf.books||[])book(b)
  for(const a of shelf.archive||[]){
    if(a.kind==='book'&&a.payload?.item)book(a.payload.item)
    if(a.kind==='chapter'&&a.payload?.item)chapter(JSON.stringify(a.bookId)+'/c/'+a.payload.item.id,a.payload.item)
    if(a.kind==='material'&&a.module==='world'&&a.payload?.item){
      const key=JSON.stringify(a.bookId)+'/',r=a.payload.item
      visit(key+'wr/'+r.id,r,'worldReference');visit(key+'wa/'+r.id,r,'referenceActivation')
    }
  }
}

// Include the source identity so a card rebound in an old release can never
// inherit a different character's stage when the newer release is restored.
function linkFields(shelf,visit){
  function graph(bookId,snapshot,canvas){
    for(const n of canvas?.nodes||[]){
      const identity=[bookId,snapshot,n.id]
      if(n.story)visit([...identity,'story',n.story.type],n.story,'references')
      if(n.source){
        const key=[...identity,'source',n.source.type,n.source.id]
        visit(key,n.source,'chapterId')
        visit(key,n.source,'field')
      }
    }
  }
  function book(b){
    graph(b.id,null,b.canvas)
    for(const s of b.canvasHistory||[])graph(b.id,s.id,s.canvas)
  }
  for(const b of shelf.books||[])book(b)
  for(const a of shelf.archive||[])if(a.kind==='book'&&a.payload?.item)book(a.payload.item)
}
export function dropsNarrativeFields(current,incoming,walk=records){
  const fields=new Set()
  walk(current,(key,row,name)=>{if(row[name]!=null)fields.add(JSON.stringify([key,name]))})
  let dropped=false
  walk(incoming,(key,row,name)=>{if(row[name]==null&&fields.has(JSON.stringify([key,name])))dropped=true})
  return dropped
}
export const dropsCanvasLinkFields=(current,incoming)=>dropsNarrativeFields(current,incoming,linkFields)
export function recoverNarrativeFields(parts,shelf,walk=records){
  if(!parts.length)return shelf
  const fields=new Map(JSON.parse(parts.map(p=>p.body).join('')))
  walk(shelf,(key,row,name)=>{const field=JSON.stringify([key,name]);if(!Object.hasOwn(row,name)&&fields.has(field))row[name]=fields.get(field)})
  return shelf
}
export const recoverCanvasLinkFields=(parts,shelf)=>recoverNarrativeFields(parts,shelf,linkFields)
export function narrativeBackupStatements(db,user,revision,shelf){
  return [
    ...backupStatements(db,user,revision,shelf,records,'narrative_compat_parts'),
    ...backupStatements(db,user,revision,shelf,linkFields,'canvas_link_compat_parts'),
  ]
}
function backupStatements(db,user,revision,shelf,walk,table){
  const entries=[]
  walk(shelf,(key,row,name)=>{if(row[name]!=null)entries.push([JSON.stringify([key,name]),row[name]])})
  const statements=[]
  if(entries.length){
    const text=JSON.stringify(entries)
    for(let at=0;at<text.length;){
      let end=Math.min(text.length,at+100000)
      if(text.charCodeAt(end-1)>=0xd800&&text.charCodeAt(end-1)<=0xdbff)end--
      statements.push(db.prepare(`INSERT INTO ${table} (user_id,part,revision,body)
        SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM writing_library WHERE user_id=? AND revision=?)
        ON CONFLICT(user_id,part) DO UPDATE SET revision=excluded.revision,body=excluded.body`)
        .bind(user,statements.length,revision,text.slice(at,end),user,revision));at=end
    }
  }
  statements.push(db.prepare(`DELETE FROM ${table} WHERE user_id=? AND part>=?
    AND EXISTS (SELECT 1 FROM writing_library WHERE user_id=? AND revision=?)`).bind(user,statements.length,user,revision))
  return statements
}
