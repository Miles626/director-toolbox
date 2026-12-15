import {readFileSync} from 'node:fs';
export function validateRelease(pkg){
 if(!/^\d+\.\d+\.\d+$/.test(pkg.version)||!Number.isSafeInteger(pkg.directorRelease?.build)||pkg.directorRelease.build<1)throw Error('应用版本或构建号无效');
 return {name:'导演工具箱',version:pkg.version,build:pkg.directorRelease.build};
}
export function compareVersions(a,b){const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if(x[i]!==y[i])return Math.sign(x[i]-y[i]);return 0;}
export function prepareRelease(pkg,installed){
 const current=validateRelease(pkg);if(!installed)return current;
 validateRelease({version:installed.version,directorRelease:{build:installed.build}});
 const order=compareVersions(current.version,installed.version);
 if(order<0)throw Error('拒绝把正式版降级；请先更新 package.json 版本号');
 if(order===0){const parts=current.version.split('.').map(Number);parts[2]++;return {...current,version:parts.join('.'),build:Math.max(current.build,installed.build)+1};}
 return {...current,build:Math.max(current.build,installed.build+1)};
}
export function plistRelease(xml,release){
 for(const [key,value] of [['CFBundleShortVersionString',release.version],['CFBundleVersion',release.build]]){
  const pattern=new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`);if(!pattern.test(xml))throw Error(`应用 plist 缺少 ${key}`);xml=xml.replace(pattern,(_,a,b)=>`${a}${value}${b}`);
 }return xml;
}
export const APP_RELEASE=Object.freeze(validateRelease(JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))));
