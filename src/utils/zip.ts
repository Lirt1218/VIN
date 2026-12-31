/**
 * 客户端 ZIP 打包工具
 * 纯前端处理，单次 DOM 下载与手动保存链接
 */
import JSZip from 'jszip';
import { validateVin, sanitizeVinInput } from './vin';

export interface PackItem {
  id: string;
  file: File;
  previewUrl: string;
  vin: string;
}

export interface DownloadResult {
  filename: string;
  blob: Blob;
  url: string;
  size: number;
}

/**
 * Trigger exactly ONE automatic download. The returned URL also backs the
 * explicit fallback link, so callers retain it until the link is dismissed.
 */
export function triggerDownload(blob: Blob, filename: string): string {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  try {
    a.click();
  } catch (err) {
    console.warn('Automatic download failed; use the save link.', err);
  } finally {
    a.remove();
  }
  return url;
}

/** Delay revocation of old links in case a browser is still saving the file. */
export function releaseDownload(url: string): void {
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function downloadBlob(blob: Blob, filename: string): string {
  const url = triggerDownload(blob, filename);
  releaseDownload(url);
  return url;
}

const imageTypes = new Map([
  ['image/jpeg', 'jpg'], ['image/jpg', 'jpg'],
  ['image/png', 'png'], ['image/webp', 'webp'],
]);

/** Allow only the supported image types and canonical safe ZIP extensions. */
export function getImageExtension(file: Pick<File, 'name' | 'type'>): string | null {
  const mime = file.type.toLowerCase();
  if (imageTypes.has(mime)) return imageTypes.get(mime)!;
  if (mime && mime !== 'application/octet-stream') return null;
  const ext = file.name.match(/\.(jpe?g|png|webp)$/i)?.[1].toLowerCase();
  return ext === 'jpeg' ? 'jpg' : ext ?? null;
}

function validatePackItem(item: PackItem): { vin: string; ext: string } {
  const vin = sanitizeVinInput(item.vin);
  if (!validateVin(vin).hasValidFormat) throw new Error('VIN 格式不合法');
  const ext = getImageExtension(item.file);
  if (!ext) throw new Error('仅支持 JPG、PNG、WebP 图片');
  return { vin, ext };
}

/**
 * 格式化文件大小
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.max(0, Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k))));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

/**
 * 打包单个车辆照片为 {VIN}.zip
 * 内部结构：{VIN}/{VIN}.{ext}
 */
export async function packSingleVinZip(item: PackItem, copyNumber = 1): Promise<DownloadResult> {
  const { vin: cleanVin, ext } = validatePackItem(item);
  const zip = new JSZip();
  const targetFileName = `${cleanVin}.${ext}`;

  // 读取底层 ArrayBuffer 确保数据稳定
  const arrayBuffer = await item.file.arrayBuffer();

  // 创建 {VIN}/ 目录，并将图片放入其中
  const folder = zip.folder(cleanVin);
  if (!folder) throw new Error('创建 ZIP 目录失败');

  folder.file(targetFileName, arrayBuffer);

  const content = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const filename = copyNumber === 1 ? `${cleanVin}.zip` : `${cleanVin}_${copyNumber}.zip`;
  const url = triggerDownload(content, filename);

  return {
    filename,
    blob: content,
    url,
    size: content.size,
  };
}

/**
 * 逐个下载所有有效项的独立 {VIN}.zip
 */
export async function packMultipleVinZipsIndividually(
  items: PackItem[],
  onProgress?: (current: number, total: number, filename: string) => void
): Promise<DownloadResult[]> {
  const total = items.length;
  const results: DownloadResult[] = [];

  const counts = new Map<string, number>();
  // Reject malformed input before triggering any downloads.
  items.forEach(validatePackItem);
  try {
    for (let i = 0; i < total; i++) {
      const item = items[i];
      const { vin } = validatePackItem(item);
      const count = (counts.get(vin) ?? 0) + 1;
      counts.set(vin, count);
      const filename = count === 1 ? `${vin}.zip` : `${vin}_${count}.zip`;
      onProgress?.(i + 1, total, filename);
      const result = await packSingleVinZip(item, count);
      if (results.length) releaseDownload(results[results.length - 1].url);
      results.push(result);

      if (i < total - 1) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  } catch (error) {
    if (results.length) releaseDownload(results[results.length - 1].url);
    throw error;
  }

  return results;
}

/**
 * 打包所有有效项为汇总归档文件
 * 解压后直接展开所有包含的 [VIN]/ 文件夹，无多余包装层
 */
export async function packAllVinsIntoConsolidatedZip(
  items: PackItem[],
  archiveName?: string,
  onProgress?: (percentage: number, statusText: string) => void
): Promise<DownloadResult> {
  if (!items.length) throw new Error('没有可打包的图片');
  items.forEach(validatePackItem);
  const zip = new JSZip();
  const total = items.length;
  const vinImageCountMap = new Map<string, number>();

  for (let i = 0; i < total; i++) {
    const item = items[i];
    const { vin: cleanVin, ext } = validatePackItem(item);

    const count = (vinImageCountMap.get(cleanVin) || 0) + 1;
    vinImageCountMap.set(cleanVin, count);
    const targetFileName = count === 1 ? `${cleanVin}.${ext}` : `${cleanVin}_${count}.${ext}`;

    const arrayBuffer = await item.file.arrayBuffer();

    // 在 ZIP 根路径下直接为每个 VIN 创建独立文件夹，解压后直接展开所有包含的文件夹
    const folder = zip.folder(cleanVin);
    if (!folder) throw new Error('创建 ZIP 目录失败');
    folder.file(targetFileName, arrayBuffer);

    if (onProgress) {
      const pct = Math.round(((i + 1) / total) * 50);
      onProgress(pct, `处理进度 ${i + 1}/${total} (${cleanVin})`);
    }
  }

  if (onProgress) {
    onProgress(55, '正在压缩汇总归档文件...');
  }

  const content = await zip.generateAsync(
    {
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (metadata) => {
      if (onProgress) {
        const pct = 55 + Math.round(metadata.percent * 0.45);
        onProgress(pct, `压缩进度 ${Math.round(metadata.percent)}%`);
      }
    }
  );

  const defaultName = `VIN_ARCHIVE_${new Date().toISOString().slice(0, 10)}.zip`;
  const filename = archiveName || defaultName;
  const url = triggerDownload(content, filename);

  return {
    filename,
    blob: content,
    url,
    size: content.size,
  };
}
