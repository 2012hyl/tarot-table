import { useCallback, useEffect, useRef, useState } from 'react';

interface Totals {
  visitors: number;
  visits: number;
  todayVisitors: number;
  todayVisits: number;
  questions: number;
  suggestions: number;
}

interface DayRow {
  date: string;
  visitors: number;
  visits: number;
}

interface DeviceRow {
  device: string;
  browser: string;
  n: number;
  v: number;
}

interface GeoRow {
  name: string;
  visitors: number;
  visits: number;
}

interface EventRow {
  event: string;
  n: number;
  v: number;
}

interface VisitRow {
  ts: number;
  fp: string;
  event: string;
  path: string | null;
  device: string | null;
  browser: string | null;
  screen: string | null;
  tz: string | null;
  lang: string | null;
  gpu: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
}

interface Stats {
  totals: Totals;
  days: DayRow[];
  hours: number[];
  devices: DeviceRow[];
  countries: GeoRow[];
  regions: GeoRow[];
  cities: GeoRow[];
  events: EventRow[];
  recent: VisitRow[];
}

interface QuestionRow {
  ts: number;
  question: string;
  fp: string | null;
  forwhom: string | null;
}

interface SuggestionRow {
  ts: number;
  text: string;
  fp: string | null;
}

type Tab = 'overview' | 'visitors' | 'questions' | 'suggestions';

const KEY_STORE = 'tarot_admin_key';
const TAB_LABEL: Record<Tab, string> = {
  overview: '概览',
  visitors: '访客',
  questions: '问题',
  suggestions: '建议',
};

function when(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function shortFp(fp: string | null | undefined): string {
  if (!fp) return '—';
  return fp.length > 8 ? `${fp.slice(0, 6)}…${fp.slice(-2)}` : fp;
}

function place(country: string | null, region: string | null, city: string | null): string {
  return [country, region, city].filter(Boolean).join(' · ') || '未知';
}

export function Admin(): JSX.Element {
  const [key, setKey] = useState(() => {
    try {
      return sessionStorage.getItem(KEY_STORE) ?? '';
    } catch {
      return '';
    }
  });
  const [draft, setDraft] = useState(key);
  const [authed, setAuthed] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [stats, setStats] = useState<Stats | null>(null);
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionRow[]>([]);
  const tabRef = useRef<Tab>('overview');
  tabRef.current = tab;

  const fetchWithKey = useCallback(async (action: string): Promise<unknown> => {
    const res = await fetch(`/api/admin?action=${action}`, {
      headers: { 'x-admin-key': key },
      credentials: 'same-origin',
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.status === 401) {
      setAuthed(false);
      setError('口令不对。');
      try {
        sessionStorage.removeItem(KEY_STORE);
      } catch {
        /* 忽略 */
      }
      return null;
    }
    if (!res.ok || !data || data.ok !== true) {
      setError(String(data?.error ?? `请求失败（HTTP ${res.status}）`));
      return null;
    }
    return data;
  }, [key]);

  const loadAll = useCallback(async () => {
    if (!key) return;
    setLoading(true);
    setError('');
    try {
      const s = (await fetchWithKey('stats')) as Stats | null;
      if (s) {
        setStats(s);
        setAuthed(true);
        try {
          sessionStorage.setItem(KEY_STORE, key);
        } catch {
          /* 忽略 */
        }
      }
      const q = (await fetchWithKey('questions')) as { questions?: QuestionRow[] } | null;
      if (q) setQuestions(q.questions ?? []);
      const g = (await fetchWithKey('suggestions')) as { suggestions?: SuggestionRow[] } | null;
      if (g) setSuggestions(g.suggestions ?? []);
    } finally {
      setLoading(false);
    }
  }, [key, fetchWithKey]);

  useEffect(() => {
    if (key) void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setKey(draft.trim());
    setLoading(true);
    setError('');
  };

  // key 更新后加载
  useEffect(() => {
    if (key && !authed && loading) void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!authed) {
    return (
      <main className="admin-login">
        <div className="admin-login-card">
          <p className="admin-eng">THE NIGHT TABLE · ADMIN</p>
          <h1 className="admin-title">后台</h1>
          <p className="admin-sub">输入口令查看访问统计、地区分布、问题与建议。</p>
          <form onSubmit={login}>
            <input
              className="admin-input"
              type="password"
              value={draft}
              placeholder="口令"
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
            />
            <button className="admin-btn" type="submit" disabled={loading}>
              {loading ? '核对中…' : '进入'}
            </button>
          </form>
          {error && <p className="admin-err">{error}</p>}
        </div>
      </main>
    );
  }

  const t = stats?.totals;
  const maxDay = Math.max(1, ...(stats?.days.map((d) => d.visits) ?? [1]));
  const maxHour = Math.max(1, ...(stats?.hours ?? [1]));

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="admin-eng">THE NIGHT TABLE · ADMIN</p>
          <h1 className="admin-title">后台</h1>
        </div>
        <div className="admin-head-actions">
          <button className="admin-btn admin-btn-ghost" type="button" onClick={() => void loadAll()}>
            {loading ? '刷新中…' : '刷新'}
          </button>
          <button
            className="admin-btn admin-btn-ghost"
            type="button"
            onClick={() => {
              try {
                sessionStorage.removeItem(KEY_STORE);
              } catch {
                /* 忽略 */
              }
              setAuthed(false);
              setKey('');
              setDraft('');
              setStats(null);
              setError('');
            }}
          >
            退出
          </button>
        </div>
      </header>

      {error && <p className="admin-err">{error}</p>}

      <nav className="admin-tabs">
        {(Object.keys(TAB_LABEL) as Tab[]).map((id) => (
          <button
            key={id}
            type="button"
            className={`admin-tab ${tab === id ? 'admin-tab-on' : ''}`}
            onClick={() => setTab(id)}
          >
            {TAB_LABEL[id]}
          </button>
        ))}
      </nav>

      {tab === 'overview' && stats && t && (
        <>
          <section className="admin-cards">
            <Card label="独立访客" value={t.visitors} />
            <Card label="总访问" value={t.visits} />
            <Card label="今日访客" value={t.todayVisitors} />
            <Card label="今日访问" value={t.todayVisits} />
            <Card label="保存的问题" value={t.questions} />
            <Card label="建议" value={t.suggestions} />
          </section>

          <section className="admin-panel">
            <h2 className="admin-h2">近 14 天</h2>
            <div className="admin-chart">
              {stats.days.map((d) => (
                <div className="admin-bar-col" key={d.date}>
                  <span className="admin-bar-num">{d.visits || ''}</span>
                  <span
                    className="admin-bar"
                    style={{ height: `${(d.visits / maxDay) * 100}%` }}
                    title={`${d.date} 访问 ${d.visits} · 访客 ${d.visitors}`}
                  />
                  <span className="admin-bar-label">{d.date.slice(5)}</span>
                </div>
              ))}
            </div>
            <p className="admin-hint">柱高为当天访问次数（每次打开/落印/解读都计一次）；独立访客按匿名指纹去重。</p>
          </section>

          <section className="admin-panel">
            <h2 className="admin-h2">打开页面的时段（北京时间）</h2>
            <div className="admin-chart admin-chart-hours">
              {stats.hours.map((n, h) => (
                <div className="admin-bar-col" key={h}>
                  <span
                    className="admin-bar admin-bar-gold"
                    style={{ height: `${(n / maxHour) * 100}%` }}
                    title={`${h} 点：${n} 次`}
                  />
                  <span className="admin-bar-label">{h % 6 === 0 ? `${h}时` : ''}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="admin-panel">
            <h2 className="admin-h2">地区分布（按独立访客）</h2>
            <div className="admin-geo">
              <GeoList title="国家 / 地区" rows={stats.countries} />
              <GeoList title="省 / 州" rows={stats.regions} />
              <GeoList title="城市" rows={stats.cities} />
            </div>
            <p className="admin-hint">
              位置来自 Cloudflare 对连接 IP 的粗略推算（CF-IPCountry / CF-Region / CF-IPCity），不保存 IP。分支/代理会让位置偏移。
            </p>
          </section>

          <section className="admin-panel">
            <h2 className="admin-h2">设备与浏览器（按打开次数）</h2>
            {stats.devices.length === 0 ? (
              <p className="admin-empty">还没有数据。</p>
            ) : (
              <ul className="admin-list">
                {stats.devices.map((d) => (
                  <li key={`${d.device}-${d.browser}`}>
                    <span>{d.device} · {d.browser}</span>
                    <span className="admin-num">{d.n} 次 · {d.v} 位访客</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="admin-panel">
            <h2 className="admin-h2">事件</h2>
            <ul className="admin-list">
              {stats.events.map((e) => (
                <li key={e.event}>
                  <span>{e.event}</span>
                  <span className="admin-num">{e.n} 次 · {e.v} 位访客</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {tab === 'visitors' && stats && (
        <section className="admin-panel">
          <h2 className="admin-h2">最近 150 条访问</h2>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>指纹</th>
                  <th>事件</th>
                  <th>设备</th>
                  <th>位置</th>
                  <th>屏幕</th>
                  <th>时区 / 语言</th>
                  <th>GPU</th>
                </tr>
              </thead>
              <tbody>
                {stats.recent.map((r, i) => (
                  <tr key={`${r.ts}-${i}`}>
                    <td>{when(r.ts)}</td>
                    <td title={r.fp}>{shortFp(r.fp)}</td>
                    <td>{r.event}</td>
                    <td>{r.device ?? '—'} · {r.browser ?? '—'}</td>
                    <td>{place(r.country, r.region, r.city)}</td>
                    <td>{r.screen ?? '—'}</td>
                    <td>{r.tz ?? '—'} · {r.lang ?? '—'}</td>
                    <td className="admin-gpu" title={r.gpu ?? ''}>{r.gpu ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'questions' && (
        <section className="admin-panel">
          <h2 className="admin-h2">用户打开开关后上传的问题（{questions.length}）</h2>
          {questions.length === 0 ? (
            <p className="admin-empty">还没有人打开开关并上传问题。</p>
          ) : (
            <ul className="admin-list admin-list-qa">
              {questions.map((q, i) => (
                <li key={`${q.ts}-${i}`}>
                  <span className="admin-num">
                    {when(q.ts)} · {q.forwhom === 'other' ? '替他人' : q.forwhom === 'self' ? '替自己' : '—'} · {shortFp(q.fp)}
                  </span>
                  <span className="admin-qa">{q.question}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="admin-hint">只包含主动打开「问题用于改进解读」开关的访客。未开开关的问题不会上传。</p>
        </section>
      )}

      {tab === 'suggestions' && (
        <section className="admin-panel">
          <h2 className="admin-h2">建议（{suggestions.length}）</h2>
          {suggestions.length === 0 ? (
            <p className="admin-empty">还没有建议。</p>
          ) : (
            <ul className="admin-list admin-list-qa">
              {suggestions.map((s, i) => (
                <li key={`${s.ts}-${i}`}>
                  <span className="admin-num">{when(s.ts)} · {shortFp(s.fp)}</span>
                  <span className="admin-qa">{s.text}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="admin-hint">提交时会同时尝试转发到 QQ 邮箱；若邮件失败，内容仍在这里。</p>
        </section>
      )}
    </div>
  );
}

function Card({ label, value }: { label: string; value: number }): JSX.Element {
  return (
    <div className="admin-card">
      <span className="admin-card-label">{label}</span>
      <span className="admin-card-value">{value}</span>
    </div>
  );
}

function GeoList({ title, rows }: { title: string; rows: GeoRow[] }): JSX.Element {
  return (
    <div className="admin-geo-col">
      <h3 className="admin-h3">{title}</h3>
      {rows.length === 0 ? (
        <p className="admin-empty">暂无</p>
      ) : (
        <ul className="admin-list">
          {rows.map((r) => (
            <li key={r.name}>
              <span>{r.name}</span>
              <span className="admin-num">{r.visitors} 人 · {r.visits} 次</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
