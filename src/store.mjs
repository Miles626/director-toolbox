import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const EMPTY_STORE = {
  version: 2,
  sources: [],
  assets: [],
  scenes: [],
  basket: [],
  settings: {
    excludedPaths: [],
    embeddingProvider: "metadata",
    thumbnailWidth: 640,
    sceneDetection: false,
    indexJobActive: false,
    indexJobPaused: false
  }
};

export class Store {
  constructor(root) {
    this.root = root;
    this.file = path.join(root, "library.json");
    this.data = structuredClone(EMPTY_STORE);
    this.writeChain = Promise.resolve();
  }

  async init() {
    await mkdir(this.root, { recursive: true });
    try {
      const raw = await readFile(this.file, "utf8");
      const parsed = JSON.parse(raw);
      this.data = {
        ...structuredClone(EMPTY_STORE),
        ...parsed,
        version: 2,
        scenes: parsed.scenes || [],
        settings: { ...EMPTY_STORE.settings, ...(parsed.settings || {}) }
      };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      await this.save();
    }
    return this.data;
  }

  async save() {
    const snapshot = JSON.stringify(this.data, null, 2);
    const temporary = `${this.file}.tmp`;
    this.writeChain = this.writeChain.then(async () => {
      await writeFile(temporary, snapshot, "utf8");
      await rename(temporary, this.file);
    });
    return this.writeChain;
  }

  publicState() {
    return {
      version: this.data.version,
      sources: this.data.sources,
      basket: this.data.basket,
      settings: this.data.settings
    };
  }
}
