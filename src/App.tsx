import { useCallback, useEffect, useRef, useState } from 'react';
import { DataVersionProvider } from './context/DataVersionContext';
import { DbProvider } from './db/DbProvider';
import Dashboard from './components/Dashboard';
import ImportPage from './components/ImportPage';
import CardDetail from './components/CardDetail';
import YourDataPage from './components/YourDataPage';
import InsightsPage from './components/InsightsPage';
import DemoBar, { DemoImportOff } from './components/DemoBar';
import { IS_DEMO, SITE_URL } from './lib/sites';
import { parseRoute, routeHash, type View } from './lib/route';
import { followDataReplacedElsewhere } from './lib/erase';
import {
  announceThemeChoice,
  readThemeMirror,
  THEME_MIRROR_KEY,
  parseThemeChoice,
  type ThemeChoice,
} from './lib/theme';
import { ThemeSettingSync, ThemeToggle } from './components/ThemeToggle';
import {
  CardsIcon,
  ImportIcon,
  InsightsIcon,
  ShieldIcon,
} from './components/icons';

function App() {
  // The URL hash is the source of truth for which view shows, so Back,
  // Forward and refresh work; `view` mirrors it plus the transient notice.
  const [view, setView] = useState<View>(() =>
    parseRoute(window.location.hash),
  );
  const mainRef = useRef<HTMLElement>(null);
  const [theme, setTheme] = useState<ThemeChoice>(readThemeMirror);
  // A pick made while the database is still opening beats the stored one.
  const themePicked = useRef(false);
  const pickTheme = useCallback((choice: ThemeChoice) => {
    themePicked.current = true;
    setTheme(choice);
  }, []);
  const loadStoredTheme = useCallback((stored: ThemeChoice) => {
    if (!themePicked.current) setTheme(stored);
  }, []);

  useEffect(() => announceThemeChoice(theme), [theme]);
  // Another tab changed the theme: follow it.
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === THEME_MIRROR_KEY) {
        setTheme(parseThemeChoice(event.newValue));
      }
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(followDataReplacedElsewhere, []);

  useEffect(() => {
    function onHashChange() {
      const next = parseRoute(window.location.hash);
      // Same route (e.g. the hashchange that follows `navigate`): keep the
      // current view so its notice survives.
      setView((current) =>
        routeHash(current) === routeHash(next) ? current : next,
      );
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  /** Go to a view from code (links navigate on their own): a new history
   * entry when the route changes, so Back returns here. `replace` swaps the
   * current entry instead, for a page that no longer exists (a deleted card). */
  const navigate = useCallback(
    (next: View, options?: { replace?: boolean }) => {
      const hash = routeHash(next);
      if (options?.replace) {
        // replaceState fires no hashchange; setView below does the update.
        window.history.replaceState(null, '', hash);
      } else if (routeHash(parseRoute(window.location.hash)) !== hash) {
        window.location.hash = hash;
      }
      setView(next);
    },
    [],
  );

  // On every view change (not the first load), move keyboard and
  // screen-reader focus to the new page, so it's announced and Tab starts
  // from its top instead of the old page's position. Compared with the
  // previous view rather than a "first render" flag, which StrictMode's
  // double-run of effects would defeat.
  const viewKey = routeHash(view);

  // A file dropped anywhere but the import drop zone would make the browser
  // open it and leave the app; refuse such drops.
  useEffect(() => {
    function guard(event: DragEvent) {
      const target = event.target as Element | null;
      if (target?.closest?.('.dropzone')) return;
      if (event.dataTransfer?.types.includes('Files')) {
        event.preventDefault();
        if (event.type === 'dragover') event.dataTransfer.dropEffect = 'none';
      }
    }
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    return () => {
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
    };
  }, []);
  const shownViewKey = useRef(viewKey);
  useEffect(() => {
    if (shownViewKey.current === viewKey) return;
    shownViewKey.current = viewKey;
    // A select on the page changed the route (the Insights card picker):
    // the user is still on that page, so focus stays on the select.
    const active = document.activeElement;
    if (
      active instanceof HTMLSelectElement &&
      mainRef.current?.contains(active)
    )
      return;
    mainRef.current?.focus();
    window.scrollTo(0, 0);
  }, [viewKey]);

  // Persistent nav: every view can always reach every page, so changing
  // your mind mid-flow never leaves you stranded. The bar's links on wide
  // screens, the pill nav on phones; CSS shows one. `aria-current` marks
  // the active view, and CSS styles off it too, so the highlight can't
  // disagree with what a screen reader announces.
  const links = [
    { name: 'dashboard', label: 'Dashboard', Icon: CardsIcon },
    { name: 'insights', label: 'Insights', Icon: InsightsIcon },
    { name: 'import', label: 'Import', Icon: ImportIcon },
    { name: 'data', label: 'Your data', Icon: ShieldIcon },
  ] as const;
  // The card page belongs to the dashboard.
  const section = view.name === 'card' ? 'dashboard' : view.name;
  const navLinks = (withIcons: boolean) =>
    links.map(({ name, label, Icon }) => (
      <a
        key={name}
        href={routeHash({ name })}
        aria-current={
          view.name === name ? 'page' : section === name ? 'true' : undefined
        }
      >
        {withIcons && <Icon />}
        <span>{label}</span>
      </a>
    ));

  return (
    <DataVersionProvider>
      <div className="app">
        <header className="app-header">
          <a
            className="app-brand"
            href={IS_DEMO ? SITE_URL : routeHash({ name: 'dashboard' })}
          >
            Kardabra
          </a>
          <nav className="app-nav" aria-label="Main">
            {navLinks(false)}
          </nav>
          <ThemeToggle choice={theme} onChange={pickTheme} />
        </header>
        {/* tabIndex -1: focusable from script (above), not in the Tab order. */}
        <main ref={mainRef} tabIndex={-1} className="app-main">
          <DbProvider>
            <ThemeSettingSync choice={theme} onLoad={loadStoredTheme} />
            {IS_DEMO && <DemoBar navigate={navigate} />}
            {view.name === 'dashboard' && (
              <Dashboard navigate={navigate} notice={view.notice} />
            )}
            {view.name === 'import' &&
              (IS_DEMO ? (
                <DemoImportOff />
              ) : (
                <ImportPage navigate={navigate} />
              ))}
            {view.name === 'data' && <YourDataPage />}
            {view.name === 'insights' && (
              <InsightsPage cardId={view.cardId} navigate={navigate} />
            )}
            {view.name === 'card' && (
              <CardDetail
                key={view.cardId}
                cardId={view.cardId}
                navigate={navigate}
              />
            )}
          </DbProvider>
        </main>
        <nav className="pill-nav" aria-label="Main">
          {navLinks(true)}
        </nav>
      </div>
    </DataVersionProvider>
  );
}

export default App;
