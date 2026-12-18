import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  version: string;
  mcpName: string;
  description: string;
  bin: Record<string, string>;
  files: string[];
  dependencies?: Record<string, string>;
};

const server = JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8')) as {
  $schema: string;
  name: string;
  description: string;
  version: string;
  websiteUrl: string;
  repository: { url: string; source: string };
  packages: Array<{
    registryType: string;
    identifier: string;
    version: string;
    transport: { type: string };
  }>;
};

describe('package.json 与 server.json 保持同步', () => {
  it('版本、mcpName 和 bin 指向 0.2.0 的 stdio 服务器', () => {
    expect(pkg.version).toBe('0.2.0');
    expect(pkg.mcpName).toBe('io.github.lengxuehx/unicode-font-maps');
    expect(pkg.bin['unicode-font-maps']).toBe('./dist/mcp.js');
    expect(pkg.dependencies).toBeUndefined();
    expect(pkg.description.toLowerCase()).toContain('zero-dependency');
    expect(pkg.files).toContain('server.json');
    expect(pkg.files).toContain('dist');
  });

  it('server.json 的名称、版本和 npm 包与 package.json 一致', () => {
    expect(server.$schema).toBe('https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json');
    expect(server.name).toBe(pkg.mcpName);
    expect(server.version).toBe(pkg.version);
    expect(server.description.length).toBeGreaterThan(0);
    expect(server.description.length).toBeLessThanOrEqual(100);
    expect(server.description).toContain('FontQuill');
    expect(server.description.toLowerCase()).toContain('normalization');
    expect(server.description.toLowerCase()).toContain('accessibility');
    expect(server.websiteUrl).toBe('https://fontquill.com/');
    expect(server.repository).toEqual({
      url: 'https://github.com/lengxuehx/unicode-font-maps',
      source: 'github',
    });
    expect(server.packages).toHaveLength(1);
    expect(server.packages[0]).toMatchObject({
      registryType: 'npm',
      identifier: pkg.name,
      version: pkg.version,
      transport: { type: 'stdio' },
    });
  });

  it('库产物不带 shebang，避免影响 import', () => {
    expect(readFileSync(new URL('../dist/index.js', import.meta.url), 'utf8').startsWith('#!')).toBe(false);
    expect(readFileSync(new URL('../dist/index.cjs', import.meta.url), 'utf8').startsWith('#!')).toBe(false);
  });
});
