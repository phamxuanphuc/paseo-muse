import { createElement, useState, useEffect, useId, type ComponentProps } from 'react';
import { Platform, Pressable } from 'react-native';

export function Video({ src, onError }: { src: string; onError: () => void }) {
  if (Platform.OS !== 'web') return null;
  return createElement('video', {
    controls: true,
    playsInline: true,
    preload: 'metadata',
    src,
    onError,
    style: { display: 'block', width: '100%', maxHeight: 440, borderRadius: 10 },
  });
}

type Anchor = {
  getBoundingClientRect(): { left: number; top: number; width: number; bottom: number };
  ownerDocument: {
    documentElement: { clientWidth: number };
    defaultView: {
      addEventListener(type: string, listener: () => void, capture: boolean): void;
      removeEventListener(type: string, listener: () => void, capture: boolean): void;
    };
  };
};

type HintProps = ComponentProps<typeof Pressable> & { hint: string; grow?: boolean };

export function HintButton({ hint, grow, ...props }: HintProps) {
  const id = useId();
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  useEffect(() => {
    if (!anchor) return;
    const view = anchor.ownerDocument.defaultView;
    const hide = () => setAnchor(null);
    const start = anchor.getBoundingClientRect();
    const onScroll = () => {
      const next = anchor.getBoundingClientRect();
      if (next.top !== start.top || next.left !== start.left) hide();
    };
    view.addEventListener('scroll', onScroll, true);
    view.addEventListener('resize', hide, true);
    return () => {
      view.removeEventListener('scroll', onScroll, true);
      view.removeEventListener('resize', hide, true);
    };
  }, [anchor]);

  if (Platform.OS !== 'web') return createElement(Pressable, props);
  const hide = () => setAnchor(null);
  const show = (event: { currentTarget: Anchor }) => setAnchor(event.currentTarget);
  const buttonProps = { ...props, 'aria-describedby': anchor ? id : undefined };
  const button = createElement(Pressable, buttonProps);
  let bubble = null;
  if (anchor) {
    const box = anchor.getBoundingClientRect();
    const width = anchor.ownerDocument.documentElement.clientWidth;
    const half = Math.min(144, width / 2 - 8);
    const center = Math.max(half + 8, Math.min(width - half - 8, box.left + box.width / 2));
    const above = box.top > 90;
    bubble = createElement(
      'div',
      {
        id,
        role: 'tooltip',
        popover: 'manual',
        ref: (node: { showPopover?: () => void; matches: (selector: string) => boolean } | null) => {
          if (node?.showPopover && !node.matches(':popover-open')) node.showPopover();
        },
        style: {
          position: 'fixed',
          inset: 'auto',
          left: center,
          top: above ? box.top - 7 : box.bottom + 7,
          transform: above ? 'translate(-50%, -100%)' : 'translateX(-50%)',
          margin: 0,
          pointerEvents: 'none',
          zIndex: 10000,
          width: 'max-content',
          maxWidth: half * 2,
          boxSizing: 'border-box',
          overflowWrap: 'anywhere',
          padding: '6px 10px',
          borderRadius: 7,
          background: '#202322',
          color: '#fff',
          border: '1px solid #ffffff30',
          font: '500 13px/18px system-ui, sans-serif',
          boxShadow: '0 3px 12px #0003',
        },
      },
      hint,
    );
  }
  return createElement(
    'div',
    {
      style: { display: 'flex', flexDirection: 'column', flex: grow ? '1 1 0%' : '0 0 auto', minWidth: 0 },
      onMouseEnter: show,
      onMouseLeave: hide,
      onFocus: show,
      onBlur: hide,
      onClick: hide,
      onKeyDown: (event: { key: string }) => {
        if (event.key === 'Escape') hide();
      },
    },
    button,
    bubble,
  );
}

export type LocalFile = {
  name: string;
  size: number;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
};

export function chooseFiles(onFiles: (files: LocalFile[]) => void) {
  if (Platform.OS !== 'web') return;
  type Picker = {
    type: string;
    multiple: boolean;
    files: ArrayLike<LocalFile> | null;
    onchange: () => void;
    click(): void;
  };
  const { document } = globalThis as unknown as { document: { createElement(tag: string): Picker } };
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.multiple = true;
  picker.onchange = () => onFiles(Array.from(picker.files ?? []));
  picker.click();
}

export async function readChunk(file: LocalFile, offset: number) {
  if (Platform.OS !== 'web') throw new Error('Chọn tệp trên Paseo Web.');
  const bytes = new Uint8Array(await file.slice(offset, offset + 192 * 1024).arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

// Measure the panel itself so a host that already resized for the keyboard
// doesn't get a second keyboard-sized gap.
export function useKeyboardInset(panel: { current: unknown }) {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'web' || !panel.current) return;
    const node = panel.current as Anchor;
    const view = node.ownerDocument.defaultView as Anchor['ownerDocument']['defaultView'] & {
      visualViewport?: {
        height: number;
        offsetTop: number;
        addEventListener(type: string, listener: () => void): void;
        removeEventListener(type: string, listener: () => void): void;
      };
      ResizeObserver?: new (callback: () => void) => {
        observe(target: Anchor): void;
        disconnect(): void;
      };
    };
    const viewport = view.visualViewport;
    if (!viewport) return;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      const overlap = rect.bottom - viewport.offsetTop - viewport.height;
      setInset(Math.max(0, Math.min(rect.bottom - rect.top, Math.ceil(overlap))));
    };
    const observer = view.ResizeObserver && new view.ResizeObserver(measure);
    observer?.observe(node);
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    measure();
    return () => {
      observer?.disconnect();
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
    };
  }, [panel]);
  return inset;
}
