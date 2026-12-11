import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

type Kind = 'success' | 'error';
type Notify = (message: string, kind?: Kind) => void;
const NotificationContext = createContext<Notify>(() => {});

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{ message: string; kind: Kind }>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const notify = useCallback<Notify>((message, kind = 'success') => {
    clearTimeout(timer.current);
    setNotice({ message, kind });
    timer.current = setTimeout(() => setNotice(undefined), 4200);
  }, []);

  return (
    <NotificationContext.Provider value={notify}>
      {children}
      <div role="status" aria-live="polite">
        {notice && (
          <div className={`vk-toast${notice.kind === 'error' ? ' vk-toast-error' : ''}`}>
            {notice.message}
          </div>
        )}
      </div>
    </NotificationContext.Provider>
  );
}

export function useNotification() {
  return useContext(NotificationContext);
}
