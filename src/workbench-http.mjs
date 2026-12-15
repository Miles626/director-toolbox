import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
export function sendJson(response,status,value) {
  const body=JSON.stringify(value);
  response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  response.end(body);
}
export const errorJson=(response,status,error)=>sendJson(response,status,{error});
export async function readJson(request) {
  const chunks=[];let size=0;
  for await(const chunk of request){size+=chunk.length;if(size>1024*1024)throw Object.assign(Error('请求内容过大'),{statusCode:413});chunks.push(chunk);}
  return chunks.length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{};
}
export function sameOrigin(request,port) {
  const hosts=[`127.0.0.1:${port}`,`localhost:${port}`];
  return hosts.includes(request.headers.host)&&request.headers['sec-fetch-site']!=='cross-site'&&(!request.headers.origin||hosts.map(h=>`http://${h}`).includes(request.headers.origin));
}
export async function staticFile(response,file,method='GET') {
  const info=await stat(file);if(!info.isFile())throw Object.assign(Error('文件不存在'),{statusCode:404});
  const extension=file.slice(file.lastIndexOf('.'));
  const type={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'}[extension]||'application/octet-stream';
  response.writeHead(200,{'Content-Type':type,'Content-Length':info.size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  if(method==='HEAD')return response.end();
  const stream=createReadStream(file);stream.on('error',e=>response.destroy(e));response.on('close',()=>stream.destroy());stream.pipe(response);
}
