import React, { useState } from 'react';
import { 
  validateVin, 
  sanitizeVinInput, 
  fixVinCheckDigit, 
  VinValidationResult 
} from '../utils/vin';
import { PackItem, formatBytes, packSingleVinZip, DownloadResult } from '../utils/zip';

interface VinCardProps {
  item: PackItem;
  index: number;
  onUpdateVin: (id: string, vin: string) => void;
  onRemove: (id: string) => void;
  onPreview: (item: PackItem) => void;
  onToast?: (message: string, type: 'success' | 'warning' | 'error') => void;
  onDownloadReady?: (result: DownloadResult) => void;
}

export const VinCard: React.FC<VinCardProps> = ({
  item,
  index,
  onUpdateVin,
  onRemove,
  onPreview,
  onToast,
  onDownloadReady,
}) => {
  const [isPacking, setIsPacking] = useState(false);
  const validation: VinValidationResult = validateVin(item.vin);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const sanitized = sanitizeVinInput(e.target.value);
    onUpdateVin(item.id, sanitized);
  };

  const handleQuickFix = () => {
    const fixed = fixVinCheckDigit(item.vin);
    onUpdateVin(item.id, fixed);
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const sanitized = sanitizeVinInput(text);
      if (sanitized) {
        onUpdateVin(item.id, sanitized);
      }
    } catch {
      // 剪贴板权限受限时忽略
    }
  };

  const handleClear = () => {
    onUpdateVin(item.id, '');
  };

  const handlePack = async () => {
    if (validation.status === 'error') {
      return;
    }

    try {
      setIsPacking(true);
      const result = await packSingleVinZip(item);
      onDownloadReady?.(result);
      onToast?.(`已打包并触发下载: ${result.filename}`, 'success');
    } catch (err) {
      console.error('打包失败:', err);
      onToast?.(`打包失败: ${err instanceof Error ? err.message : '处理异常'}`, 'error');
    } finally {
      setIsPacking(false);
    }
  };

  const canPack = validation.status === 'valid' || validation.status === 'warning';

  const statusText = validation.status === 'valid' ? '校验通过' : validation.status === 'warning' ? '校验位不符，请核对' : '格式不合法';

  return (
    <article className="card">
      <button type="button" className="card-img-wrapper" onClick={() => onPreview(item)} aria-label={`预览 ${item.file.name}`}>
        <img className="card-image" src={item.previewUrl} alt={item.file.name} loading="lazy" />
        <span className="card-img-badge">#{String(index + 1).padStart(3, '0')}</span>
      </button>

      <div className="card-body">
        <div className="file-meta"><span className="card-filename" title={item.file.name}>{item.file.name}</span><span className="file-size">{formatBytes(item.file.size)}</span></div>
        <div className="vin-label-row">
          <label htmlFor={`vin-${item.id}`}>VIN <span className="vin-count">{item.vin.length} / 17</span></label>
          <div className="input-actions">
            <button type="button" className="mini-control" onClick={handlePaste}>粘贴</button>
            {item.vin && <button type="button" className="mini-control" onClick={handleClear}>清空</button>}
            {validation.canFix && <button type="button" className="btn-fix" onClick={handleQuickFix}>修正校验位</button>}
          </div>
        </div>
        <input id={`vin-${item.id}`} className={`vin-input status-${validation.status}`} type="text" value={item.vin}
          onChange={handleInputChange} placeholder="请输入17位 VIN" spellCheck={false} autoCapitalize="characters" />
      </div>
      <div className="card-result">
        <div className={`status-badge status-${validation.status}`}>{statusText}</div>
        <span className={`vin-status-text status-${validation.status}`}>{validation.status === 'valid' ? '第 9 位校验值匹配' : validation.message}</span>
        <div className="card-actions">
          <button type="button" className={`control ${validation.status === 'valid' ? 'primary' : validation.status === 'warning' ? 'warning-control' : ''}`} disabled={!canPack || isPacking}
            onClick={handlePack}>{isPacking ? '打包中...' : validation.status === 'warning' ? '仍然打包' : '打包'}</button>
          <button type="button" className="control danger-control" onClick={() => onRemove(item.id)}>移除</button>
        </div>
      </div>
    </article>
  );
};
