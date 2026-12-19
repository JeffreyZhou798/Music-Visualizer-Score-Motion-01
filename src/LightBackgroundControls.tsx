import {useRef, useState} from 'react';
import {Slider} from './MotionControls';
import {BackgroundInfoButton} from './BackgroundInfoButton';
import {UiFeedback} from './UiFeedback';
import {RemoveButton} from './RemoveButton';
import type {ViewSettings} from './types';

type Background = ViewSettings['lightBackgroundImage'];

async function backgroundStore() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('score-motion-background', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function storedBackground(write: boolean, image?: Background): Promise<Background> {
  const db = await backgroundStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('images', write ? 'readwrite' : 'readonly');
    const store = tx.objectStore('images');
    const request = write ? image ? store.put(image, 'last') : store.delete('last') : store.get('last');
    tx.oncomplete = () => { db.close(); resolve(write ? image : request.result); };
    tx.onabort = tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
export const loadLastBackground = () => storedBackground(false);
export const saveLastBackground = (image: Background) => storedBackground(true, image);

export function LightBackgroundControls({image, dim, disabled, onChange, onDimChange}: {
  image: Background; dim: number; disabled: boolean;
  onChange: (image: Background) => void; onDimChange: (value: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const importImage = async (file: File) => {
    setBusy(true); setError('');
    let url = '';
    try {
      if (!/\.(jpe?g|png|webp)$/i.test(file.name)) throw new Error('请选择 JPG、PNG 或 WebP 图片。');
      if (file.size > 40 * 1024 * 1024) throw new Error('图片请小于 40 MB。');
      url = URL.createObjectURL(file);
      const decoded = new Image(); decoded.src = url;
      await decoded.decode();
      const scale = Math.min(1, 3840 / Math.max(decoded.width, decoded.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(decoded.width * scale));
      canvas.height = Math.max(1, Math.round(decoded.height * scale));
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#17111f'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(decoded, 0, 0, canvas.width, canvas.height);
      onChange({dataUrl: canvas.toDataURL('image/jpeg', .92), name: file.name});
    } catch (cause) { setError(cause instanceof Error ? cause.message : '图片读取失败，请换一张。'); }
    finally { if (url) URL.revokeObjectURL(url); setBusy(false); }
  };
  return <div className="light-background-controls">
    <div className="background-heading"><span className="control-caption">背景图片</span>
      <BackgroundInfoButton />
    </div>
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" hidden disabled={disabled || busy}
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void importImage(file); }} />
    <div className="background-image-slot">
      <button type="button" className="background-image-drop" disabled={disabled || busy} aria-busy={busy}
        aria-label={image ? '更换背景图片' : '上传背景图片'} title={image ? `更换背景图片：${image.name}` : '选择 JPG、PNG 或 WebP 背景图片'} onClick={() => input.current?.click()}>
        {image ? <img src={image.dataUrl} alt="当前背景图片" /> : <svg className="background-image-placeholder" width="34" height="34" viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
          <rect x="4" y="5" width="24" height="22" rx="3" /><circle cx="11" cy="12" r="2.5" /><path d="m5 24 8-8 5 5 4-4 5 5" />
        </svg>}
        <span className="background-image-add" aria-hidden="true">{busy ? <UiFeedback state="busy" /> : <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M8 3v10M3 8h10" /></svg>}</span>
      </button>
      {image && <RemoveButton className="background-image-remove" disabled={disabled || busy} label="移除背景图片" onClick={() => {onChange(undefined); setError('');}} />}
    </div>
    {image && <Slider label="背景压暗" value={dim} min={0} max={100} step={1} display={`${dim}%`} disabled={disabled || busy} onChange={onDimChange} />}
    {error && <p role="alert">{error}</p>}
  </div>;
}
