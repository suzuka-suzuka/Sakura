import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { readAuthToken } from '../utils/authStorage';
import Icon from './Icon';

const languageNames = new Map([['zh', '中配'], ['ja', '日配'], ['en', '英配'], ['ko', '韩配']]);
const languageName = (code) => languageNames.get(code) || code;

export default function TTSVoiceField({ value, onChange, models, placeholder, endpoint }) {
    const [open, setOpen] = useState(false);

    return (
        <div className="input-with-action voice-field">
            <input
                className="field-input" aria-label="音色 ID" placeholder={placeholder}
                value={value ?? ''} onChange={event => onChange(event.target.value)}
            />
            <button
                type="button" className="btn btn-secondary" disabled={!models.length}
                title={models.length ? '从语音模型的供应商获取音色' : '请先选择语音模型'}
                onClick={() => setOpen(true)}
            >
                <Icon name="mic" size={15} />选音色
            </button>
            {open && (
                <VoicePicker
                    models={models} endpoint={endpoint} value={value}
                    onClose={() => setOpen(false)}
                    onSelect={id => { onChange(id); setOpen(false); }}
                />
            )}
        </div>
    );
}

function VoicePicker({ models, endpoint, value, onClose, onSelect }) {
    const dialog = useRef(null);
    const [model, setModel] = useState(models[0]);
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        const element = dialog.current;
        element.showModal();
        return () => element.close();
    }, []);

    return createPortal(
        <dialog
            ref={dialog} className="modal-card voice-picker" aria-label="选择音色"
            onCancel={onClose}
            onKeyDown={event => {
                if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                onClose();
            }}
            onClick={event => { if (event.target === event.currentTarget) onClose(); }}
        >
            <header className="modal-header">
                <span className="modal-title">选择音色</span>
                <button type="button" className="icon-btn" aria-label="关闭音色选单" onClick={onClose}>
                    <Icon name="x" size={18} />
                </button>
            </header>
            <div className="voice-source">
                <span>语音模型</span>
                {models.length > 1 ? (
                    <select className="field-input" aria-label="音色来源模型" value={model} onChange={e => setModel(e.target.value)}>
                        {models.map(name => <option key={name} value={name}>{name}</option>)}
                    </select>
                ) : <strong title={model}>{model}</strong>}
                <button type="button" className="icon-btn" title="刷新音色" aria-label="刷新音色" onClick={() => setRevision(n => n + 1)}>
                    <Icon name="refresh" size={16} />
                </button>
            </div>
            <VoiceList key={JSON.stringify([endpoint, model, revision])} endpoint={endpoint} model={model} value={value} onSelect={onSelect} />
        </dialog>,
        document.body
    );
}

function VoiceList({ endpoint, model, value, onSelect }) {
    const results = useRef(null);
    const [voices, setVoices] = useState(null);
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');
    const [group, setGroup] = useState('');
    const [language, setLanguage] = useState('');

    useEffect(() => {
        if (results.current) results.current.scrollTop = 0;
    }, [query, group, language]);

    useEffect(() => {
        const controller = new AbortController();
        const url = new URL(endpoint, window.location.origin);
        url.searchParams.set('model', model);
        async function load() {
            try {
                const response = await fetch(url, {
                    headers: { Authorization: `Bearer ${readAuthToken({ touch: true })}` },
                    signal: controller.signal,
                });
                const payload = await response.json();
                if (!response.ok || !payload.success) {
                    setError(payload.error || '获取音色失败，可手动填写音色 ID。');
                    return;
                }
                setVoices(payload.data.voices);
            } catch {
                if (!controller.signal.aborted) setError('无法获取音色，请刷新重试或手动填写音色 ID。');
            }
        }
        const timer = window.setTimeout(load, 0);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [endpoint, model]);

    const groups = useMemo(() => [...new Set(voices?.map(v => v.group).filter(Boolean))], [voices]);
    const languages = useMemo(() => [...new Set(voices?.map(v => v.language).filter(Boolean))], [voices]);
    if (error) return <div className="voice-status field-note--warn" role="alert">{error}</div>;
    if (!voices) return <div className="voice-status" role="status">正在获取音色…</div>;

    const term = query.trim().toLowerCase();
    const matches = voices.filter(v => (!group || v.group === group)
        && (!language || v.language === language)
        && (!term || [v.name, v.id, ...v.aliases, v.description, v.group].some(s => s.toLowerCase().includes(term))));
    const selected = matches.findIndex(v => v.id === value);
    if (selected > 0) matches.unshift(...matches.splice(selected, 1));

    return (
        <>
            <div className="voice-filters">
                <input
                    className="field-input" type="search" aria-label="搜索音色" placeholder="搜索角色名、别名或音色 ID"
                    value={query} onChange={event => setQuery(event.target.value)}
                    onKeyDown={event => {
                        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                        event.preventDefault();
                        if (matches.length === 1) onSelect(matches[0].id);
                    }}
                />
                {groups.length > 0 && (
                    <select className="field-input" aria-label="音色分组" value={group} onChange={e => setGroup(e.target.value)}>
                        <option value="">全部分组</option>
                        {groups.map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                )}
                {languages.length > 0 && (
                    <select className="field-input" aria-label="配音语言" value={language} onChange={e => setLanguage(e.target.value)}>
                        <option value="">全部语言</option>
                        {languages.map(lang => <option key={lang} value={lang}>{languageName(lang)}</option>)}
                    </select>
                )}
                <span className="voice-count" role="status">
                    {matches.length === voices.length ? '共' : matches.length + ' /'} {voices.length} 个音色
                </span>
            </div>
            <div ref={results} className="modal-body voice-results">
                {!matches.length && <div className="voice-status">没有找到音色，试试其他名称或筛选条件。</div>}
                {matches.map(v => (
                    <button
                        type="button" className="voice-option" key={v.id} title={v.description}
                        aria-pressed={v.id === value} onClick={() => onSelect(v.id)}
                    >
                        <span className="voice-name">
                            <strong>{v.name}</strong>
                            {v.name !== v.id && <small>{v.id}</small>}
                        </span>
                        {v.group && <span>{v.group}</span>}
                        {v.language && <span className="chip">{languageName(v.language)}</span>}
                        {v.id === value && <Icon name="check" size={16} />}
                    </button>
                ))}
            </div>
        </>
    );
}
