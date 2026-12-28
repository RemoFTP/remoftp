import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FileZillaImportCandidate, Protocol } from '../types';

export interface ParsedFileZillaSite extends FileZillaImportCandidate {
  plainPassword?: string;
}

function unescapeXml(str: string): string {
  return str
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
 * Strips DOCTYPE declarations and ignores external entities to prevent XXE.
 */
export function parseFileZillaXml(xml: string): ParsedFileZillaSite[] {
  if (typeof xml !== 'string' || xml.length > 5 * 1024 * 1024) {
    throw new Error('Invalid or oversized XML file');
  }
  // Reject DTD/ENTITY blocks entirely
  const safeXml = xml.replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!ENTITY[\s\S]*?>/gi, '');
  const results: ParsedFileZillaSite[] = [];
  const serverRe = /<Server>([\s\S]*?)<\/Server>/gi;

  let match: RegExpExecArray | null;
  while ((match = serverRe.exec(safeXml)) !== null) {
    const block = match[1];
    const host = extractTag(block, 'Host');
    if (!host) continue;

    const protocol = mapFileZillaProtocol(extractTag(block, 'Protocol'));
    const portNum = Number.parseInt(extractTag(block, 'Port'), 10);
    const defaultPort = protocol === 'sftp' ? 22 : protocol === 'ftps-implicit' ? 990 : 21;
    const name = extractTag(block, 'Name') || host;
    const username = extractTag(block, 'User');
    const localRoot = extractTag(block, 'LocalDir');
    const remoteRoot = decodeFileZillaRemoteDir(extractTag(block, 'RemoteDir'));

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
      group: 'FileZilla Import',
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
  const content = fs.readFileSync(target, 'utf8');
  return parseFileZillaXml(content);
}
