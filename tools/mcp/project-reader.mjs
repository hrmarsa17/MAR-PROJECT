#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.env.MCP_PROJECT_ROOT || process.cwd());
const ignored = new Set([
  '.git', '.next', '.wrangler', 'node_modules', '.agent', 'coverage',
  'dist', 'build', 'gas-backup', 'Payroll_26_Okt___25_Nov_2026.xlsx'
]);
const binary = /\.(png|jpe?g|gif|webp|ico|pdf|xlsx?|zip|gz|woff2?|ttf|mp4|mp3)$/i;
const text = /\.(cjs|css|html|js|json|jsonc|md|mjs|sql|toml|ts|tsx|txt|yml|yaml)$/i;
const maxOutput = 12000;

function reply(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
}

function error(id, code, message) {
  reply(id, { error: { code, message } });
}

function clean(value, limit = maxOutput) {
  const output = String(value);
  return output.length <= limit ? output : `${output.slice(0, limit)}\n...[truncated]`;
}

function safePath(input = '.') {
  const target = path.resolve(root, input);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    throw new Error('Path is outside project');
  }
  return target;
}

async function walk(dir, results = []) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (ignored.has(entry.name) || entry.name.startsWith('.env')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, results);
    else if (text.test(entry.name) && !binary.test(entry.name)) results.push(full);
  }
  return results;
}

async function overview() {
  const files = await walk(root);
  const groups = new Map();
  for (const file of files) {
    const relative = path.relative(root, file).replaceAll('\\', '/');
    const group = relative.includes('/') ? relative.split('/')[0] : '(root)';
    groups.set(group, (groups.get(group) || 0) + 1);
  }
  return `Project: ${root}\nText files: ${files.length}\nTop-level groups:\n${[...groups]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, count]) => `- ${name}: ${count}`)
    .join('\n')}`;
}

async function searchCode({ query, path: relative = '.', maxResults = 30 }) {
  if (!query) throw new Error('query is required');
  const pattern = new RegExp(query, 'i');
  const base = safePath(relative);
  const files = (await walk(base)).slice(0, 1000);
  const hits = [];
  for (const file of files) {
    const content = await fs.readFile(file, 'utf8');
    const lines = content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (pattern.test(line) && hits.length < maxResults) {
        hits.push(`${path.relative(root, file).replaceAll('\\', '/')}:${index + 1}: ${line.trim()}`);
      }
    });
    if (hits.length >= maxResults) break;
  }
  return hits.length ? hits.join('\n') : 'No matches.';
}

async function readFile({ path: relative, startLine = 1, endLine = 120 }) {
  if (!relative) throw new Error('path is required');
  const file = safePath(relative);
  const content = await fs.readFile(file, 'utf8');
  const lines = content.split(/\r?\n/);
  const start = Math.max(1, Number(startLine));
  const end = Math.min(lines.length, Math.max(start, Number(endLine)));
  return lines.slice(start - 1, end).map((line, i) => `${start + i}: ${line}`).join('\n');
}

const tools = {
  project_overview: {
    description: 'Return a compact project index without file contents.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  search_code: {
    description: 'Search project text files and return compact file:line matches.',
    inputSchema: { type: 'object', properties: {
      query: { type: 'string' }, path: { type: 'string' }, maxResults: { type: 'integer', maximum: 100 }
    }, required: ['query'], additionalProperties: false }
  },
  read_file: {
    description: 'Read a small numbered line range from one project file.',
    inputSchema: { type: 'object', properties: {
      path: { type: 'string' }, startLine: { type: 'integer', minimum: 1 }, endLine: { type: 'integer', minimum: 1 }
    }, required: ['path'], additionalProperties: false }
  }
};

async function handle(message) {
  const { id, method, params = {} } = message;
  if (method === 'initialize') {
    return reply(id, { protocolVersion: params.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'project-reader', version: '1.0.0' } });
  }
  if (method === 'notifications/initialized') return;
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') return reply(id, { tools: Object.entries(tools).map(([name, tool]) => ({ name, ...tool })) });
  if (method !== 'tools/call') return error(id, -32601, `Unknown method: ${method}`);
  try {
    const args = params.arguments || {};
    const output = params.name === 'project_overview' ? await overview()
      : params.name === 'search_code' ? await searchCode(args)
      : params.name === 'read_file' ? await readFile(args)
      : (() => { throw new Error(`Unknown tool: ${params.name}`); })();
    reply(id, { content: [{ type: 'text', text: clean(output) }] });
  } catch (cause) {
    reply(id, { content: [{ type: 'text', text: cause.message }], isError: true });
  }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (line) handle(JSON.parse(line)).catch(cause => error(null, -32603, cause.message));
  }
});
