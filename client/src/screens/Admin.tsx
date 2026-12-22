import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { CATEGORIES, LANGS, MODES, type Category, type Lang, type Mode } from '../../../shared/protocol.ts';
import { MODE_ICON } from '../components/forms.tsx';
import { Confirm, Sheet, TopBar } from '../components/ui.tsx';
import { LANG_NAMES, useT } from '../lib/i18n.ts';
import { API } from '../lib/net.ts';
import { go } from '../lib/router.ts';

interface Row { id: string; groupKey: string; text: string; language: Lang; category: Category; difficulty: number; modes: Mode[]; isActive: boolean }
/** One question with its translations side by side */
interface Group { key: string; category: Category; difficulty: number; modes: Mode[]; isActive: boolean; rows: Partial<Record<Lang, Row>> }
type Draft = Omit<Group, 'rows'> & { texts: Record<Lang, string>; rows: Group['rows'] };

const TOKEN = 'wao:admin';
const token = { get: () => { try { return sessionStorage.getItem(TOKEN) ?? ''; } catch { return ''; } }, set: (v: string) => { try { sessionStorage.setItem(TOKEN, v); } catch { /* private mode */ } } };

class ApiError extends Error { constructor(readonly status: number, readonly code: string) { super(code); } }
async function api<R>(path: string, method = 'GET', body?: unknown): Promise<R> {
  const r = await fetch(`${API}/api/admin${path}`, {
    method, headers: { authorization: `Bearer ${token.get()}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = r.status === 204 ? null : await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, (data as { error?: string }).error ?? '');
  return data as R;
}

export default function Admin() {
  const [inside, setInside] = useState(!!token.get());
  return inside ? <Library onLogout={() => { token.set(''); setInside(false); }} /> : <Login onDone={() => setInside(true)} />;
}

function Login({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      token.set((await api<{ token: string }>('/login', 'POST', { password })).token);
      onDone();
    } catch (x) {
      const status = (x as ApiError).status;
      setError(t(status === 503 ? 'a_off' : status === 429 ? 'e_RATE_LIMITED' : status === 401 ? 'a_wrong' : 'e_SERVER_BUSY'));
    }
  };
  return (
    <main className="screen">
      <TopBar title={t('a_title')} onBack={() => go('/')} />
      <form className="grid gap-4" onSubmit={submit}>
        <label htmlFor="pw" className="text-lg font-bold">{t('a_pass')}</label>
        <input id="pw" type="password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        {error && <p role="alert" className="rounded-2xl bg-coral px-4 py-3 font-bold text-navy">{error}</p>}
        <button className="btn" disabled={!password}>{t('a_login')}</button>
      </form>
    </main>
  );
}

const PAGE = 40;

function Library({ onLogout }: { onLogout: () => void }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const [language, setLanguage] = useState<Lang | 'missing' | ''>('');
  const [active, setActive] = useState<'' | 'on' | 'off'>('');
  const [limit, setLimit] = useState(PAGE);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api<{ items: Row[]; persistent: boolean }>('/questions');
      setRows(d.items);
      setPersistent(d.persistent);
      setError('');
    } catch (x) {
      if ((x as ApiError).status === 401) onLogout();
      else setError(t('e_SERVER_BUSY'));
    }
  }, [onLogout, t]);
  useEffect(() => { void load(); }, []);

  const groups = useMemo(() => {
    const map = new Map<string, Group>();
    for (const r of rows ?? []) {
      const g = map.get(r.groupKey) ?? { key: r.groupKey, category: r.category, difficulty: r.difficulty, modes: r.modes, isActive: false, rows: {} };
      g.rows[r.language] = r;
      g.isActive ||= r.isActive;
      map.set(r.groupKey, g);
    }
    return [...map.values()];
  }, [rows]);
  const found = useMemo(() => {
    const s = search.trim().toLowerCase();
    return groups.filter((g) =>
      (!category || g.category === category)
      && (!language || (language === 'missing' ? LANGS.some((l) => !g.rows[l]) : !!g.rows[language]))
      && (!active || g.isActive === (active === 'on'))
      && (!s || Object.values(g.rows).some((r) => r.text.toLowerCase().includes(s))));
  }, [groups, search, category, language, active]);
  useEffect(() => setLimit(PAGE), [search, category, language, active]);

  const toggle = async (g: Group) => {
    try {
      const updated = await Promise.all(Object.values(g.rows).map((r) => api<Row>(`/questions/${r.id}`, 'PATCH', { isActive: !g.isActive })));
      setRows((old) => old!.map((r) => updated.find((u) => u.id === r.id) ?? r));
    } catch { setError(t('e_SERVER_BUSY')); void load(); }
  };
  const edit = (g?: Group) => setDraft({
    key: g?.key ?? '', category: g?.category ?? 'everyday', difficulty: g?.difficulty ?? 1, modes: g?.modes ?? [], isActive: g?.isActive ?? true,
    rows: g?.rows ?? {}, texts: { ky: g?.rows.ky?.text ?? '', ru: g?.rows.ru?.text ?? '', en: g?.rows.en?.text ?? '' },
  });
  const shownLangs = language && language !== 'missing' ? [language] : LANGS;

  return (
    <main className="screen !max-w-5xl">
      <TopBar title={t('a_title')} onBack={() => go('/')} right={<button className="btn btn-violet btn-sm" onClick={onLogout}>{t('a_logout')}</button>} />
      {!persistent && <p className="mb-3 rounded-2xl bg-coral px-4 py-3 font-semibold text-navy">{t('a_memory')}</p>}
      {error && <p role="alert" className="mb-3 rounded-2xl bg-coral px-4 py-3 font-semibold text-navy">{error}</p>}
      <div className="mb-3 flex gap-3">
        <button className="btn btn-sm flex-1" onClick={() => edit()}>{t('a_add')}</button>
        <button className="btn btn-cyan btn-sm" onClick={() => setImporting(true)}>{t('a_import')}</button>
      </div>
      <div className="mb-3 grid gap-2 md:grid-cols-4">
        <input type="search" className="field" placeholder={t('a_search')} aria-label={t('a_search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="field" aria-label={t('a_category')} value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          <option value="">{t('a_all_cat')}</option>{CATEGORIES.map((c) => <option key={c} value={c}>{t(`c_${c}`)}</option>)}
        </select>
        <select className="field" aria-label={t('language')} value={language} onChange={(e) => setLanguage(e.target.value as Lang)}>
          <option value="">{t('a_all_lang')}</option>{LANGS.map((l) => <option key={l} value={l}>{LANG_NAMES[l]}</option>)}<option value="missing">{t('a_missing')}</option>
        </select>
        <select className="field" aria-label={t('a_active')} value={active} onChange={(e) => setActive(e.target.value as 'on')}>
          <option value="">{t('a_all')}</option><option value="on">{t('a_active')}</option><option value="off">{t('a_inactive')}</option>
        </select>
      </div>
      <p className="mb-2 font-bold">{rows ? t('a_count', { n: found.length }) : t('loading')}</p>
      {rows && !found.length && <p className="panel text-lg">{t('a_none')}</p>}
      <ul className="grid gap-2">
        {found.slice(0, limit).map((g) => (
          <li key={g.key} className={`rounded-2xl bg-navy/45 p-3.5 md:flex md:items-center md:gap-4 ${g.isActive ? '' : 'opacity-65'}`}>
            <div className="min-w-0 flex-1">
              {shownLangs.map((l) => (
                <p key={l} className="flex gap-2 leading-snug"><span className="w-7 flex-none font-bold uppercase text-cyan">{l}</span><span className={g.rows[l] ? '' : 'italic text-white/70'}>{g.rows[l]?.text ?? t('a_no_text')}</span></p>
              ))}
              <p className="mt-1.5 text-white/80">{t(`c_${g.category}`)}, {t('a_difficulty').toLowerCase()} {g.difficulty}{g.modes.length ? `, ${g.modes.map((m) => t(`mode_${m}`)).join(', ')}` : ''}</p>
            </div>
            <div className="mt-2.5 flex gap-2 md:mt-0">
              <button className="chip" onClick={() => edit(g)}>{t('a_edit')}</button>
              <button className="chip" role="switch" aria-checked={g.isActive} onClick={() => void toggle(g)}>{t(g.isActive ? 'a_active' : 'a_inactive')}</button>
            </div>
          </li>
        ))}
      </ul>
      {found.length > limit && <button className="btn btn-violet my-4" onClick={() => setLimit(limit + PAGE)}>{t('a_more')}</button>}
      {draft && <Editor draft={draft} setDraft={setDraft} onDone={() => { setDraft(null); void load(); }} />}
      <Importer open={importing} onClose={() => setImporting(false)} onDone={load} />
    </main>
  );
}

function Editor({ draft: d, setDraft, onDone }: { draft: Draft; setDraft: (d: Draft | null) => void; onDone: () => void }) {
  const t = useT();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const set = (p: Partial<Draft>) => setDraft({ ...d, ...p });

  const save = async () => {
    const texts = LANGS.map((l) => [l, d.texts[l].trim()] as const);
    if (!texts.some(([, x]) => x)) return setError(t('a_need_text'));
    if (texts.some(([, x]) => x && (x.length < 5 || x.length > 240))) return setError(t('a_failed'));
    setBusy(true);
    const common = { category: d.category, difficulty: d.difficulty, modes: d.modes, isActive: d.isActive };
    try {
      let groupKey = d.key || undefined;
      for (const [language, text] of texts) {
        const row = d.rows[language];
        if (row && !text) await api(`/questions/${row.id}`, 'DELETE');
        else if (row) await api(`/questions/${row.id}`, 'PATCH', { ...common, text });
        else if (text) groupKey = (await api<Row>('/questions', 'POST', { ...common, text, language, groupKey })).groupKey;
      }
      onDone();
    } catch { setError(t('a_failed')); } finally { setBusy(false); }
  };
  const remove = async () => {
    try {
      for (const r of Object.values(d.rows)) await api(`/questions/${r.id}`, 'DELETE');
      onDone();
    } catch { setDeleting(false); setError(t('e_SERVER_BUSY')); }
  };
  return (
    <>
      <Sheet open={!deleting} onClose={() => setDraft(null)} title={t(d.key ? 'a_edit' : 'a_add')}>
        <div className="grid gap-4">
          {LANGS.map((l) => (
            <label key={l} className="block"><span className="mb-1 block font-bold">{LANG_NAMES[l]}</span>
              <textarea className="field" rows={2} maxLength={240} value={d.texts[l]} onChange={(e) => set({ texts: { ...d.texts, [l]: e.target.value } })} /></label>
          ))}
          <label className="block"><span className="mb-1 block font-bold">{t('a_category')}</span>
            <select className="field" value={d.category} onChange={(e) => set({ category: e.target.value as Category })}>{CATEGORIES.map((c) => <option key={c} value={c}>{t(`c_${c}`)}</option>)}</select></label>
          <div><p className="mb-1 font-bold">{t('a_difficulty')}</p>
            <div className="flex gap-2">{[1, 2, 3].map((n) => <button key={n} className="chip flex-1" aria-pressed={d.difficulty === n} onClick={() => set({ difficulty: n })}>{n}</button>)}</div></div>
          <div><p className="font-bold">{t('a_modes')}</p><p className="mb-2 text-white/85">{t('a_modes_hint')}</p>
            <div className="flex flex-wrap gap-2">{MODES.map((m) => (
              <button key={m} className="chip" aria-pressed={d.modes.includes(m)} onClick={() => set({ modes: d.modes.includes(m) ? d.modes.filter((x) => x !== m) : [...d.modes, m] })}>{MODE_ICON[m]} {t(`mode_${m}`)}</button>
            ))}</div></div>
          <button className="chip text-left" role="switch" aria-checked={d.isActive} onClick={() => set({ isActive: !d.isActive })}>{t(d.isActive ? 'a_active' : 'a_inactive')}</button>
          {error && <p role="alert" className="rounded-2xl bg-coral px-4 py-3 font-bold text-navy">{error}</p>}
          <button className="btn" disabled={busy} onClick={() => void save()}>{t('save')}</button>
          {d.key && <button className="btn btn-coral" onClick={() => setDeleting(true)}>{t('a_delete')}</button>}
        </div>
      </Sheet>
      <Confirm open={deleting} title={t('a_delete')} text={t('a_delete_q')} yes={t('a_delete')} no={t('cancel')} onNo={() => setDeleting(false)} onYes={() => void remove()} />
    </>
  );
}

/** Small CSV reader: quotes, doubled quotes, commas or semicolons. */
function parseCsv(src: string): string[][] {
  const sep = (src.split('\n')[0] ?? '').includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
export function parseImport(src: string): unknown[] {
  const text = src.replace(/^\uFEFF/, '').trim();
  if (text.startsWith('[')) return JSON.parse(text) as unknown[];
  const [head, ...body] = parseCsv(text);
  const cols = head!.map((h) => h.trim());
  if (!cols.includes('text') || !cols.includes('language')) throw new Error('columns');
  return body.map((r) => {
    const o: Record<string, unknown> = {};
    cols.forEach((c, i) => { if (r[i]?.trim()) o[c] = c === 'difficulty' ? Number(r[i]) : r[i]!.trim(); });
    return o;
  });
}

function Importer({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const t = useT();
  const [src, setSrc] = useState('');
  const [message, setMessage] = useState('');
  const run = async () => {
    let items: unknown[];
    try { items = parseImport(src); } catch { return setMessage(t('a_bad_file')); }
    try {
      const total = { added: 0, duplicates: 0, invalid: [] as number[] };
      for (let i = 0; i < items.length; i += 1000) {
        const r = await api<{ added: number; duplicates: number; invalid: number[] }>('/import', 'POST', { items: items.slice(i, i + 1000) });
        total.added += r.added; total.duplicates += r.duplicates; total.invalid.push(...r.invalid.map((n) => n + i));
      }
      setMessage(t('a_import_done', { a: total.added, d: total.duplicates, i: total.invalid.length ? total.invalid.slice(0, 20).join(', ') : 0 }));
      await onDone();
    } catch { setMessage(t('a_bad_file')); }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t('a_import')}>
      <div className="grid gap-4">
        <p>{t('a_import_hint')}</p>
        <label className="chip cursor-pointer text-center">{t('a_import_file')}
          <input type="file" accept=".csv,.json,text/csv,application/json" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setSrc(await f.text()); e.target.value = ''; }} /></label>
        <textarea className="field font-mono !text-sm" rows={8} value={src} onChange={(e) => setSrc(e.target.value)} aria-label={t('a_import')}
          placeholder={'language,category,difficulty,text\nky,food,1,"Эмне үчүн нан төгөрөк?"'} />
        {message && <p role="status" className="rounded-2xl bg-white px-4 py-3 font-bold text-navy">{message}</p>}
        <button className="btn" disabled={!src.trim()} onClick={() => void run()}>{t('a_import_run')}</button>
      </div>
    </Sheet>
  );
}
