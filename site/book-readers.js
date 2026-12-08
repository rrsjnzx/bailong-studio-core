const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const endpoint='/api/book-readers'
async function call(action,params={}){
  const read=['list','read'].includes(action)
  const response=await fetch(read?endpoint+'?'+new URLSearchParams({action,...params}):endpoint,read?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params})})
  const data=await response.json()
  if(!response.ok)throw Error(data.message||'无法连接共享书稿。')
  return data
}
export function readerPanel(){return '<details class="reader-panel" data-reader-panel><summary>书稿共享</summary><div data-reader-content></div></details>'}
export function mountBookReaders(host,books,flush){
  if(!host)return
  const area=host.querySelector('[data-reader-content]')
  let busy=false
  async function list(){
    let next=0;const shares=[]
    do{const page=await call('list',{offset:next});shares.push(...page.shares);next=page.nextOffset}while(next!==null)
    const button=(label,action,id)=>'<button type="button" class="btn outline small" data-share="'+action+'" data-id="'+esc(id)+'">'+esc(label)+'</button>'
    area.innerHTML='<p>受邀账号可阅读指定书籍当前的章节正文。邀请码有效期为一天。</p><form data-share-form="invite"><label>我的书籍 <select name="book">'+books.map(b=>'<option value="'+esc(b.id)+'">'+esc(b.project.title)+'</option>').join('')+'</select></label> <button class="btn outline small" '+(!books.length?'disabled':'')+'>生成邀请码</button></form><form data-share-form="claim"><label>领取共享书稿 <input name="code" autocomplete="off" required maxlength="72" placeholder="输入作者给你的邀请码"></label> <button class="btn outline small">领取</button></form><div data-sharing-list>'+shares.map(s=>'<p>'+esc(s.label)+' · '+(s.mine?s.revoked?'已撤销':s.claimed?'已领取':s.expires<Date.now()?'已过期':'待领取':'共享给我')+' '+(s.mine?!s.revoked?button('撤销','revoke',s.id):'':button('阅读','read',s.id))+'</p>').join('')+'</div><div role="status" data-sharing-message></div><div data-shared-text></div>'
  }
  function message(text){const el=area.querySelector('[data-sharing-message]');if(el)el.textContent=text;else area.textContent=text}
  host.addEventListener('toggle',()=>{if(host.open && !area.children.length)list().catch(e=>message(e.message))})
  host.addEventListener('submit',async event=>{
    const form=event.target.closest('[data-share-form]');if(!form)return
    event.preventDefault();if(busy)return;busy=true
    try{
      const action=form.dataset.shareForm,params=Object.fromEntries(new FormData(form))
      if(action==='invite')await flush()
      const result=await call(action,params)
      await list()
      if(result.code){const box=document.createElement('textarea');box.readOnly=true;box.value=result.code;box.setAttribute('aria-label','一次领取邀请码');message('将此码交给指定读者。');area.querySelector('[data-sharing-message]').append(box);box.select()}else message('已领取，可以打开阅读。')
    }catch(e){message(e.message)}finally{busy=false}
  })
  host.addEventListener('click',async event=>{
    const b=event.target.closest('[data-share]');if(!b||busy)return
    busy=true
    try{
      const id=b.dataset.id
      if(b.dataset.share==='revoke'){if(!confirm('撤销此读者今后对本书的访问？'))return;await call('revoke',{id});await list();return}
      const data=await call('read',{id,...(b.dataset.chapter?{chapter:b.dataset.chapter}:{})}),out=area.querySelector('[data-shared-text]')
      out.innerHTML='<h3>'+esc(data.title)+'</h3>'+(data.chapters?data.chapters.map(c=>'<button type="button" class="btn plain" data-share="chapter" data-id="'+esc(id)+'" data-chapter="'+esc(c.id)+'">'+esc(c.title)+'</button>').join('')||'<p>书中还没有章节。</p>':'<p class="original-passage">'+esc(data.manuscript)+'</p><button type="button" class="btn plain" data-share="read" data-id="'+esc(id)+'">返回目录</button>')
    }catch(e){const el=area.querySelector('[data-shared-text]');if(el)el.replaceChildren();message(e.message)}finally{busy=false}
  })
}
