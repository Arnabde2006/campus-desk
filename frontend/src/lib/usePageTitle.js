import { useEffect } from 'react';

const APP_NAME = 'Campus Desk';

export default function usePageTitle(title) {
  useEffect(() => {
    const cleaned = String(title || '').trim();
    document.title = cleaned ? `${cleaned} | ${APP_NAME}` : APP_NAME;
  }, [title]);
}
