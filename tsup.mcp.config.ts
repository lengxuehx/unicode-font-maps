import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'tsup';

const SHEBANG = '#!/usr/bin/env node\n';

// 库入口单独构建。这里只产出可执行的 stdio 服务器，避免 shebang 写进 index.js。
export default defineConfig({
  entry: { mcp: 'src/mcp.ts' },
  format: ['esm'],
  dts: false,
  clean: false,
  sourcemap: false,
  target: 'es2020',
  treeshake: true,
  platform: 'node',
  banner: {
    js: SHEBANG,
  },
  async onSuccess() {
    const file = 'dist/mcp.js';
    let source = readFileSync(file, 'utf8');
    if (source.startsWith('#!')) {
      const newline = source.indexOf('\n');
      source = newline === -1 ? '' : source.slice(newline + 1);
    }
    writeFileSync(file, SHEBANG + source);
    chmodSync(file, 0o755);
  },
});
