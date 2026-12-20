import archiveManifest from "../../public/downloads/manifest.json";

interface DownloadManifestEntry {
  size: number;
  images: number;
  built: string;
  filename: string;
}

const manifest: Record<string, DownloadManifestEntry> = archiveManifest;

export interface DownloadInfo {
  url: string;
  sizeFormatted: string;
  images: number;
  filename: string;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000_000)
    return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  return `${bytes} B`;
}

export function getDownloadInfo(model: string): DownloadInfo | null {
  if (!Object.hasOwn(manifest, model)) return null;
  const entry = manifest[model];
  return {
    url: `/downloads/${entry.filename}`,
    sizeFormatted: formatBytes(entry.size),
    images: entry.images,
    filename: entry.filename,
  };
}
