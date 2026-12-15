// Program snapshots only. Projects, models and index locations are never resolved here.
import {readFile,lstat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
export const PACKAGED_COMPONENTS=['media','subtitles','copywriting'];
export const COMPONENT_PROTOCOL=1;
export const componentHome=(dataRoot,id)=>{if(!PACKAGED_COMPONENTS.includes(id))throw Error('未知程序组件');return path.join(dataRoot,'Components',id);};
export const hashBytes=b=>createHash('sha256').update(b).digest('hex');
export function componentAssetOwner(name){
 if(/^subtitle-[\w.-]+\.(?:html|js|mjs|css)$/.test(name))return 'subtitles';
 if(/^copy(?:writing|-studio)\.(?:js|css)$/.test(name))return 'copywriting';
 if(['clip-range.mjs','final-cut-preflight.mjs','final-cut-selection.mjs','final-cut.js','index-failures.mjs','media-skimmer.js','search-results.mjs','visual-progress.mjs','screenshot-search.mjs'].includes(name))return 'media';
 return null;
}
export async function ordinaryPath(base,relative){
 if(typeof relative!=='string'||relative!==path.posix.normalize(relative)||relative.startsWith('/')||relative.split('/').some(x=>!x||x==='..'||x.startsWith('.')))throw Error('程序包路径无效');
 let p=base;for(const part of relative.split('/')){p=path.join(p,part);if((await lstat(p)).isSymbolicLink())throw Error('程序包不允许符号链接');}
 if(!(await lstat(p)).isFile())throw Error('程序文件不存在');return p;
}
export async function validateComponent(root,id,{manifestHash,verifyFiles=true}={}){
 if(!PACKAGED_COMPONENTS.includes(id)||(await lstat(root)).isSymbolicLink()||await realpath(root)!==path.resolve(root))throw Error('程序组件位置无效');
 const raw=await readFile(await ordinaryPath(root,'component.json'));
 if(manifestHash&&hashBytes(raw)!==manifestHash)throw Error('程序组件清单已变化');
 const m=JSON.parse(raw);
 if(m.id!==id||m.protocol!==COMPONENT_PROTOCOL||!/^\d+\.\d+\.\d+$/.test(m.version)||!Number.isSafeInteger(m.build)||m.build<1||!Array.isArray(m.files)||!m.files.length)throw Error('程序组件身份或协议不兼容');
 const names=new Set();for(const f of m.files){if(names.has(f.file)||!/^([a-f0-9]{64})$/.test(f.sha256)||!Number.isSafeInteger(f.bytes))throw Error('程序组件文件清单无效');names.add(f.file);const p=await ordinaryPath(root,f.file);if(verifyFiles){const b=await readFile(p);if(b.length!==f.bytes||hashBytes(b)!==f.sha256)throw Error('程序组件文件校验失败：'+f.file);}}
 if(!names.has(`src/${{media:'media',subtitles:'subtitle',copywriting:'copy'}[id]}-server.mjs`)||!names.has('package.json'))throw Error('程序组件缺少启动文件');
 const pkg=JSON.parse(await readFile(path.join(root,'package.json')));if(pkg.version!==m.version||pkg.directorRelease?.build!==m.build||pkg.directorComponent?.id!==id)throw Error('程序组件版本不一致');
 return {...m,root,manifestHash:hashBytes(raw)};
}
export async function resolveComponent(appRoot,dataRoot,id){
 const home=componentHome(dataRoot,id);let pointer;
 try{if((await lstat(home)).isSymbolicLink()||await realpath(home)!==path.resolve(home))throw Error('组件目录不能是链接');pointer=JSON.parse(await readFile(await ordinaryPath(home,'current.json')));}
 catch(e){if(e.code==='ENOENT')return {root:appRoot,id,bundled:true};throw e;}
 if(pointer.id!==id||!/^releases\/[\w.-]+$/.test(pointer.release)||!/^([a-f0-9]{64})$/.test(pointer.manifestHash))throw Error('组件安装指针无效，未回退旧程序');
 const root=path.join(home,pointer.release);return validateComponent(root,id,{manifestHash:pointer.manifestHash});
}
export async function componentUpdateLocked(dataRoot,id){try{await lstat(path.join(componentHome(dataRoot,id),'install.lock'));return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
