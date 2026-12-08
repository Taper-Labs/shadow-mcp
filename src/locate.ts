// Finding the Vault folder: --vault, then SHADOW_VAULT, then the folders the
// Shadow app uses by default on macOS and Windows. Read-only checks only.

import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { readVaultText } from './files.js';
import { parseFrontmatter } from './markdown.js';

export const NO_VAULT_MESSAGE =
  'No Shadow Vault was found, so open Shadow → Settings → Meeting → Vault location, copy that folder path and pass it with --vault (or set SHADOW_VAULT).';

/** The error for an explicit path that is not a Vault. */
export function notAVaultMessage(path: string): string {
  return `"${path}" is not a Shadow Vault folder. Open Shadow → Settings → Meeting → Vault location, copy that folder path and pass it with --vault (or set SHADOW_VAULT).`;
}

/** `~` and `~/…` (also `~\…` on Windows) under the home folder. */
export function expandHome(path: string, platform: NodeJS.Platform = process.platform): string {
  if (path === '~') return homedir();
  if (path.startsWith('~/') || (platform === 'win32' && path.startsWith('~\\'))) return join(homedir(), path.slice(2));
  return path;
}

/**
 * An explicit path as typed or pasted: without one pair of surrounding
 * quotes (Windows Explorer's "Copy as path" adds them) and, on Windows,
 * without the `\\?\` long-path prefix, which the file checks here do not take.
 */
export function cleanExplicitPath(value: string, platform: NodeJS.Platform = process.platform): string {
  let path = value.trim();
  if (path.length >= 2 && (path[0] === '"' || path[0] === "'") && path.endsWith(path[0])) path = path.slice(1, -1).trim();
  if (platform === 'win32') {
    if (/^\\\\\?\\UNC\\/iu.test(path)) path = `\\\\${path.slice(8)}`;
    else if (path.startsWith('\\\\?\\')) path = path.slice(4);
  }
  return expandHome(path, platform);
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function hasVaultGuide(root: string): boolean {
  return parseFrontmatter(readVaultText(root, 'SHADOW.md')).data.get('type')?.trim() === 'shadow-vault';
}

/** Looks for a meeting page under `rel` (inside the real `root`) without following symbolic links. */
function hasMeetingPage(root: string, rel: string, depth: number): boolean {
  if (depth > 6) return false;
  let entries;
  try {
    entries = readdirSync(join(root, rel), { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const child = `${rel}/${entry.name}`;
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      if (parseFrontmatter(readVaultText(root, child)).data.get('type')?.trim().toLowerCase() === 'meeting') return true;
    } else if (entry.isDirectory() && hasMeetingPage(root, child, depth + 1)) {
      return true;
    }
  }
  return false;
}

/** A folder is a Vault when it holds a `SHADOW.md` guide or at least one meeting page under `Meetings/`. */
export function isVaultFolder(path: string): boolean {
  if (!isDirectory(path)) return false;
  try {
    const root = realpathSync(path);
    if (hasVaultGuide(root)) return true;
    return lstatSync(join(root, 'Meetings')).isDirectory() && hasMeetingPage(root, 'Meetings', 0);
  } catch {
    return false;
  }
}

function numberedSiblings(parent: string, baseName: string): string[] {
  let names: string[] = [];
  try {
    names = readdirSync(parent);
  } catch {
    return [];
  }
  const numbered = names
    .filter((name) => name.startsWith(`${baseName} `) && /^\d+$/u.test(name.slice(baseName.length + 1)))
    .sort((a, b) => Number(a.slice(baseName.length + 1)) - Number(b.slice(baseName.length + 1)));
  return [join(parent, baseName), ...numbered.map((name) => join(parent, name))];
}

/** The Windows resource id of the Documents folder's name, which its `desktop.ini` cites. */
const DOCUMENTS_RESOURCE = /^\s*LocalizedResourceName\s*=\s*@[^\r\n]*,\s*-21770\s*$/imu;
const DESKTOP_INI_MAX_BYTES = 64 * 1024;

/** True when `folder` holds a `desktop.ini` naming it the Documents folder (UTF-16 or UTF-8). */
function isDocumentsFolder(folder: string): boolean {
  try {
    const path = join(folder, 'desktop.ini');
    const stats = statSync(path);
    if (!stats.isFile() || stats.size > DESKTOP_INI_MAX_BYTES) return false;
    const bytes = readFileSync(path);
    const text = bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le') : bytes.toString('utf8');
    return DOCUMENTS_RESOURCE.test(text);
  } catch {
    return false;
  }
}

/**
 * The Documents folders that OneDrive backs up, found under the OneDrive
 * folders: when OneDrive protects Documents, Windows moves it to
 * `%OneDrive%\Documents`, or under a translated name such as `%OneDrive%\문서`,
 * and that folder's `desktop.ini` names it with the Documents resource. Costs
 * one listing per OneDrive folder and a look at each subfolder's small
 * `desktop.ini`; no process is started.
 */
export function oneDriveDocumentsFolders(oneDriveRoots: string[]): string[] {
  const found: string[] = [];
  for (const root of oneDriveRoots) {
    let entries;
    try {
      entries = readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const folder = join(root, entry.name);
      if (isDocumentsFolder(folder)) found.push(folder);
    }
  }
  return found;
}

const oneDriveDocumentsCache = new Map<string, string[]>();

/** `oneDriveDocumentsFolders`, looked up once per process for the same OneDrive folders. */
function cachedOneDriveDocuments(oneDriveRoots: string[]): string[] {
  const key = oneDriveRoots.join('\n');
  let found = oneDriveDocumentsCache.get(key);
  if (!found) {
    found = oneDriveDocumentsFolders(oneDriveRoots);
    oneDriveDocumentsCache.set(key, found);
  }
  return found;
}

interface DefaultFolders {
  /** Folders that may hold `Shadow`, `Shadow 2`, … in order. */
  documents: string[];
  /** The folder holding Shadow's app data (`Shadow/User Data`). */
  appData: string;
}

/**
 * Where the Shadow app keeps its default Vault on `platform`: `Shadow` in the
 * Documents folder (Electron's `app.getPath('documents')`, or the app's own
 * `SHADOW_DOCUMENTS_PATH` override) and its app data folder.
 */
function defaultFolders(home: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv): DefaultFolders {
  const documentsOverride = env['SHADOW_DOCUMENTS_PATH']?.trim();
  if (platform === 'win32') {
    const oneDriveRoots = [...new Set(['OneDrive', 'OneDriveCommercial', 'OneDriveConsumer'].map((name) => env[name]?.trim() ?? '').filter(Boolean))];
    const documents = documentsOverride
      ? [documentsOverride]
      : [...cachedOneDriveDocuments(oneDriveRoots), join(home, 'Documents'), ...oneDriveRoots.map((root) => join(root, 'Documents'))];
    return { documents: [...new Set(documents)], appData: env['APPDATA']?.trim() || join(home, 'AppData', 'Roaming') };
  }
  return {
    documents: [documentsOverride || join(home, 'Documents')],
    appData: join(home, 'Library', 'Application Support'),
  };
}

/**
 * The app's default Vault folders: `Shadow` in Documents, then `Vault` in its
 * app data folder (`~/Library/Application Support/Shadow/User Data` on macOS,
 * `%APPDATA%\Shadow\User Data` on Windows). With `home` given and no `env`,
 * the environment is not read, so tests stay away from the real folders.
 */
export function defaultVaultCandidates(
  home?: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = home === undefined ? process.env : {},
): string[] {
  const folders = defaultFolders(home ?? homedir(), platform, env);
  const userData = join(folders.appData, 'Shadow', 'User Data');
  return [
    ...folders.documents.flatMap((documents) => numberedSiblings(documents, 'Shadow')),
    ...numberedSiblings(userData, 'Vault'),
    ...numberedSiblings(userData, 'Shadow'),
  ];
}

/** A usable explicit value: cleaned, and not empty or an unfilled `${...}` client placeholder. */
function explicitValue(value: string | undefined): string | undefined {
  const cleaned = value === undefined ? '' : cleanExplicitPath(value);
  return cleaned && !cleaned.includes('${') ? cleaned : undefined;
}

interface VaultOptions {
  flag?: string | undefined;
  env?: string | undefined;
  home?: string;
}

/** The absolute path given by `--vault` or `SHADOW_VAULT`, or undefined when neither is given. */
export function explicitVaultPath(options: VaultOptions): string | undefined {
  const explicit = explicitValue(options.flag) ?? explicitValue(options.env);
  return explicit ? resolve(explicit) : undefined;
}

/** The sentence to show when `resolveVault` finds nothing for these options. */
export function missingVaultMessage(options: VaultOptions): string {
  const explicit = explicitVaultPath(options);
  return explicit ? notAVaultMessage(explicit) : NO_VAULT_MESSAGE;
}

/**
 * The Vault root to use, or null. An explicit `--vault` or `SHADOW_VAULT`
 * is the only candidate when given, so a wrong path is reported instead of
 * silently serving another folder.
 */
export function resolveVault(options: VaultOptions): string | null {
  const explicit = explicitVaultPath(options);
  const candidates = explicit ? [explicit] : defaultVaultCandidates(options.home).map((candidate) => resolve(candidate));
  return candidates.find(isVaultFolder) ?? null;
}
