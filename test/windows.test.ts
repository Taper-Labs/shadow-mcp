// Windows: the paths people paste, where the Shadow app keeps its Vault on
// Windows, files written with Windows line ends, and (on Windows itself) the
// spellings of one folder that Windows accepts. Pure cases run everywhere.

import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanExplicitPath, defaultVaultCandidates, missingVaultMessage, oneDriveDocumentsFolders, resolveVault } from '../src/locate.js';
import { findPerson, getMeeting, getTranscript, listActionItems, listMeetings, searchMeetingsTool } from '../src/tools.js';
import type { VaultIndex } from '../src/types.js';
import { buildIndex } from '../src/vault.js';
import { IDS, meetingNotes, removeDir, tempDir, writeGuide, writeMeeting, writeStandardVault } from './helpers/vault.js';

const dirs: string[] = [];
function vault(): string {
  const dir = tempDir();
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  while (dirs.length > 0) removeDir(dirs.pop() ?? '');
});

/** A `desktop.ini` as Windows writes it: UTF-16 LE with a byte-order mark. */
function writeDesktopIni(folder: string, resource: number, encoding: 'utf16le' | 'utf8' = 'utf16le'): void {
  mkdirSync(folder, { recursive: true });
  const text = `\r\n[.ShellClassInfo]\r\nLocalizedResourceName=@%SystemRoot%\\system32\\windows.storage.dll,${resource}\r\nIconResource=%SystemRoot%\\system32\\imageres.dll,-112\r\n`;
  writeFileSync(join(folder, 'desktop.ini'), encoding === 'utf16le' ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]) : text);
}

describe('an explicit Vault path as people paste it', () => {
  it('drops one pair of surrounding quotes, as Explorer\'s "Copy as path" adds', () => {
    expect(cleanExplicitPath('"C:\\Users\\Ann\\Documents\\Shadow"', 'win32')).toBe('C:\\Users\\Ann\\Documents\\Shadow');
    expect(cleanExplicitPath("  'C:\\Vault'  ", 'win32')).toBe('C:\\Vault');
    expect(cleanExplicitPath('"/Users/ann/Documents/Shadow"', 'darwin')).toBe('/Users/ann/Documents/Shadow');
    expect(cleanExplicitPath('"C:\\Vault', 'win32')).toBe('"C:\\Vault');
    expect(cleanExplicitPath('""', 'win32')).toBe('');
  });

  it('on Windows, drops the \\\\?\\ prefix and expands ~\\', () => {
    expect(cleanExplicitPath('\\\\?\\C:\\Users\\Ann\\Shadow', 'win32')).toBe('C:\\Users\\Ann\\Shadow');
    expect(cleanExplicitPath('\\\\?\\UNC\\server\\share\\Shadow', 'win32')).toBe('\\\\server\\share\\Shadow');
    expect(cleanExplicitPath('~\\Documents\\Shadow', 'win32')).toBe(join(homedir(), 'Documents\\Shadow'));
    // Elsewhere a backslash is part of a name.
    expect(cleanExplicitPath('~\\Documents', 'darwin')).toBe('~\\Documents');
    expect(cleanExplicitPath('\\\\?\\C:\\x', 'darwin')).toBe('\\\\?\\C:\\x');
  });

  it('finds the Vault from a quoted --vault or SHADOW_VAULT and names the unquoted path when it is not one', () => {
    const root = vault();
    writeStandardVault(root);
    expect(resolveVault({ flag: `"${root}"` })).toBe(root);
    expect(resolveVault({ env: ` "${root}" ` })).toBe(root);
    const missing = join(root, 'missing');
    expect(missingVaultMessage({ flag: `"${missing}"` })).toContain(`"${missing}" is not a Shadow Vault folder.`);
  });
});

describe('the default Vault folders on Windows', () => {
  it('are Documents\\Shadow (numbered too), then Shadow\\User Data\\Vault in %APPDATA%', () => {
    const home = vault();
    const appData = join(home, 'AppData', 'Roaming');
    writeGuide(join(home, 'Documents', 'Shadow 2'));
    mkdirSync(join(appData, 'Shadow', 'User Data'), { recursive: true });
    expect(defaultVaultCandidates(home, 'win32')).toEqual([
      join(home, 'Documents', 'Shadow'),
      join(home, 'Documents', 'Shadow 2'),
      join(appData, 'Shadow', 'User Data', 'Vault'),
      join(appData, 'Shadow', 'User Data', 'Shadow'),
    ]);
    const roaming = join(home, 'Elsewhere', 'Roaming');
    mkdirSync(join(roaming, 'Shadow', 'User Data'), { recursive: true });
    expect(defaultVaultCandidates(home, 'win32', { APPDATA: roaming })).toContain(join(roaming, 'Shadow', 'User Data', 'Vault'));
  });

  it('start with the Documents folder OneDrive moved, whatever its translated name', () => {
    const home = vault();
    const oneDrive = join(home, 'OneDrive');
    writeDesktopIni(join(oneDrive, '문서'), -21770);
    writeDesktopIni(join(oneDrive, '사진'), -21779);
    writeGuide(join(oneDrive, '사진', 'Shadow'));
    mkdirSync(join(oneDrive, 'Projects'), { recursive: true });
    mkdirSync(join(home, 'Documents'), { recursive: true });
    expect(oneDriveDocumentsFolders([oneDrive])).toEqual([join(oneDrive, '문서')]);
    const env = { OneDrive: oneDrive, OneDriveConsumer: oneDrive };
    expect(defaultVaultCandidates(home, 'win32', env)[0]).toBe(join(oneDrive, '문서', 'Shadow'));
    expect(defaultVaultCandidates(home, 'win32', env)).toContain(join(home, 'Documents', 'Shadow'));
    expect(defaultVaultCandidates(home, 'win32', env)).not.toContain(join(oneDrive, '사진', 'Shadow'));
  });

  it('read a UTF-8 desktop.ini too, and skip OneDrive folders that are missing', () => {
    const home = vault();
    const business = join(home, 'OneDrive - Acme');
    writeDesktopIni(join(business, 'Documents'), -21770, 'utf8');
    expect(oneDriveDocumentsFolders([join(home, 'missing'), business])).toEqual([join(business, 'Documents')]);
  });

  it('follow the app\'s SHADOW_DOCUMENTS_PATH override', () => {
    const home = vault();
    const documents = join(home, 'Docs');
    mkdirSync(documents, { recursive: true });
    mkdirSync(join(home, 'Documents'), { recursive: true });
    const candidates = defaultVaultCandidates(home, 'win32', { SHADOW_DOCUMENTS_PATH: documents, OneDrive: join(home, 'OneDrive') });
    expect(candidates[0]).toBe(join(documents, 'Shadow'));
    expect(candidates).not.toContain(join(home, 'Documents', 'Shadow'));
    expect(defaultVaultCandidates(home, 'darwin', { SHADOW_DOCUMENTS_PATH: documents })[0]).toBe(join(documents, 'Shadow'));
  });
});

/** Every tool's answer over the standard Vault, for comparing two copies of it. */
function everyAnswer(index: VaultIndex): unknown[] {
  return [
    listMeetings(index, {}),
    searchMeetingsTool(index, { query: 'budget' }),
    searchMeetingsTool(index, { query: 'action', scope: ['notes'] }),
    ...index.meetings.map((meeting) => getMeeting(index, { id: meeting.id })),
    ...index.meetings.filter((meeting) => meeting.hasTranscript).map((meeting) => getTranscript(index, { id: meeting.id })),
    getMeeting(index, { id: IDS.planning, material: 'Meeting Notes' }),
    listActionItems(index, {}),
    findPerson(index, { query: 'example.com' }),
  ];
}

/** Rewrites every `.md` under `dir` with CRLF line ends and a byte-order mark, as some Windows editors and tools save. */
function toWindowsText(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) toWindowsText(path);
    else if (entry.name.endsWith('.md')) writeFileSync(path, `\ufeff${readFileSync(path, 'utf8').replace(/\n/gu, '\r\n')}`);
  }
}

describe('files with Windows line ends', () => {
  it('give every tool the same answer as the same Vault with LF line ends', () => {
    const unix = vault();
    writeStandardVault(unix);
    const windows = vault();
    cpSync(unix, windows, { recursive: true });
    toWindowsText(windows);
    const answers = everyAnswer(buildIndex(windows));
    expect(answers).toEqual(everyAnswer(buildIndex(unix)));
    expect(JSON.stringify(answers)).not.toMatch(/\\r|\\ufeff|\ufeff/u);
  });
});

describe.skipIf(process.platform !== 'win32')('one Vault under the spellings Windows accepts', () => {
  /** The 8.3 short form of `path`, or null when the volume keeps no short names. */
  function shortPath(path: string): string | null {
    const out = spawnSync('cmd.exe', ['/d', '/s', '/c', `"for %I in ("${path}") do @echo %~sI"`], {
      encoding: 'utf8',
      windowsHide: true,
      windowsVerbatimArguments: true,
    }).stdout.trim();
    return out && out.toLowerCase() !== path.toLowerCase() ? out : null;
  }

  function expectReadable(spelling: string): void {
    const root = resolveVault({ flag: spelling });
    expect(root, spelling).not.toBeNull();
    const index = buildIndex(root ?? '');
    expect(index.meetings, spelling).toHaveLength(4);
    expect(getTranscript(index, { id: IDS.planning }).total_lines, spelling).toBeGreaterThan(0);
    expect(getMeeting(index, { id: IDS.planning }).materials.map((m) => m.text.length), spelling).not.toContain(0);
  }

  it('reads every meeting through lower case, forward slashes, a trailing backslash and the short 8.3 name', () => {
    const parent = vault();
    const root = join(parent, 'Shadow Vault with a long name');
    writeStandardVault(root);
    const spellings = [root, root.toLowerCase(), root.replace(/\\/gu, '/'), `${root}\\`, `"${root}"`];
    const short = shortPath(root);
    if (short) spellings.push(short);
    for (const spelling of spellings) expectReadable(spelling);
  });

  it('reads a meeting whose path is longer than 260 characters', () => {
    const root = vault();
    writeGuide(root);
    const title = `Quarterly planning ${'and review '.repeat(12)}`.trim();
    const folder = writeMeeting(root, {
      id: 'cccccccccccccccccccccccccccccccc',
      title,
      date: '2026-11-20',
      transcript: ['[00:03] Ben Ortiz: Long path check.'],
      notes: meetingNotes({ overview: 'Long path overview' }),
    });
    expect(join(root, folder, `${title}.md`).length).toBeGreaterThan(260);
    const index = buildIndex(root);
    expect(index.meetings.map((m) => m.title)).toEqual([title]);
    expect(getTranscript(index, { id: 'cccccccccccccccccccccccccccccccc' }).text).toContain('Long path check.');
    expect(searchMeetingsTool(index, { query: 'overview' }).total_meetings_matched).toBe(1);
  });
});
