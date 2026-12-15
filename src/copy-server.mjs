import {serveWorkbench} from './workbench-service.mjs';
await serveWorkbench('copywriting',async()=>{const {createCopyRuntime}=await import('./copy-runtime.mjs');return createCopyRuntime();});
