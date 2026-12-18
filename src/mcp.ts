/**
 * 零依赖的 stdio MCP 服务器。
 *
 * 同时说两种协议：
 * - 旧客户端：initialize + notifications/initialized（2024-11-05 到 2025-11-25）
 * - 2026-07-28：无握手，每条请求用 _meta 带协议版本，并实现 server/discover
 *
 * stdout 只写 JSON-RPC 消息。诊断一律走 stderr。
 */
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import packageJson from '../package.json';
import { callTool, listToolDefinitions, type ToolCallResult } from './mcp-tools';

const MODERN_PROTOCOL = '2026-07-28';
const LEGACY_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;
const SUPPORTED_PROTOCOLS = [MODERN_PROTOCOL, ...LEGACY_PROTOCOLS];
const SUPPORTED = new Set<string>(SUPPORTED_PROTOCOLS);
const LATEST_LEGACY: (typeof LEGACY_PROTOCOLS)[number] = LEGACY_PROTOCOLS[0];
const PROTOCOL_VERSION_KEY = 'io.modelcontextprotocol/protocolVersion';

const INSTRUCTIONS =
  'Convert plain ASCII letters into Unicode styled text (bold, italic, script, fraktur, double-struck, circled, and others), ' +
  'map styled text back to plain ASCII, and inspect a string for screen-reader accessibility. ' +
  'These styles are separate characters, not fonts. Leave important text plain. ' +
  'FontQuill statistics: https://fontquill.com/data/unicode-styled-text-statistics';

class JsonRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'JsonRpcError';
    this.code = code;
    this.data = data;
  }
}

type JsonRpcId = string | number;

function implementation() {
  return {
    name: packageJson.name,
    title: 'Unicode Font Maps',
    version: packageJson.version,
    websiteUrl: 'https://fontquill.com/',
  };
}

function failure(id: JsonRpcId | null, code: number, message: string, data?: unknown) {
  const error: Record<string, unknown> = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: '2.0' as const, id, error };
}

function ok(id: JsonRpcId, result: Record<string, unknown>) {
  return { jsonrpc: '2.0' as const, id, result };
}

/** 现代协议的成功结果必须带 resultType。列表类结果还可以缓存。 */
function finish(result: Record<string, unknown>, modern: boolean, cacheable: boolean): Record<string, unknown> {
  if (!modern) return result;
  const out: Record<string, unknown> = { resultType: 'complete', ...result };
  if (cacheable) {
    out.ttlMs = 86_400_000;
    out.cacheScope = 'public';
  }
  out._meta = {
    'io.modelcontextprotocol/serverInfo': implementation(),
  };
  return out;
}

function finishTool(result: ToolCallResult, modern: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {
    content: result.content,
    isError: result.isError === true,
  };
  if (result.structuredContent !== undefined) out.structuredContent = result.structuredContent;
  return finish(out, modern, false);
}

function idOf(message: unknown): JsonRpcId | null {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
  const id = (message as { id?: unknown }).id;
  if (typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))) return id;
  return null;
}

function readProtocolVersion(params: unknown): string | undefined {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return undefined;
  const meta = (params as { _meta?: unknown })._meta;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return undefined;
  const version = (meta as Record<string, unknown>)[PROTOCOL_VERSION_KEY];
  return typeof version === 'string' ? version : undefined;
}

function negotiation(params: unknown): { modern: boolean } {
  const version = readProtocolVersion(params);
  if (version === undefined) return { modern: false };
  if (!SUPPORTED.has(version)) {
    throw new JsonRpcError(-32022, 'Unsupported protocol version', {
      supported: SUPPORTED_PROTOCOLS,
      requested: version,
    });
  }
  return { modern: version === MODERN_PROTOCOL };
}

function assertParamsObject(params: unknown): Record<string, unknown> | undefined {
  if (params == null) return undefined;
  if (typeof params !== 'object' || Array.isArray(params)) {
    throw new JsonRpcError(-32602, 'Invalid params');
  }
  return params as Record<string, unknown>;
}

function readCursor(params: unknown): string | undefined {
  const record = assertParamsObject(params);
  if (!record || !Object.prototype.hasOwnProperty.call(record, 'cursor')) return undefined;
  const cursor = record.cursor;
  if (cursor == null || cursor === '') return undefined;
  if (typeof cursor !== 'string') throw new JsonRpcError(-32602, 'Invalid params: cursor must be a string');
  return cursor;
}

function legacyProtocol(requested: unknown): string {
  if (typeof requested !== 'string' || requested.length === 0) {
    throw new JsonRpcError(-32602, 'Invalid params: protocolVersion is required');
  }
  return (LEGACY_PROTOCOLS as readonly string[]).includes(requested) ? requested : LATEST_LEGACY;
}

function handleRequest(id: JsonRpcId, method: string, params: unknown): Record<string, unknown> {
  const { modern } = negotiation(params);

  switch (method) {
    case 'initialize': {
      const record = assertParamsObject(params);
      if (!record) throw new JsonRpcError(-32602, 'Invalid params: protocolVersion is required');
      return ok(id, {
        protocolVersion: legacyProtocol(record.protocolVersion),
        capabilities: { tools: { listChanged: false } },
        serverInfo: implementation(),
        instructions: INSTRUCTIONS,
      });
    }
    case 'server/discover': {
      assertParamsObject(params);
      return ok(id, finish({
        supportedVersions: SUPPORTED_PROTOCOLS,
        capabilities: { tools: { listChanged: false } },
        instructions: INSTRUCTIONS,
      }, true, true));
    }
    case 'ping':
      return ok(id, finish({}, modern, false));
    case 'logging/setLevel':
      assertParamsObject(params);
      return ok(id, finish({}, modern, false));
    case 'tools/list': {
      const cursor = readCursor(params);
      // 工具列表只有一页。带了未知 cursor 就表示这一页之后没有了。
      const tools = cursor ? [] : listToolDefinitions();
      return ok(id, finish({ tools }, modern, true));
    }
    case 'tools/call':
      return ok(id, finishTool(invokeTool(params), modern));
    default:
      return failure(id, -32601, `Method not found: ${method}`);
  }
}

function invokeTool(params: unknown): ToolCallResult {
  const record = assertParamsObject(params);
  if (!record || typeof record.name !== 'string' || record.name.length === 0) {
    throw new JsonRpcError(-32602, 'Invalid params: tool name is required');
  }
  if (record.arguments != null && (typeof record.arguments !== 'object' || Array.isArray(record.arguments))) {
    return {
      content: [{ type: 'text', text: 'Tool arguments must be an object.' }],
      isError: true,
    };
  }
  const args = (record.arguments ?? {}) as Record<string, unknown>;
  try {
    const result = callTool(record.name, args);
    if (!result) throw new JsonRpcError(-32602, `Unknown tool: ${record.name}`);
    return result;
  } catch (err) {
    if (err instanceof JsonRpcError) throw err;
    const message = err instanceof Error ? err.message : 'Tool failed';
    process.stderr.write(`unicode-font-maps: ${message}\n`);
    return {
      content: [{ type: 'text', text: message }],
      isError: true,
    };
  }
}

function dispatch(message: unknown): Record<string, unknown> | null {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) {
    return failure(null, -32600, 'Invalid Request');
  }
  const msg = message as Record<string, unknown>;
  if (msg.jsonrpc !== '2.0') return failure(idOf(message), -32600, 'Invalid Request');
  if (typeof msg.method !== 'string') {
    // 客户端不该把响应当请求发过来。忽略，避免对响应再回一条错误造成循环。
    if ('result' in msg || 'error' in msg) return null;
    return failure(idOf(message), -32600, 'Invalid Request');
  }
  if (!Object.prototype.hasOwnProperty.call(msg, 'id') || msg.id === undefined) return null;
  const id = idOf(message);
  if (id === null) return failure(null, -32600, 'Invalid Request');
  return handleRequest(id, msg.method, msg.params);
}

function send(message: unknown): void {
  const body = JSON.stringify(message);
  process.stdout.write(`${body}\n`);
}

function handleLine(line: string): void {
  const cleaned = line.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return;
  let message: unknown;
  try {
    message = JSON.parse(cleaned);
  } catch {
    send(failure(null, -32700, 'Parse error'));
    return;
  }
  try {
    const response = dispatch(message);
    if (response) send(response);
  } catch (err) {
    if (err instanceof JsonRpcError) {
      send(failure(idOf(message), err.code, err.message, err.data));
      return;
    }
    const detail = err instanceof Error ? err.message : 'Internal error';
    process.stderr.write(`unicode-font-maps: ${detail}\n`);
    send(failure(idOf(message), -32603, 'Internal error'));
  }
}

function startStdioServer(): void {
  process.stderr.write(`unicode-font-maps ${packageJson.version} stdio MCP server\n`);
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    // stdin 关掉之后把 stdout 刷干净再退出，避免最后一条 JSON-RPC 被截断。
    const finish = () => process.exit(0);
    if (process.stdout.writableEnded) finish();
    else process.stdout.end(finish);
  };

  rl.on('line', handleLine);
  rl.on('close', stop);
  process.stdin.on('error', (err) => {
    process.stderr.write(`unicode-font-maps: stdin error: ${err.message}\n`);
    stop();
  });
  process.stdout.on('error', () => {
    stopped = true;
    process.exit(0);
  });
}

function isCliEntry(): boolean {
  const argvPath = process.argv[1];
  if (!argvPath) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(argvPath);
  } catch {
    return false;
  }
}

if (isCliEntry()) startStdioServer();
