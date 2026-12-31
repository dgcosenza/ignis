import { useCallback, useEffect, useRef, useState } from 'react';
import classes from './BackToTop.module.css';

const focusTopLandmark = () => {
  const target =
    document.querySelector<HTMLElement>('main') ||
    document.querySelector<HTMLElement>('h1') ||
    document.getElementById('root');
  if (!target) return;

  const hadTabIndex = target.hasAttribute('tabindex');
  if (!hadTabIndex) {
    target.setAttribute('tabindex', '-1');
  }
  target.focus({ preventScroll: true });
  if (!hadTabIndex) {
    const cleanup = () => {
      target.removeAttribute('tabindex');
      target.removeEventListener('blur', cleanup);
    };
    target.addEventListener('blur', cleanup);
  }
};

export const BackToTop = (): JSX.Element => {
  const [visible, setVisible] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') {
      const onScroll = () => setVisible(window.scrollY > 260);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
      return () => window.removeEventListener('scroll', onScroll);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setVisible(!entry.isIntersecting);
        }
      },
      { threshold: 0 }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  // When the button hides while holding focus (e.g. user pressed Home or Page
  // Up), move focus cleanly to the top landmark instead of losing focus to body.
  useEffect(() => {
    if (!visible && document.activeElement === buttonRef.current) {
      focusTopLandmark();
    }
  }, [visible]);

  const handleFocusOut = useCallback(
    (e: React.FocusEvent<HTMLButtonElement>) => {
      if (!visible && !e.relatedTarget) {
        focusTopLandmark();
      }
    },
    [visible]
  );

  const handleClick = useCallback(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
    focusTopLandmark();
  }, []);

  return (
    <>
      <div
        ref={sentinelRef}
        className={classes.Sentinel}
        aria-hidden="true"
      />
      <button
        ref={buttonRef}
        type="button"
        onClick={handleClick}
        onFocus={() => {
          if (!visible) focusTopLandmark();
        }}
        onBlur={handleFocusOut}
        className={`${classes.Button} ${visible ? classes.ButtonVisible : ''}`}
        aria-label="Back to top"
        title="Back to top"
        aria-hidden={!visible}
        tabIndex={visible ? 0 : -1}
      >
        <svg
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="18 15 12 9 6 15" />
        </svg>
      </button>
    </>
  );
};
