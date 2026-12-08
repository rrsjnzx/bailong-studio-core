import {LibraryError,readLibrary} from './cloud-store.mjs'
import {textDigest} from './site/manuscript.js'

const fail=(message,status=400)=>{throw new LibraryError(message,status)}
const names=['list','invite','claim','read','revoke']
async function bookAt(db,owner,id){
  const {document}=await readLibrary(db,owner)
  const book=document.books.find(item=>item.id===id)
  if(!book)fail('该书已归档或无法访问。',404)
  return book
}
export async function bookReadersHttp(request,db,user,url,readJson,json){
  if(!user)fail('请先登录书屋。',401)
  if(!db)fail('书库暂不可用。',503)
  let data
  if(request.method==='GET')data=Object.fromEntries(url.searchParams)
  else if(request.method==='POST'){
    if(request.headers.get('origin')!==url.origin)fail('请从当前书屋发起操作。',403)
    data=await readJson(request,6000)
  }else fail('请求方式无效。',405)
  const action=data?.action??'list'
  if(!data||!names.includes(action))fail('共享操作无效。')
  if((request.method==='GET')!==['list','read'].includes(action))fail('请求方式无效。',405)
  if(action==='list'){
    const offset=Number(data.offset??0)
    if(!Number.isSafeInteger(offset)||offset<0)fail('分页位置无效。')
    const cols='id,book,label,created_at AS created,expires,revoked_at AS revoked,reader IS NOT NULL AS claimed'
    const {results}=await db.prepare('SELECT '+cols+',owner=? AS mine FROM book_readers WHERE owner=? OR (reader=? AND revoked_at IS NULL) ORDER BY created_at DESC,id LIMIT 51 OFFSET ?').bind(user,user,user,offset).all()
    return json({shares:results.slice(0,50),nextOffset:results.length>50?offset+50:null})
  }
  if(action==='invite'){
    const book=await bookAt(db,user,data.book)
    const code=crypto.randomUUID()+crypto.randomUUID(),id=crypto.randomUUID(),now=Date.now(),expires=now+86400000
    await db.prepare('INSERT INTO book_readers(id,owner,book,label,invite_hash,expires,created_at) VALUES(?,?,?,?,?,?,?)').bind(id,user,book.id,book.project.title,await textDigest(code),expires,now).run()
    return json({id,code,expires})
  }
  if(action==='claim'){
    if(typeof data.code!=='string'||data.code.length!==72)fail('邀请码无效或已失效。',404)
    const hash=await textDigest(data.code),now=Date.now()
    const result=await db.prepare('UPDATE book_readers SET reader=? WHERE invite_hash=? AND (reader IS NULL OR reader=?) AND owner<>? AND expires>? AND revoked_at IS NULL').bind(user,hash,user,user,now).run()
    if(!result.meta.changes)fail('邀请码无效、已被领取或已失效。',404)
    return json({claimed:true})
  }
  if(typeof data.id!=='string'||data.id.length>150)fail('共享编号无效。')
  if(action==='revoke'){
    const result=await db.prepare('UPDATE book_readers SET revoked_at=COALESCE(revoked_at,?),invite_hash=NULL WHERE owner=? AND id=?').bind(Date.now(),user,data.id).run()
    if(!result.meta.changes)fail('无法访问这项授权。',404)
    return json({revoked:true})
  }
  const row=await db.prepare('SELECT owner,book FROM book_readers WHERE id=? AND reader=? AND revoked_at IS NULL').bind(data.id,user).first()
  if(!row)fail('共享已撤销或无法访问。',404)
  const book=await bookAt(db,row.owner,row.book)
  const active=await db.prepare('SELECT 1 AS allowed FROM book_readers WHERE id=? AND reader=? AND revoked_at IS NULL').bind(data.id,user).first()
  if(!active)fail('共享已撤销。',404)
  if(!data.chapter)return json({title:book.project.title,chapters:book.chapters.map(({id,title})=>({id,title}))})
  const chapter=book.chapters.find(c=>c.id===data.chapter)
  if(!chapter)fail('共享书稿中没有这一章。',404)
  return json({title:chapter.title,manuscript:chapter.manuscript})
}
