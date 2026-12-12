import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, type RecipeNoticeList } from '../../api';
import { useSession } from '../session';

type Inbox = {
  list: RecipeNoticeList | null;
  loadError: boolean;
  reload: () => void;
  markAllRead: () => Promise<void>;
};

const InboxContext = createContext<Inbox | null>(null);
const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });

export function RecipeNoticesProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const userId = user?.id;
  const [snapshot, setSnapshot] = useState<{ userId: number; list: RecipeNoticeList } | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const active = useRef<AbortController | null>(null);
  const eventVersion = useRef(0);

  useEffect(() => {
    setSnapshot(null);
    setLoadError(false);
    if (userId === undefined) return;
    const controller = new AbortController();
    active.current = controller;
    const version = eventVersion.current;
    void api.listNotifications(controller.signal).then(result => {
      if (!controller.signal.aborted && version === eventVersion.current) setSnapshot({ userId, list: result });
    }).catch(() => {
      if (!controller.signal.aborted && version === eventVersion.current) setLoadError(true);
    });

    const events = typeof EventSource === 'undefined' ? null : new EventSource('/api/v1/notifications/events');
    events?.addEventListener('notifications', (event: MessageEvent<string>) => {
      if (controller.signal.aborted) return;
      eventVersion.current++;
      setSnapshot({ userId, list: JSON.parse(event.data) as RecipeNoticeList });
      setLoadError(false);
    });
    return () => {
      events?.close();
      controller.abort();
      active.current = null;
    };
  }, [userId, attempt]);

  async function markAllRead() {
    const signal = active.current?.signal;
    if (!signal || userId === undefined) return;
    await api.markNotificationsRead(signal);
    const version = eventVersion.current;
    const result = await api.listNotifications(signal);
    if (!signal.aborted && version === eventVersion.current) setSnapshot({ userId, list: result });
  }

  function reload() {
    setLoadError(false);
    setAttempt(value => value + 1);
  }

  const list = snapshot?.userId === userId ? snapshot?.list ?? null : null;
  return <InboxContext.Provider value={{ list, loadError, reload, markAllRead }}>{children}</InboxContext.Provider>;
}

export function NoticesLink() {
  const unread = useContext(InboxContext)?.list?.unread ?? 0;
  return <Link className="vk-nav-link vk-notices-link" to="/notifications">
    Уведомления<span aria-live="polite">{unread > 0 && <span className="vk-notices-count"
      aria-label={`Непрочитанных: ${unread}`}>{unread > 99 ? '99+' : unread}</span>}</span>
  </Link>;
}

export function RecipeNoticesPage() {
  const inbox = useContext(InboxContext);
  const [busy, setBusy] = useState(false);
  const [markError, setMarkError] = useState(false);
  if (!inbox) return null;
  const { list, loadError, reload, markAllRead } = inbox;

  async function mark() {
    setBusy(true);
    setMarkError(false);
    try { await markAllRead(); }
    catch { setMarkError(true); }
    finally { setBusy(false); }
  }

  return <main className="vk-wrap">
    <div className="vk-page-head vk-results-line">
      <h1>Уведомления</h1>
      {Boolean(list?.unread) && <button type="button" className="vk-button" disabled={busy}
        onClick={() => void mark()}>Отметить все прочитанными</button>}
    </div>
    {markError && <p className="vk-error" role="alert">Не удалось отметить уведомления. Повторите попытку.</p>}
    {!list && (loadError ? <section className="vk-panel vk-message" role="alert">
      <p>Не удалось загрузить уведомления.</p>
      <button type="button" className="vk-button" onClick={reload}>Повторить</button>
    </section> : <p role="status">Загружаем уведомления…</p>)}
    {list && (list.items.length ? <ul className="vk-panel vk-notices">
      {list.items.map(notice => <li key={notice.id}>
        <div>
          <strong>Рецепт обновлён</strong>
          {notice.recipeId ? <Link className="vk-link" to={`/recipes/${notice.recipeId}`}>{notice.title}</Link> : <span>{notice.title}</span>}
        </div>
        <div className="vk-notice-meta">
          {!notice.read && <span className="vk-notices-count">Новое</span>}
          <time dateTime={notice.createdAt}>{dateFormat.format(new Date(notice.createdAt))}</time>
        </div>
      </li>)}
    </ul> : <section className="vk-panel vk-message">
      <h2>Пока нет уведомлений</h2>
      <p>Здесь появятся обновления рецептов, которые вы добавили в избранное.</p>
      <Link to="/cabinet/favorites" className="vk-link">Открыть избранное</Link>
    </section>)}
  </main>;
}
