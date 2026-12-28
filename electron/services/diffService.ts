import { diffLines } from 'diff';
import type { DiffResult } from '../types';

const MAX_DIFF_BYTES = 1.5 * 1024 * 1024;

export function isLikelyBinary(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return true;
  }
  return false;
}

export function buildTextDiff(
  relativePath: string,
  leftLabel: string,
  rightLabel: string,
  leftBuf: Buffer | null,
  rightBuf: Buffer | null,
): DiffResult {
  const lLen = leftBuf?.length ?? 0;
  const rLen = rightBuf?.length ?? 0;

  if (lLen > MAX_DIFF_BYTES || rLen > MAX_DIFF_BYTES) {
    return {
      relativePath,
      leftLabel,
      rightLabel,
      isBinary: false,
      tooLarge: true,
      lines: [],
      stats: { added: 0, removed: 0 },
    };
  }

  if ((leftBuf && isLikelyBinary(leftBuf)) || (rightBuf && isLikelyBinary(rightBuf))) {
    return {
      relativePath,
      leftLabel,
      rightLabel,
      isBinary: true,
      tooLarge: false,
      lines: [],
      stats: { added: 0, removed: 0 },
    };
  }

  const leftText = leftBuf ? leftBuf.toString('utf8') : '';
  const rightText = rightBuf ? rightBuf.toString('utf8') : '';
  const parts = diffLines(leftText, rightText);

  const lines: DiffResult['lines'] = [];
  let leftLine = 1;
  let rightLine = 1;
  let added = 0;
  let removed = 0;

  for (const part of parts) {
    const rawLines = part.value.replace(/\r\n/g, '\n').split('\n');
    // Remove trailing empty line produced by split on ending newline
    if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
      rawLines.pop();
    }
    for (const content of rawLines) {
      if (part.added) {
        lines.push({ type: 'add', rightLine: rightLine++, content });
        added++;
      } else if (part.removed) {
        lines.push({ type: 'remove', leftLine: leftLine++, content });
        removed++;
      } else {
        lines.push({ type: 'same', leftLine: leftLine++, rightLine: rightLine++, content });
      }
      if (lines.length >= 4000) {
        return {
          relativePath,
          leftLabel,
          rightLabel,
          isBinary: false,
          tooLarge: true,
          lines,
          stats: { added, removed },
        };
      }
    }
  }

  return {
    relativePath,
    leftLabel,
    rightLabel,
    isBinary: false,
    tooLarge: false,
    lines,
    stats: { added, removed },
  };
}
