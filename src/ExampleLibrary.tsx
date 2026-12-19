import {useEffect, useId, useRef, useState} from 'react';
import {deleteExample, listExamples, saveExample} from './exampleStorage';
import type {ExampleSnapshot, SavedExample} from './exampleStorage';

type Props = {
  current: ExampleSnapshot | null;
  disabled: boolean;
  onLoad: (snapshot: ExampleSnapshot) => void;
  onImport: (file: File) => Promise<ExampleSnapshot>;
};

export function ExampleLibrary({current, disabled, onLoad, onImport}: Props) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<SavedExample[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    let active = true;
    listExamples().then(result => { if (active) setEntries(result); })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : '无法读取示例库。'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !host.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const store = async (source: ExampleSnapshot | File) => {
    if (busy || disabled) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const snapshot = source instanceof File ? await onImport(source) : source;
      const saved = await saveExample(snapshot);
      setEntries(previous => [saved, ...previous]);
      setNotice('已保存到示例库');
      if (source instanceof File) { onLoad(snapshot); setOpen(false); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，请重试。');
    } finally { setBusy(false); }
  };

  const remove = async (id: string) => {
    if (busy || disabled) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await deleteExample(id);
      setEntries(previous => previous.filter(entry => entry.id !== id));
      setNotice('已移除示例');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '移除失败，请重试。');
    } finally { setBusy(false); }
  };

  return (
    <div className="example-menu" ref={host}>
      <button type="button" className="example-trigger" ref={trigger} disabled={disabled}
        aria-expanded={open} aria-controls={id} aria-haspopup="dialog" onClick={() => setOpen(value => !value)}>
        <span>示例库</span>
        {entries.length > 0 && <span className="example-count">{entries.length}</span>}
        <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" aria-hidden="true"><path d="m3 4 3 3 3-3" /></svg>
      </button>
      {open && (
        <section className="example-popover" role="dialog" aria-labelledby={`${id}-title`} id={id}>
          <div className="example-popover-header">
            <h2 id={`${id}-title`}>我的示例</h2>
            <button type="button" className="example-close" ref={closeButton} aria-label="关闭示例库" onClick={() => { setOpen(false); trigger.current?.focus(); }}>×</button>
          </div>
          {entries.length ? (
            <ul className="example-list">
              {entries.map(entry => (
                <li key={entry.id}>
                  <button type="button" className="example-load" disabled={busy || disabled} onClick={() => { onLoad(entry); setOpen(false); }}>
                    <strong>{entry.project.title}</strong>
                    <small>{entry.project.pageCount || 1} 页谱面 · {entry.audioFile ? '含演奏音频' : '音符演奏'}</small>
                  </button>
                  <button type="button" className="example-remove" disabled={busy || disabled} aria-label={`移除示例：${entry.project.title}`} onClick={() => void remove(entry.id)}>×</button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="example-empty">
              <span className="example-empty-mark" aria-hidden="true">＋</span>
              <p>{busy ? '正在读取示例…' : '示例库暂时为空'}</p>
              <small>导入工程，或将当前作品保存到这里。</small>
            </div>
          )}
          <div className="example-actions">
            <label className={`example-import ${busy || disabled ? 'is-disabled' : ''}`}>
              导入示例
              <input type="file" accept=".json,application/json" aria-label="导入示例工程 JSON" disabled={busy || disabled}
                onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void store(file); }} />
            </label>
            <button type="button" disabled={!current || busy || disabled} onClick={() => { if (current) void store(current); }}>保存当前为示例</button>
          </div>
          {error && <p className="example-error" role="alert">{error}</p>}
          <p className="example-notice" role="status">{notice || '保存在当前浏览器。'}</p>
        </section>
      )}
    </div>
  );
}
