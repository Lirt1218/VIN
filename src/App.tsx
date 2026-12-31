import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { VinCard } from './components/VinCard';
import { ImageModal } from './components/ImageModal';
import { validateVin, fixVinCheckDigit, extractVinFromFilename } from './utils/vin';
import {
  PackItem,
  DownloadResult,
  triggerDownload,
  releaseDownload,
  getImageExtension,
  formatBytes,
  packMultipleVinZipsIndividually,
  packAllVinsIntoConsolidatedZip,
} from './utils/zip';

export default function App() {
  const [items, setItems] = useState<PackItem[]>([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewItem = items.find(item => item.id === previewId);
  const previewUrls = useRef(new Set<string>());
  const [filterTab, setFilterTab] = useState<'all' | 'valid' | 'warning' | 'error'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showRules, setShowRules] = useState(false);

  // 打包进度状态
  const [isPackingAll, setIsPackingAll] = useState(false);
  const [packProgress, setPackProgress] = useState<{
    current: number;
    total: number;
    text: string;
    percentage: number;
  } | null>(null);

  // 最近生成的文件就绪状态（用于直接下载与备用链接）
  const [readyDownload, setReadyDownload] = useState<DownloadResult | null>(null);

  useEffect(() => {
    return () => { if (readyDownload) releaseDownload(readyDownload.url); };
  }, [readyDownload]);

  useEffect(() => {
    const current = new Set(items.map(item => item.previewUrl));
    for (const url of previewUrls.current) {
      if (!current.has(url)) URL.revokeObjectURL(url);
    }
    previewUrls.current = current;
  }, [items]);

  useEffect(() => () => {
    for (const url of previewUrls.current) URL.revokeObjectURL(url);
  }, []);

  // 提示信息状态
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'warning' | 'error' } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((message: string, type: 'success' | 'warning' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => {
      setToast(null);
    }, 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  // 处理文件加载
  const processFiles = useCallback((fileList: FileList | File[]) => {
    const rawFiles = Array.from(fileList);
    const validImages = rawFiles.filter(file => getImageExtension(file) !== null);

    const nonImages = rawFiles.filter((f) => !validImages.includes(f));
    if (nonImages.length > 0) {
      showToast(`已过滤 ${nonImages.length} 个非图片文件`, 'warning');
    }

    if (validImages.length === 0) {
      if (rawFiles.length > 0) {
        showToast('未检测到有效的 JPG、PNG、WebP 文件', 'error');
      }
      return;
    }

    const newItems: PackItem[] = validImages.map((file) => {
      const previewUrl = URL.createObjectURL(file);
      const initialVin = extractVinFromFilename(file.name);

      return {
        id: `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
        file,
        previewUrl,
        vin: initialVin,
      };
    });

    setItems((prev) => [...prev, ...newItems]);
    showToast(`已添加 ${newItems.length} 个文件`, 'success');
  }, [showToast]);

  // 剪贴板图片粘贴
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (!e.clipboardData) return;
      const files: File[] = [];
      for (let i = 0; i < e.clipboardData.items.length; i++) {
        const item = e.clipboardData.items[i];
        if (item.type.indexOf('image') !== -1) {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (files.length > 0) {
        processFiles(files);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [processFiles]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  const handleUpdateVin = (id: string, vin: string) => {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, vin } : item))
    );
  };

  const handleRemoveItem = (id: string) => {
    setItems(prev => prev.filter(item => item.id !== id));
    if (previewId === id) setPreviewId(null);
  };

  const handleClearAll = () => {
    if (items.length === 0) return;
    if (window.confirm(`确认清空当前全部 ${items.length} 个项目？`)) {
      setItems([]);
      setPreviewId(null);
      showToast('已清空列表', 'success');
    }
  };

  // 修正全部黄色警告项的第9位校验位
  const handleFixAllWarnings = () => {
    const fixedCount = items.filter(item => validateVin(item.vin).canFix).length;
    setItems(prev => prev.map(item => validateVin(item.vin).canFix
      ? { ...item, vin: fixVinCheckDigit(item.vin) }
      : item));
    if (fixedCount > 0) {
      showToast(`已修正 ${fixedCount} 个校验位`, 'success');
    } else {
      showToast('当前无需修正的项目', 'warning');
    }
  };

  // 加载示例数据
  const handleLoadDemoSamples = async () => {
    const goodA = fixVinCheckDigit('LFV3A25C7K1234567');
    const goodB = fixVinCheckDigit('LBV2B1002N8888888');
    const badB = goodB.slice(0, 8) + (goodB[8] === '0' ? '1' : '0') + goodB.slice(9);
    const samples = [
      { vin: goodA, label: '样本 A（校验通过）' },
      { vin: badB, label: '样本 B（校验位不符）' },
      { vin: fixVinCheckDigit('1HGCR2F83HA123456'), label: '样本 C（校验通过）' },
    ];

    const newItems: PackItem[] = [];

    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      const canvas = document.createElement('canvas');
      canvas.width = 900;
      canvas.height = 600;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#242a2c';
        ctx.fillRect(0, 0, 900, 600);

        ctx.strokeStyle = '#575f61';
        ctx.lineWidth = 4;
        ctx.strokeRect(30, 30, 840, 540);

        ctx.fillStyle = '#efeee5';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText('VEHICLE IDENTIFICATION PLATE / 车辆铭牌', 60, 90);

        ctx.font = '20px sans-serif';
        ctx.fillStyle = '#aab3b2';
        ctx.fillText(`标的说明: ${sample.label}`, 60, 160);
        ctx.fillText('出厂日期: 2024-05-18    制造代码: PASSENGER-CAR-CORP', 60, 210);

        ctx.fillStyle = '#282e30';
        ctx.fillRect(60, 260, 780, 140);
        ctx.strokeStyle = '#716247';
        ctx.strokeRect(60, 260, 780, 140);

        ctx.fillStyle = '#aab3b2';
        ctx.font = '16px sans-serif';
        ctx.fillText('VIN 码', 80, 295);

        ctx.fillStyle = '#f2d7a6';
        ctx.font = 'bold 40px "Courier New", monospace';
        ctx.fillText(sample.vin, 80, 355);

        ctx.fillStyle = '#aab3b2';
        ctx.font = '15px sans-serif';
        ctx.fillText('本地测试画布渲染图像，用于功能验收', 60, 480);
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.9)
      );
      if (!blob) continue;
      const file = new File([blob], `VIN_${sample.vin.slice(0, 8)}.jpg`, {
        type: 'image/jpeg',
      });
      const previewUrl = URL.createObjectURL(blob);

      newItems.push({
        id: `demo_${Date.now()}_${i}`,
        file,
        previewUrl,
        vin: sample.vin,
      });
    }

    if (newItems.length) {
      setItems((prev) => [...prev, ...newItems]);
      showToast(`已加载 ${newItems.length} 条测试数据`, 'success');
    } else {
      showToast('无法生成示例图片', 'error');
    }
  };

  // 统计数据 (校验通过与校验位不符均可打包，格式不合法跳过)
  const stats = useMemo(() => {
    let valid = 0;
    let warning = 0;
    let error = 0;

    items.forEach((item) => {
      const res = validateVin(item.vin);
      if (res.status === 'valid') valid++;
      else if (res.status === 'warning') warning++;
      else error++;
    });

    const packableCount = valid + warning;

    return {
      total: items.length,
      valid,
      warning,
      error,
      packableCount,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const res = validateVin(item.vin);
      if (filterTab === 'valid' && res.status !== 'valid') return false;
      if (filterTab === 'warning' && res.status !== 'warning') return false;
      if (filterTab === 'error' && res.status !== 'error') return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toUpperCase();
        const vinMatch = item.vin.toUpperCase().includes(q);
        const nameMatch = item.file.name.toUpperCase().includes(q);
        return vinMatch || nameMatch;
      }

      return true;
    });
  }, [items, filterTab, searchQuery]);

  // 批量下载独立压缩包
  const handlePackAllIndividually = async () => {
    const validItems = items.filter((item) => {
      const res = validateVin(item.vin);
      return res.status === 'valid' || res.status === 'warning';
    });

    if (validItems.length === 0) {
      showToast('无符合打包条件的项目', 'error');
      return;
    }

    try {
      setIsPackingAll(true);
      setPackProgress({
        current: 0,
        total: validItems.length,
        text: '准备批量生成压缩包...',
        percentage: 0,
      });

      const results = await packMultipleVinZipsIndividually(validItems, (cur, total, filename) => {
        setPackProgress({
          current: cur,
          total,
          text: `下载进度 [${cur}/${total}]: ${filename}`,
          percentage: Math.round((cur / total) * 100),
        });
      });

      if (results.length > 0) {
        setReadyDownload(results[results.length - 1]);
      }

      showToast(`已处理完成并触发下载 ${validItems.length} 个压缩包`, 'success');
    } catch (err) {
      console.error(err);
      showToast('批量打包处理失败', 'error');
    } finally {
      setIsPackingAll(false);
      setPackProgress(null);
    }
  };

  // 生成汇总归档文件
  const handlePackConsolidatedZip = async () => {
    const validItems = items.filter((item) => {
      const res = validateVin(item.vin);
      return res.status === 'valid' || res.status === 'warning';
    });

    if (validItems.length === 0) {
      showToast('无符合打包条件的项目', 'error');
      return;
    }

    try {
      setIsPackingAll(true);
      setPackProgress({
        current: 0,
        total: validItems.length,
        text: '初始化归档压缩文件...',
        percentage: 5,
      });

      const result = await packAllVinsIntoConsolidatedZip(
        validItems,
        `VIN_ARCHIVE_${new Date().toISOString().slice(0, 10)}.zip`,
        (pct, text) => {
          setPackProgress({
            current: Math.round((pct / 100) * validItems.length),
            total: validItems.length,
            text,
            percentage: pct,
          });
        }
      );

      setReadyDownload(result);
      showToast('已生成汇总归档包（解压直接展开所有 [VIN] 文件夹）', 'success');
    } catch (err) {
      console.error(err);
      showToast('生成归档文件失败', 'error');
    } finally {
      setIsPackingAll(false);
      setPackProgress(null);
    }
  };

  // Export the same self-contained standalone page served by Vite.
  const handleExportStandaloneHtml = async () => {
    try {
      const response = await fetch(new URL('./index_standalone.html', window.location.href));
      if (!response.ok) throw new Error('无法加载独立页面');
      const html = await response.text();
      if (!html.includes('VIN_STANDALONE_READY')) throw new Error('独立页面资源无效');
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const filename = 'index.html';
      const url = triggerDownload(blob, filename);
      setReadyDownload({ filename, blob, url, size: blob.size });
      showToast('已导出可离线使用的单文件 index.html', 'success');
    } catch (error) {
      console.error(error);
      showToast('导出独立页面失败', 'error');
    }
  };

  const itemIndices = new Map(items.map((item,index) => [item.id,index]));
  const tabs = [
    { id: 'all', label: '全部', count: stats.total },
    { id: 'valid', label: '校验通过', count: stats.valid },
    { id: 'warning', label: '校验位不符', count: stats.warning },
    { id: 'error', label: '格式不合法', count: stats.error },
  ] as const;

  return (
    <div className="shell">
      <header className="top">
        <div>
          <h1>VIN 照片归档工具</h1>
          <p className="subtitle">VIN IMAGE ARCHIVE / JPG · PNG · WEBP → ZIP</p>
        </div>
        <div className="header-actions">
          <span className="local-flag">本地处理</span>
          <button className="control" type="button" onClick={handleLoadDemoSamples}>载入示例数据</button>
          <button className="control" type="button" onClick={() => setShowRules(!showRules)} aria-pressed={showRules}>校验说明</button>
          <button className="control" type="button" onClick={handleExportStandaloneHtml}>导出独立页面</button>
          <a className="control" href={window.location.href} target="_blank" rel="noopener noreferrer">新窗口打开</a>
        </div>
      </header>

      <main className="workspace">
        <aside className="sidebar" aria-label="导入及归档设置">
          <section className="section">
            <h2><span className="section-index">01</span> 导入照片</h2>
            <div className={`upload-zone${isDragOver ? ' drag-over' : ''}`}
              onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}>
              <h3>点击或拖拽上传照片</h3>
              <p className="caption">批量选择或粘贴 · JPG、PNG、WebP</p>
              <div className="upload-buttons" onClick={e => e.stopPropagation()}>
                <button type="button" className="control primary" onClick={() => fileInputRef.current?.click()}>选择文件</button>
                <button type="button" className="control" onClick={() => cameraInputRef.current?.click()}>拍照上传</button>
              </div>
              <input ref={fileInputRef} type="file" multiple accept="image/jpeg,image/png,image/webp,image/jpg" onClick={e => e.stopPropagation()}
                onChange={e => { if (e.target.files) { processFiles(e.target.files); e.target.value = ''; } }} />
              <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onClick={e => e.stopPropagation()}
                onChange={e => { if (e.target.files) { processFiles(e.target.files); e.target.value = ''; } }} />
            </div>
          </section>
          <section className="section">
            <h2><span className="section-index">02</span> 批量归档</h2>
            <div className="archive-actions">
              <button type="button" className="control primary" disabled={!stats.packableCount || isPackingAll} onClick={handlePackAllIndividually}
                title="为每个有效项目生成独立压缩包">打包全部有效项 ({stats.packableCount})</button>
              <button type="button" className="control" disabled={!stats.packableCount || isPackingAll} onClick={handlePackConsolidatedZip}
                title="将所有有效图片按 VIN 分目录整合为一个 ZIP">生成汇总归档包</button>
              <button type="button" className="control warning-control" disabled={!stats.warning || isPackingAll} onClick={handleFixAllWarnings}>修正全部校验位 ({stats.warning})</button>
              <button type="button" className="control danger-control" disabled={!stats.total || isPackingAll} onClick={handleClearAll}>清空列表</button>
            </div>
            <p className="caption archive-note">照片按 VIN 命名、分目录。校验位不符仍可打包；格式错误不参与归档。</p>
          </section>
          <details className="rules" open={showRules} onToggle={e => setShowRules(e.currentTarget.open)}>
            <summary>ISO 3779 / SAE 校验说明</summary>
            <dl className="rules-list">
              <div><dt className="status-valid">校验通过</dt><dd>17 位格式合法，且第 9 位匹配加权模 11 校验结果。</dd></div>
              <div><dt className="status-warning">校验位不符</dt><dd>格式合法，但校验位不匹配。可手动核对修正或仍然打包。</dd></div>
              <div><dt className="status-error">格式不合法</dt><dd>位数不符，或含 I、O、Q 及其他非法字符。</dd></div>
            </dl>
            <p>部分地区不强制使用该校验算法；校验位不能证明车辆身份。</p>
          </details>
        </aside>

        <section className="registry" aria-label="照片列表">
          <div className="registry-header"><h2>照片清单</h2><small>{filteredItems.length} / {stats.total} 项 · {formatBytes(items.reduce((sum, item) => sum + item.file.size, 0))}</small></div>
          <div className="filter-bar">
            <div className="statsbar" aria-label="按校验状态筛选">
              {tabs.map(tab => <button key={tab.id} type="button" className={`control status-${tab.id}`} aria-pressed={filterTab === tab.id}
                onClick={() => setFilterTab(tab.id)}>{tab.label} ({tab.count})</button>)}
            </div>
            <input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="搜索 VIN 或文件名..." aria-label="搜索 VIN 或文件名" />
          </div>
          {packProgress && (
            <div className="progress" role="status">
              <div className="row"><span>{packProgress.text}</span><span className="mono">{packProgress.current} / {packProgress.total} ({packProgress.percentage}%)</span></div>
              <progress value={packProgress.percentage} max={100} aria-label="归档进度" />
            </div>
          )}
          {filteredItems.length > 0 && <div className="column-head" aria-hidden="true"><span>照片 · 点击检视</span><span>文件与 VIN</span><span>校验 / 操作</span></div>}
          <div className="cards-grid">
            {items.length === 0 ? (
              <div className="empty-state"><h3>暂无照片</h3><p className="caption">从导入区选择照片，或载入三张示例验证归档流程。</p>
                <button type="button" className="control" onClick={handleLoadDemoSamples}>载入示例数据</button></div>
            ) : filteredItems.length === 0 ? (
              <div className="empty-state"><h3>无符合筛选条件的项目</h3><button type="button" className="control" onClick={() => { setFilterTab('all'); setSearchQuery(''); }}>清除筛选</button></div>
            ) : filteredItems.map(item => (
              <VinCard key={item.id} item={item} index={itemIndices.get(item.id) ?? 0}
                onUpdateVin={handleUpdateVin} onRemove={handleRemoveItem}
                onPreview={i => setPreviewId(i.id)} onToast={showToast} onDownloadReady={setReadyDownload} />
            ))}
          </div>
        </section>
      </main>
      <footer><span>VIN IMAGE ARCHIVE · ISO 3779</span><span>照片不会上传 · ZIP 在浏览器中生成</span></footer>

      <ImageModal key={previewItem?.id ?? 'none'} isOpen={Boolean(previewItem)}
        onClose={() => setPreviewId(null)} imageUrl={previewItem?.previewUrl || ''}
        title={previewItem?.file.name || ''} vin={previewItem?.vin || ''} />

      {readyDownload && (
        <aside aria-label="下载文件浮层" className="download-dock">
          <div className="dock-heading"><strong>文件已生成</strong><button type="button" className="mini-control" onClick={() => setReadyDownload(null)}>关闭</button></div>
          <div className="dock-filename">{readyDownload.filename}</div>
          <p className="caption">文件大小: {formatBytes(readyDownload.size)}</p>
          <div className="row">
            <a href={readyDownload.url} download={readyDownload.filename} className="control primary">点击保存文件</a>
            <a href={readyDownload.url} target="_blank" rel="noopener noreferrer" className="control">新窗口</a>
          </div>
        </aside>
      )}
      {toast && <div role="status" className={`toast show ${toast.type}`}>{toast.message}</div>}
    </div>
  );
}
