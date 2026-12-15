import {serveWorkbench} from './workbench-service.mjs';
await serveWorkbench('media',async()=>{const {createMediaRuntime}=await import('./media-runtime.mjs');return createMediaRuntime();});
