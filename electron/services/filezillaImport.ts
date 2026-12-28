import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FileZillaImportCandidate, Protocol } from '../types';

export interface ParsedFileZillaSite extends FileZillaImportCandidate {
  plainPassword?: string;
}

const MAX_XML_BYTES = 5 * 1024 * 1024;

function unescapeXml(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  return m ? unescapeXml(m[1].trim()) : '';
}

function mapFileZillaProtocol(protoCode: string): Protocol {
  switch (protoCode) {
    case '1':
      return 'sftp';
    case '3':
      return 'ftps-implicit';
    case '4':
      return 'ftps-explicit';
    case '0':
    case '6':
    default:
      return 'ftp';
  }
}

function decodeFileZillaRemoteDir(raw: string): string {
  // FileZilla encodes remote path like "1 0 11 public_html"
  if (!raw) return '/';
  const parts = raw.trim().split(/\s+/);
  if (parts.length < 2) return raw.startsWith('/') ? raw : '/';
  const segments: string[] = [];
  let idx = 2;
  while (idx + 1 < parts.length) {
    const len = Number.parseInt(parts[idx++], 10);
    if (!Number.isFinite(len) || len < 0) break;
    const token = parts[idx++];
    if (token) segments.push(token.slice(0, len));
  }
  return segments.length > 0 ? '/' + segments.join('/') : '/';
}

export function getDefaultFileZillaPath(): string {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'FileZilla', 'sitemanager.xml');
  }
  return path.join(os.homedir(), '.config', 'filezilla', 'sitemanager.xml');
}

/**
 * Safe entity-free parser for FileZilla sitemanager.xml.
 * Strips DOCTYPE declarations (including internal DTD subsets) and ignores external entities to prevent XXE.
 */
export function parseFileZillaXml(xml: string): ParsedFileZillaSite[] {
  if (typeof xml !== 'string' || xml.length > MAX_XML_BYTES) {
    throw new Error('Invalid or oversized XML file');
  }
  // Reject DTD / internal subset / ENTITY / notation blocks completely
  const safeXml = xml
    .replace(/<!DOCTYPE[\s\S]*?(?:\]\s*>|>)/gi, '')
    .replace(/<!ENTITY[\s\S]*?>/gi, '')
    .replace(/<!NOTATION[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const results: ParsedFileZillaSite[] = [];
  const folderStack: string[] = [];

  // Tokenize Folder open/close and Server blocks in document order to preserve group names
  const tokenRe = /<Folder[^>]*>([^<]*)|<\/Folder>|<Server>([\s\S]*?)<\/Server>/gi;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(safeXml)) !== null) {
    const token = match[0];
    if (/^<Folder/i.test(token)) {
      const folderName = unescapeXml((match[1] ?? '').trim());
      folderStack.push(folderName);
      continue;
    }
    if (/^<\/Folder>/i.test(token)) {
      folderStack.pop();
      continue;
    }

    const block = match[2] ?? '';
    const host = extractTag(block, 'Host');
    if (!host) continue;

    const protocol = mapFileZillaProtocol(extractTag(block, 'Protocol'));
    const portNum = Number.parseInt(extractTag(block, 'Port'), 10);
    const defaultPort = protocol === 'sftp' ? 22 : protocol === 'ftps-implicit' ? 990 : 21;
    const name = extractTag(block, 'Name') || host;
    const username = extractTag(block, 'User');
    const localRoot = extractTag(block, 'LocalDir');
    const remoteRoot = decodeFileZillaRemoteDir(extractTag(block, 'RemoteDir'));
    const group = folderStack.filter(Boolean).join(' / ').slice(0, 48) || 'FileZilla Import';

    const passMatch = block.match(/<Pass(?:\s+encoding="([^"]*)")?>([\s\S]*?)<\/Pass>/i);
    let plainPassword: string | undefined;
    if (passMatch) {
      const encoding = (passMatch[1] ?? '').toLowerCase();
      const rawPass = unescapeXml(passMatch[2].trim());
      if (rawPass) {
        plainPassword =
          encoding === 'base64' ? Buffer.from(rawPass, 'base64').toString('utf8') : rawPass;
      }
    }

    results.push({
      name,
      group,
      protocol,
      host,
      port: Number.isInteger(portNum) && portNum > 0 && portNum <= 65535 ? portNum : defaultPort,
      username,
      remoteRoot,
      localRoot,
      hasPassword: Boolean(plainPassword),
      plainPassword,
      selected: true,
    });
  }

  return results;
}

export function loadFileZillaCandidates(xmlPath?: string): ParsedFileZillaSite[] {
  const target = xmlPath || getDefaultFileZillaPath();
  if (!fs.existsSync(target)) {
    return [];
  }
  const stat = fs.lstatSync(target);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error('Selected FileZilla XML must be a regular file');
  }
  if (stat.size > MAX_XML_BYTES) {
    throw new Error('FileZilla XML file exceeds 5 MB limit');
  }
  const content = fs.readFileSync(target, 'utf8');
  return parseFileZillaXml(content);
}
