const names={memory:'作者确认的长期记忆',editor:'资料编辑的工作要求',writer:'执笔的工作要求',reviewer:'审稿的工作要求'}
const endpoint='/api/author-preferences'
async function call(body){
  const r=await fetch(endpoint,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'}),out=await r.json()
  if(!r.ok)throw Error(out.message||'档案读取失败。');return out
}
export function authorProfilePanel(){return '<details class="reader-panel" data-author-profile><summary>作者记忆与智能体分工</summary><div data-author-body></div></details>'}
export function mountAuthorProfile(host,apply){
  let revision=null,loading=false,loaded=false
  const body=host.querySelector('[data-author-body]'),el=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node}
  async function read(){
    loading=true;body.textContent='正在读取…'
    try{
      const data=await call();revision=data.revision;body.replaceChildren()
      const form=el('form'),note=el('p')
      form.append(el('p',apply?'勾选后填入本章的补充要求，发起前仍可修改。':'档案随账号保存。写作时可以逐项选入本章。'))
      for(const [key,title] of Object.entries(names)){
        const label=el('label');label.className='wp-field'
        if(apply){if(!data.profile[key])continue;const check=el('input');check.type='checkbox';check.name=key;check.value=data.profile[key];label.append(check,el('strong',title),el('span',data.profile[key]))}
        else {const input=el('textarea');input.name=key;input.maxLength=4000;input.rows=2;input.value=data.profile[key];label.append(el('span',title),input)}
        form.append(label)
      }
      if(apply&&!Object.values(data.profile).some(Boolean)){body.append(el('p','还没有保存档案。可在「AI 接入」中填写。'));loaded=true;return}
      const submit=el('button',apply?'采用勾选内容':'保存协作档案');submit.className='btn outline small';form.append(submit,note)
      form.onsubmit=async e=>{
        e.preventDefault();if(submit.disabled)return
        if(apply){
          const chosen=Array.from(new FormData(form),([k,v])=>names[k]+'\n'+v)
          if(!chosen.length){note.textContent='请先勾选需要的内容。';return}
          try{apply(chosen.join('\n\n'));note.textContent='已加入本章补充要求。';host.open=false}catch(err){note.textContent=err.message}return
        }
        submit.disabled=true
        try{const saved=await call({ifRevision:revision,profile:Object.fromEntries(new FormData(form))});revision=saved.revision;note.textContent='已保存到此账号。'}
        catch(error){note.textContent=error.message}
        finally{submit.disabled=false}
      }
      if(!apply){
        const reload=el('button','读取最新档案');reload.type='button';reload.className='btn plain small'
        reload.onclick=()=>{if(Object.entries(data.profile).some(([k,v])=>form.elements[k].value!==v)&&!confirm('读取最新档案会替换当前输入，继续？'))return;void read()};form.append(reload)
      }
      body.append(form);loaded=true
    }catch(e){body.textContent=e.message}finally{loading=false}
  }
  host.addEventListener('toggle',()=>{if(host.open&&!loaded&&!loading)void read()})
}
