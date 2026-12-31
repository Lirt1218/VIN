import React, { useState } from 'react';

interface ImageModalProps {
  isOpen: boolean;
  onClose: () => void;
  imageUrl: string;
  title: string;
  vin: string;
}

export const ImageModal: React.FC<ImageModalProps> = ({
  isOpen,
  onClose,
  imageUrl,
  title,
  vin,
}) => {
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);

  if (!isOpen) return null;

  const handleZoomIn = () => setScale((s) => Math.min(s + 0.3, 3));
  const handleZoomOut = () => setScale((s) => Math.max(s - 0.3, 0.5));
  const handleRotate = () => setRotation((r) => (r + 90) % 360);
  const handleReset = () => {
    setScale(1);
    setRotation(0);
  };

  return (
    <div className="modal show" role="dialog" aria-modal="true" aria-label="照片检视" onClick={onClose}>
      <div className="modal-top" onClick={e => e.stopPropagation()}>
        <span className="caption mono" title={vin || title}>{vin || title}</span>
        <div className="row">
          <button type="button" className="control" onClick={handleZoomIn}>放大</button>
          <button type="button" className="control" onClick={handleZoomOut}>缩小</button>
          <button type="button" className="control" onClick={handleRotate}>旋转</button>
          <button type="button" className="control" onClick={handleReset}>还原</button>
          <button type="button" className="control" onClick={onClose}>关闭</button>
        </div>
      </div>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <img src={imageUrl} alt={title} style={{transform: `scale(${scale}) rotate(${rotation}deg)`}} onDoubleClick={handleZoomIn} />
      </div>
      <p className="caption">双击图片或使用按键检视 · 点击空白关闭</p>
    </div>
  );
};
