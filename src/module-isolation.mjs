// A failed manifest, stalled probe or unavailable runtime only affects its owner.
export async function isolatedStates(definitions,read,ms=4500){
 return Promise.all(definitions.map(async definition=>{
   let timer;
   try{
     return await Promise.race([read(definition),new Promise((_,reject)=>{
       timer=setTimeout(()=>reject(Error('状态查询超时')),ms);
     })]);
   }catch(error){
     return {id:definition.id,name:definition.name,installed:true,running:null,phase:'unknown',error:error.message};
   }finally{clearTimeout(timer);}
 }));
}
