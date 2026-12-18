import "server-only";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

export type BackupFileEntry = {
  name: string;
  sizeBytes: number;
  sizeFormatted: string;
  modifiedAt: Date;
};

export type BackupDirectoryStatus = {
  available: boolean;
  dir: string;
  files: BackupFileEntry[];
};

const BACKUP_EXT_RE = /\.(sql|sql\.gz|dump)$/i;

export function getBackupDir(): string {
  return (process.env.BACKUP_DIR ?? "").trim() || "/backups";
}

export function isValidBackupFilename(name: string): boolean {
  if (!name || name.length > 200) return false;
  if (path.basename(name) !== name) return false;
  if (name.includes("..") || name.includes("/") || name.includes("\\")) return false;
  return BACKUP_EXT_RE.test(name);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 Б";
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} КБ`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} МБ`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2).replace(".", ",")} ГБ`;
}

export async function getBackupDirectoryStatus(): Promise<BackupDirectoryStatus> {
  const dir = getBackupDir();
  try {
    const names = await readdir(dir);
    const matched = names.filter((n) => isValidBackupFilename(n));
    const entries: BackupFileEntry[] = [];
    for (const name of matched) {
      try {
        const st = await stat(path.join(dir, name));
        if (!st.isFile()) continue;
        entries.push({
          name,
          sizeBytes: st.size,
          sizeFormatted: formatBytes(st.size),
          modifiedAt: st.mtime,
        });
      } catch {
        // Игнорируем файлы, удалённые в момент сканирования
      }
    }
    entries.sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime());
    return { available: true, dir, files: entries };
  } catch {
    return { available: false, dir, files: [] };
  }
}
