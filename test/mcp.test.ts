import { once } from 'node:events';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { convert, styles, toPlain, unicodeVersion, type Style } from '../src/index';
import { STATS_URL, TOOL_ORDER } from '../src/mcp-tools';

const SERVER = fileURLToPath(new URL('../dist/mcp.js', import.meta.url));
const PKG = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  version: string;
};

interface JsonRpc {
  jsonrpc?: string;
  id?: string | number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: { supported?: string[]; requested?: string } };
}

interface StyleInfo {
  id: string;
  name: string;
  category: string;
  block: string;
  blocks: string[];
  characterCount: number;
  supportedRanges: string[];
  hasDigits: boolean;
  caseFolding: boolean;
}

interface ConversionRow {
  style: string;
  name: string;
  text: string;
  totalCodePoints: number;
  mappedCodePoints: number;
  passthroughCodePoints: number;
  restyledCodePoints: number;
  notes: string[];
}

interface NormalizeResult {
  text: string;
  plain: string;
  changed: boolean;
  styledCodePointCount: number;
  totalCodePoints: number;
  styles: string[];
  caseFolded: boolean;
  notes: string[];
}

interface Analysis {
  text: string;
  plain: string;
  totalCodePoints: number;
  styledCodePointCount: number;
  styles: Array<{ id: string; name: string; category: string; block: string; blocks: string[]; count: number }>;
  blocks: string[];
  dominantStyle: string | null;
  caseFolded: boolean;
  screenReaderNote: string;
}

class StdioClient {
  readonly child: ChildProcessWithoutNullStreams;
  readonly stdoutLines: string[] = [];
  stderr = '';
  private nextId = 1;
  private queue: JsonRpc[] = [];
  private waiters: Array<{ resolve: (msg: JsonRpc) => void; reject: (err: Error) => void }> = [];
  private buf = '';

  constructor(command = process.execPath, args: string[] = [SERVER]) {
    this.child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => this.onStdout(chunk));
    this.child.stderr.on('data', (chunk: string) => {
      this.stderr += chunk;
    });
    this.child.on('exit', (code) => {
      const err = new Error(`MCP server exited (${code})\nstderr:\n${this.stderr}`);
      for (const waiter of this.waiters.splice(0)) waiter.reject(err);
    });
    this.child.on('error', (err) => {
      this.stderr += String(err);
    });
  }

  send(value: unknown): void {
    this.child.stdin.write(`${JSON.stringify(value)}\n`);
  }

  sendRaw(line: string): void {
    this.child.stdin.write(line.endsWith('\n') ? line : `${line}\n`);
  }

  notify(method: string, params?: unknown): void {
    const payload: Record<string, unknown> = { jsonrpc: '2.0', method };
    if (params !== undefined) payload.params = params;
    this.send(payload);
  }

  async request(method: string, params?: unknown): Promise<JsonRpc> {
    const id = this.nextId++;
    const payload: Record<string, unknown> = { jsonrpc: '2.0', id, method };
    if (params !== undefined) payload.params = params;
    this.send(payload);
    const msg = await this.next();
    expect(msg.id, JSON.stringify(msg)).toBe(id);
    expect(msg.jsonrpc).toBe('2.0');
    return msg;
  }

  next(timeoutMs = 5000): Promise<JsonRpc> {
    const queued = this.queue.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`timed out waiting for MCP message\nstderr:\n${this.stderr}`));
      }, timeoutMs);
      this.waiters.push({
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
    });
  }

  async close(): Promise<number | null> {
    if (this.child.exitCode !== null || this.child.killed) return this.child.exitCode;
    this.child.stdin.end();
    const code = await Promise.race([
      once(this.child, 'exit').then(([value]) => value as number | null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    if (code === null && this.child.exitCode === null) {
      this.child.kill('SIGKILL');
      await once(this.child, 'exit');
    }
    return this.child.exitCode;
  }

  private onStdout(chunk: string): void {
    this.buf += chunk;
    let newline = this.buf.indexOf('\n');
    while (newline >= 0) {
      const line = this.buf.slice(0, newline).replace(/\r$/, '');
      this.buf = this.buf.slice(newline + 1);
      newline = this.buf.indexOf('\n');
      if (!line.trim()) continue;
      this.stdoutLines.push(line);
      let msg: JsonRpc;
      try {
        msg = JSON.parse(line) as JsonRpc;
      } catch {
        const err = new Error(`stdout was not JSON-RPC: ${line}`);
        const waiter = this.waiters.shift();
        if (waiter) waiter.reject(err);
        else throw err;
        continue;
      }
      const waiter = this.waiters.shift();
      if (waiter) waiter.resolve(msg);
      else this.queue.push(msg);
    }
  }
}

function structured<T>(message: JsonRpc): T {
  expect(message.error, JSON.stringify(message.error)).toBeUndefined();
  const result = message.result ?? {};
  expect(result.isError).not.toBe(true);
  return result.structuredContent as T;
}

function toolError(message: JsonRpc): string {
  expect(message.error).toBeUndefined();
  const result = message.result ?? {};
  expect(result.isError).toBe(true);
  const content = result.content as Array<{ type: string; text: string }>;
  expect(content[0]?.type).toBe('text');
  return content[0]?.text ?? '';
}

const open: StdioClient[] = [];

function connect(command?: string, args?: string[]): StdioClient {
  const client = command ? new StdioClient(command, args) : new StdioClient();
  open.push(client);
  return client;
}

afterEach(async () => {
  const clients = open.splice(0);
  await Promise.all(clients.map((client) => client.close()));
});

describe('MCP stdio 握手和工具', () => {
  it('完成 initialize、notifications/initialized、tools/list，并调用每个工具', async () => {
    const client = connect();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(client.stdoutLines, client.stderr).toEqual([]);

    const init = await client.request('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'vitest', version: '1.0.0' },
    });
    expect(init.result).toMatchObject({
      protocolVersion: '2025-11-25',
      capabilities: { tools: { listChanged: false } },
      serverInfo: {
        name: PKG.name,
        version: PKG.version,
        websiteUrl: 'https://fontquill.com/',
      },
    });
    expect(init.result?.instructions).toContain(STATS_URL);
    expect(init.result?.capabilities).not.toHaveProperty('resources');
    expect(init.result?.resultType).toBeUndefined();

    const echoed = await client.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'vitest', version: '1.0.0' },
    });
    expect(echoed.result?.protocolVersion).toBe('2025-06-18');

    client.notify('notifications/initialized');
    client.notify('notifications/cancelled', { requestId: 1 });

    const listed = await client.request('tools/list');
    const tools = listed.result?.tools as Array<{ name: string; description: string; inputSchema: { type: string } }>;
    expect(tools.map((tool) => tool.name)).toEqual([...TOOL_ORDER]);
    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.inputSchema.type).toBe('object');
    }
    expect(tools.find((tool) => tool.name === 'inspect_accessibility')?.description).toContain(STATS_URL);

    const samples: Record<string, Record<string, unknown>> = {
      list_styles: {},
      convert_text: { text: 'Hello', style: 'bold' },
      normalize_text: { text: convert('Hello', 'script') },
      strip_unicode_styles: { text: convert('Hello', 'fraktur') },
      analyze_styled_text: { text: convert('Hello', 'bold') },
      inspect_accessibility: { text: convert('Hi', 'circled') },
    };
    for (const name of TOOL_ORDER) {
      const called = await client.request('tools/call', { name, arguments: samples[name] });
      const data = structured<Record<string, unknown>>(called);
      expect(data).toBeTruthy();
      const content = called.result?.content as Array<{ type: string; text: string }>;
      expect(content[0]?.type).toBe('text');
      expect(content[0]?.text).toContain('{');
    }

    const stylesResult = structured<{ unicodeVersion: string; styles: StyleInfo[] }>(
      await client.request('tools/call', { name: 'list_styles', arguments: {} }),
    );
    expect(stylesResult.unicodeVersion).toBe(unicodeVersion);
    expect(stylesResult.styles).toHaveLength(styles.length);
    expect(stylesResult.styles.map((style) => style.id)).toEqual([...styles]);
    const bold = stylesResult.styles.find((style) => style.id === 'bold');
    expect(bold).toMatchObject({
      name: 'Bold',
      category: 'mathematical',
      block: 'Mathematical Alphanumeric Symbols',
      characterCount: 62,
      supportedRanges: ['A-Z', 'a-z', '0-9'],
      hasDigits: true,
      caseFolding: false,
    });
    const italic = stylesResult.styles.find((style) => style.id === 'italic');
    expect(italic).toMatchObject({ characterCount: 52, hasDigits: false, category: 'mathematical' });
    expect(italic?.blocks).toContain('Letterlike Symbols');
    const squared = stylesResult.styles.find((style) => style.id === 'squared');
    expect(squared).toMatchObject({
      category: 'enclosed',
      block: 'Enclosed Alphanumeric Supplement',
      caseFolding: true,
      hasDigits: false,
    });

    const converted = structured<{ input: string; results: ConversionRow[] }>(
      await client.request('tools/call', {
        name: 'convert_text',
        arguments: { text: 'Hello', style: 'bold' },
      }),
    );
    expect(converted.results).toHaveLength(1);
    expect(converted.results[0]).toMatchObject({
      style: 'bold',
      text: convert('Hello', 'bold'),
      totalCodePoints: 5,
      mappedCodePoints: 5,
      passthroughCodePoints: 0,
      restyledCodePoints: 0,
    });

    const cafe = structured<{ results: ConversionRow[] }>(
      await client.request('tools/call', {
        name: 'convert_text',
        arguments: { text: 'café', style: 'bold' },
      }),
    );
    expect(cafe.results[0]?.text).toBe(convert('café', 'bold'));
    expect(cafe.results[0]?.mappedCodePoints).toBe(3);
    expect(cafe.results[0]?.passthroughCodePoints).toBe(1);
    expect(cafe.results[0]?.notes.join(' ')).toContain('é');

    const restyled = structured<{ results: ConversionRow[] }>(
      await client.request('tools/call', {
        name: 'convert_text',
        arguments: { text: convert('Hello', 'bold'), style: 'script' },
      }),
    );
    expect(restyled.results[0]?.text).toBe(convert('Hello', 'script'));
    expect(restyled.results[0]?.restyledCodePoints).toBe(5);

    const many = structured<{ results: ConversionRow[] }>(
      await client.request('tools/call', {
        name: 'convert_text',
        arguments: { text: 'Hello 9', styles: ['script', 'fraktur', 'script'] },
      }),
    );
    expect(many.results.map((row) => row.style)).toEqual(['script', 'fraktur']);
    for (const row of many.results) {
      expect(row.text).toBe(convert('Hello 9', row.style as Style));
      expect(row.mappedCodePoints + row.passthroughCodePoints).toBe(row.totalCodePoints);
    }

    const all = structured<{ results: ConversionRow[] }>(
      await client.request('tools/call', {
        name: 'convert_text',
        arguments: { text: 'Hello 9', all: true },
      }),
    );
    expect(all.results.map((row) => row.style)).toEqual([...styles]);
    for (const row of all.results) expect(row.text).toBe(convert('Hello 9', row.style as Style));

    const scriptHello = convert('Hello', 'script');
    const normalized = structured<NormalizeResult>(
      await client.request('tools/call', {
        name: 'normalize_text',
        arguments: { text: scriptHello },
      }),
    );
    expect(normalized.plain).toBe('Hello');
    expect(normalized.plain).toBe(toPlain(scriptHello));
    expect(normalized.changed).toBe(true);
    expect(normalized.styledCodePointCount).toBe(5);
    expect(normalized.styles).toEqual(['script']);
    expect(normalized.notes.join(' ')).toContain(STATS_URL);

    const stripped = structured<NormalizeResult>(
      await client.request('tools/call', {
        name: 'strip_unicode_styles',
        arguments: { text: scriptHello },
      }),
    );
    expect(stripped).toEqual(normalized);

    const squaredText = convert('abc', 'negativeSquared');
    const squaredBack = structured<NormalizeResult>(
      await client.request('tools/call', {
        name: 'normalize_text',
        arguments: { text: squaredText },
      }),
    );
    expect(squaredBack.plain).toBe('ABC');
    expect(squaredBack.caseFolded).toBe(true);
    expect(squaredBack.notes.join(' ')).toMatch(/uppercase/);

    const boldHello = convert('Hello', 'bold');
    const analysis = structured<Analysis>(
      await client.request('tools/call', {
        name: 'analyze_styled_text',
        arguments: { text: boldHello },
      }),
    );
    expect(analysis.plain).toBe('Hello');
    expect(analysis.styledCodePointCount).toBe(5);
    expect(analysis.totalCodePoints).toBe(5);
    expect(analysis.dominantStyle).toBe('bold');
    expect(analysis.styles[0]).toMatchObject({ id: 'bold', count: 5, category: 'mathematical' });
    expect(analysis.blocks).toContain('Mathematical Alphanumeric Symbols');
    expect(analysis.screenReaderNote).toContain(STATS_URL);
    expect(analysis.screenReaderNote.toLowerCase()).toContain('screen reader');

    const italicH = convert('h', 'italic');
    const hole = structured<Analysis>(
      await client.request('tools/call', {
        name: 'inspect_accessibility',
        arguments: { text: italicH },
      }),
    );
    expect(italicH).toBe('\u210E');
    expect(hole.plain).toBe('h');
    expect(hole.blocks).toContain('Letterlike Symbols');
    expect(hole.screenReaderNote).toContain(STATS_URL);
    expect(hole.styledCodePointCount).toBe(1);

    const mixed = convert('Ab', 'bold') + convert('Cd', 'italic');
    const mixedReport = structured<Analysis>(
      await client.request('tools/call', {
        name: 'analyze_styled_text',
        arguments: { text: mixed },
      }),
    );
    expect(mixedReport.plain).toBe('AbCd');
    expect(mixedReport.styles.map((style) => style.id)).toEqual(['bold', 'italic']);
    expect(mixedReport.styles.map((style) => style.count)).toEqual([2, 2]);

    const plain = structured<Analysis>(
      await client.request('tools/call', {
        name: 'inspect_accessibility',
        arguments: { text: 'Hello' },
      }),
    );
    expect(plain.styledCodePointCount).toBe(0);
    expect(plain.dominantStyle).toBeNull();
    expect(plain.plain).toBe('Hello');
    expect(plain.screenReaderNote).toContain(STATS_URL);

    const missing = await client.request('tools/call', {
      name: 'convert_text',
      arguments: { text: 'Hi' },
    });
    expect(toolError(missing)).toMatch(/style/i);

    const unknownStyle = await client.request('tools/call', {
      name: 'convert_text',
      arguments: { text: 'Hi', style: 'wingdings' },
    });
    expect(toolError(unknownStyle)).toContain('wingdings');

    const pong = await client.request('ping');
    expect(pong.result).toEqual({});

    for (const line of client.stdoutLines) {
      const msg = JSON.parse(line) as JsonRpc;
      expect(msg.jsonrpc).toBe('2.0');
      expect(msg.result !== undefined || msg.error !== undefined).toBe(true);
    }
    expect(client.stderr).toContain('unicode-font-maps');
    expect(client.stderr).not.toContain('"jsonrpc"');

    const code = await client.close();
    expect(code).toBe(0);
  }, 20000);
});

describe('MCP 协议边界', () => {
  it('用 shebang 直接启动，并拒绝坏消息、未知方法和未知工具', async () => {
    expect(statSync(SERVER).mode & 0o111).not.toBe(0);
    expect(readFileSync(SERVER, 'utf8').startsWith('#!/usr/bin/env node\n')).toBe(true);

    const client = connect(SERVER, []);
    const init = await client.request('initialize', {
      protocolVersion: '1999-01-01',
      capabilities: {},
      clientInfo: { name: 'vitest', version: '1' },
    });
    expect(init.result?.protocolVersion).toBe('2025-11-25');
    client.notify('notifications/initialized');

    client.sendRaw('{');
    const parseError = await client.next();
    expect(parseError.id).toBeNull();
    expect(parseError.error?.code).toBe(-32700);

    client.sendRaw(JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'ping' }]));
    const batch = await client.next();
    expect(batch.id).toBeNull();
    expect(batch.error?.code).toBe(-32600);

    const missing = await client.request('resources/list');
    expect(missing.error?.code).toBe(-32601);

    const unknownTool = await client.request('tools/call', { name: 'no_such_tool', arguments: {} });
    expect(unknownTool.error?.code).toBe(-32602);
    expect(unknownTool.error?.message).toContain('no_such_tool');

    const badArgs = await client.request('tools/call', { name: 'list_styles', arguments: [] });
    expect(toolError(badArgs)).toMatch(/object/i);

    client.sendRaw('\n');
    client.send({ jsonrpc: '2.0', id: 'ping-string', method: 'ping' });
    const stringId = await client.next();
    expect(stringId.id).toBe('ping-string');
    expect(stringId.result).toEqual({});

    const level = await client.request('logging/setLevel', { level: 'error' });
    expect(level.result).toEqual({});

    const stillThere = await client.request('ping');
    expect(stillThere.result).toEqual({});
    expect(stillThere.error).toBeUndefined();
  }, 15000);

  it('响应 2026-07-28 的 server/discover，并拒绝不支持的协议版本', async () => {
    const client = connect();
    const modernMeta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
      'io.modelcontextprotocol/clientInfo': { name: 'vitest', version: '0.0.0' },
    };

    const discovered = await client.request('server/discover', { _meta: modernMeta });
    expect(discovered.result).toMatchObject({
      resultType: 'complete',
      supportedVersions: ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'],
      capabilities: { tools: { listChanged: false } },
      ttlMs: 86_400_000,
      cacheScope: 'public',
    });
    expect(discovered.result?.instructions).toContain(STATS_URL);
    const serverInfo = (discovered.result?._meta as { 'io.modelcontextprotocol/serverInfo': { version: string } })[
      'io.modelcontextprotocol/serverInfo'
    ];
    expect(serverInfo.version).toBe(PKG.version);

    const listed = await client.request('tools/list', { _meta: modernMeta });
    expect(listed.result?.resultType).toBe('complete');
    expect(listed.result?.cacheScope).toBe('public');
    const names = (listed.result?.tools as Array<{ name: string }>).map((tool) => tool.name);
    expect(names).toEqual([...TOOL_ORDER]);

    const paged = await client.request('tools/list', { cursor: 'next', _meta: modernMeta });
    expect(paged.result?.tools).toEqual([]);
    expect(paged.result?.nextCursor).toBeUndefined();

    const called = await client.request('tools/call', {
      name: 'normalize_text',
      arguments: { text: convert('Yo', 'monospace') },
      _meta: modernMeta,
    });
    expect(called.result?.resultType).toBe('complete');
    expect(called.result?.isError).toBe(false);
    expect(structured<NormalizeResult>(called).plain).toBe('Yo');

    const rejected = await client.request('tools/list', {
      _meta: {
        'io.modelcontextprotocol/protocolVersion': '1900-01-01',
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    });
    expect(rejected.error?.code).toBe(-32022);
    expect(rejected.error?.data?.requested).toBe('1900-01-01');
    expect(rejected.error?.data?.supported).toEqual([
      '2026-07-28',
      '2025-11-25',
      '2025-06-18',
      '2025-03-26',
      '2024-11-05',
    ]);

    const legacy = await client.request('ping');
    expect(legacy.result).toEqual({});
    expect(legacy.error).toBeUndefined();
  }, 15000);
});
