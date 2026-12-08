import { LibraryError } from './cloud-store.mjs'
const names=['memory','editor','writer','reviewer']
const empty=Object.fromEntries(names.map(k=>[k,'']))
export async function authorPreferencesHttp(request,db,user,url,readJson,json){
  if(!user)throw new LibraryError('请先登录。',401)
  if(!db)throw new LibraryError('资料服务暂不可用。',503)
  if(request.method==='GET'){
    const row=await db.prepare('SELECT revision,profile FROM author_workshop_preferences WHERE user_id=?').bind(user).first()
    return json(row?{revision:row.revision,profile:JSON.parse(row.profile)}:{revision:null,profile:empty})
  }
  if(request.method!=='POST')throw new LibraryError('请求方式无效。',405)
  if(request.headers.get('origin')!==url.origin)throw new LibraryError('请在书屋内保存。',403)
  const data=await readJson(request,80000)
  if(!data?.profile||!(data.ifRevision===null||typeof data.ifRevision==='string')||Object.keys(data.profile).some(k=>!names.includes(k))||names.some(k=>typeof data.profile[k]!=='string'||data.profile[k].length>4000))throw new LibraryError('协作档案每栏最多 4000 字。')
  const revision=crypto.randomUUID(),profile=JSON.stringify(Object.fromEntries(names.map(k=>[k,data.profile[k].trim()])))
  const statement=data.ifRevision===null
    ? db.prepare('INSERT INTO author_workshop_preferences (user_id,revision,profile) VALUES(?,?,?) ON CONFLICT(user_id) DO NOTHING').bind(user,revision,profile)
    : db.prepare('UPDATE author_workshop_preferences SET revision=?,profile=? WHERE user_id=? AND revision=?').bind(revision,profile,user,data.ifRevision)
  if(!(await statement.run()).meta.changes)throw new LibraryError('档案已在另一台设备修改，请先核对最新版本。',409)
  return json({revision,profile:JSON.parse(profile)})
}
