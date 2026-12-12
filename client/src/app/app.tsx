import { useEffect, useRef, useState } from 'react';
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { CabinetPage } from '../features/cabinet';
import { CatalogPage } from '../features/catalog';
import { FavoritesProvider } from '../features/favorites';
import { RecipeDetailPage } from '../features/recipe-detail';
import { RecipeEditorPage } from '../features/recipe-editor';
import { NoticesLink, RecipeNoticesPage, RecipeNoticesProvider } from '../features/recipe-notices';
import { LoginPage, RegisterPage, RequireSession, SessionProvider, useSession } from '../features/session';
import { NotificationProvider, useNotification } from '../ui/notifications';
import '../ui/styles.css';

function Header() {
  const { user, logout, status } = useSession();
  const navigate = useNavigate();
  const notify = useNotification();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  async function signOut() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await logout();
      navigate('/', { replace: true });
    } catch {
      notify('Не удалось выйти. Попробуйте ещё раз.', 'error');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <header className="vk-header">
      <nav className="vk-wrap vk-nav" aria-label="Основная навигация">
        <div className="vk-nav-group">
          <Link className="vk-brand" to="/"><span className="vk-mark" aria-hidden="true">В</span>Вкусняшка</Link>
          <NavLink className="vk-nav-link" to="/" end>Каталог</NavLink>
        </div>
        <div className="vk-nav-group">
          {user ? <>
            <span className="vk-user">{user.name}</span>
            <NavLink className="vk-nav-link" to="/cabinet/my">Личный кабинет</NavLink>
            <NoticesLink />
            <button type="button" className="vk-button" disabled={busy} onClick={() => void signOut()}>Выйти</button>
          </> : status !== 'loading' && <>
            <NavLink className="vk-nav-link" to="/login">Войти</NavLink>
            <NavLink className="vk-button" to="/register">Регистрация</NavLink>
          </>}
        </div>
      </nav>
    </header>
  );
}

function MissingPage() {
  return <main className="vk-wrap vk-lift">
    <section className="vk-panel vk-message">
      <h1>Страница не найдена</h1>
      <Link to="/" className="vk-button">Открыть каталог</Link>
    </section>
  </main>;
}

function RouteContent() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  const mainContent = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (pathname === previous.current) return;
    previous.current = pathname;
    window.scrollTo(0, 0);
    mainContent.current?.focus({ preventScroll: true });
  }, [pathname]);

  return <>
    <a href="#main-content" className="vk-button vk-skip">Перейти к содержимому</a>
    <Header />
    <div id="main-content" tabIndex={-1} ref={mainContent}>
      <Routes>
        <Route path="/" element={<CatalogPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/recipes/:id" element={<RecipeDetailPage />} />
        <Route element={<RequireSession />}>
          <Route path="/notifications" element={<RecipeNoticesPage />} />
          <Route path="/recipes/new" element={<RecipeEditorPage />} />
          <Route path="/recipes/:id/edit" element={<RecipeEditorPage />} />
          <Route path="/cabinet" element={<Navigate to="/cabinet/my" replace />} />
          <Route path="/cabinet/my" element={<CabinetPage section="my" />} />
          <Route path="/cabinet/favorites" element={<CabinetPage section="favorites" />} />
          <Route path="/cabinet/profile" element={<CabinetPage section="profile" />} />
        </Route>
        <Route path="*" element={<MissingPage />} />
      </Routes>
    </div>
    <footer className="vk-footer"><div className="vk-wrap"><Link to="/">Вкусняшка</Link></div></footer>
  </>;
}

export function App() {
  return (
    <div id="vk-app">
      <div className="vk-frame">
        <div className="vk-product">
          <BrowserRouter>
            <SessionProvider>
              <NotificationProvider>
                <RecipeNoticesProvider><FavoritesProvider><RouteContent /></FavoritesProvider></RecipeNoticesProvider>
              </NotificationProvider>
            </SessionProvider>
          </BrowserRouter>
        </div>
      </div>
    </div>
  );
}
