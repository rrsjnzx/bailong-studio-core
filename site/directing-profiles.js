export const oralSkill='按本轮传入的角色资料组织回应。只使用该角色的已知信息和已经感知的事件。'

export function actorInput(packet,speaker,events){
  const profile=packet.actors[speaker]
  if(!profile)throw Error('演员未登记。')
  const {voice,knowledge,intent}=profile
  return {speaker,languageSkill:oralSkill,publicSituation:packet.publicScene,profile:{voice,knowledge,intent},perceived:events.map(({speaker,speech,action})=>({speaker,speech,action}))}
}
