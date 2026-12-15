import {serveWorkbench} from './workbench-service.mjs';
await serveWorkbench('subtitles',async()=>{const {createSubtitleRuntime}=await import('./subtitle-runtime.mjs');return createSubtitleRuntime();});
