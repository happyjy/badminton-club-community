import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import singletonRouter from 'next/router';

import { Button } from '@/components/atoms/buttons/Button';
import { Sheet } from '@/components/organisms/sheet/Sheet';

export interface ConfirmOptions {
  title: string;
  message?: string;
  /** 기본 '확인' */
  confirmLabel?: string;
  /** 기본 '취소' */
  cancelLabel?: string;
  /** 삭제처럼 되돌릴 수 없는 동작이면 확인 버튼을 빨강 글자로 */
  destructive?: boolean;
  /** 취소 버튼을 숨긴다. alert() 대신 쓸 때 */
  hideCancel?: boolean;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

/** 확인·취소 버튼이 아니라 ESC·바깥 누르기·화면 이동·새 확인창으로 닫히면 null */
export type Choice = 'confirm' | 'cancel' | null;
type ChoiceFn = (options: ConfirmOptions) => Promise<Choice>;

const ConfirmContext = createContext<ChoiceFn | null>(null);

/**
 * window.confirm / alert를 대신하는 확인창을 앱 전체에 하나 둔다.
 * _app.tsx에서 한 번 감싸고, 화면에서는 useConfirm()으로 부른다.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // 닫히는 애니메이션 동안에도 글자가 남아 있도록 options는 따로 둔다.
  const [options, setOptions] = useState<ConfirmOptions>({ title: '' });
  const resolveRef = useRef<((result: Choice) => void) | null>(null);

  const settle = useCallback((result: Choice) => {
    resolveRef.current?.(result);
    resolveRef.current = null;
    setOpen(false);
  }, []);

  // 화면이 바뀌면 취소로 끝낸다. 남아 있으면 다른 화면 위에서 이전 화면의
  // 동작(삭제 등)이 실행될 수 있다.
  useEffect(() => {
    const onRouteChange = () => {
      if (resolveRef.current) settle(null);
    };
    singletonRouter.events.on('routeChangeStart', onRouteChange);
    return () => singletonRouter.events.off('routeChangeStart', onRouteChange);
  }, [settle]);

  const confirm = useCallback<ChoiceFn>((next) => {
    // 이미 떠 있으면 먼저 것은 닫힘(null)으로 끝낸다. 끝나지 않는 Promise를 남기지 않는다.
    resolveRef.current?.(null);

    return new Promise<Choice>((resolve) => {
      resolveRef.current = resolve;
      setOptions(next);
      setOpen(true);
    });
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Sheet
        open={open}
        onClose={() => settle(null)}
        title={options.title}
        hideCloseButton
        footer={
          <div className="flex gap-2">
            {!options.hideCancel && (
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => settle('cancel')}
              >
                {options.cancelLabel ?? '취소'}
              </Button>
            )}
            <Button
              type="button"
              variant={options.destructive ? 'destructive' : 'primary'}
              className="flex-1"
              onClick={() => settle('confirm')}
            >
              {options.confirmLabel ?? '확인'}
            </Button>
          </div>
        }
      >
        {options.message && (
          <p className="whitespace-pre-line text-body text-secondary">
            {options.message}
          </p>
        )}
      </Sheet>
    </ConfirmContext.Provider>
  );
}

function useChoiceContext(): ChoiceFn {
  const choose = useContext(ConfirmContext);
  if (!choose) {
    throw new Error(
      'useConfirm은 ConfirmProvider 안에서만 쓸 수 있습니다. _app.tsx를 확인하세요.'
    );
  }
  return choose;
}

/** true는 확인 버튼만. 취소와 모든 닫힘은 false */
export function useConfirm(): Confirm {
  const choose = useChoiceContext();
  return useCallback<Confirm>(
    async (options) => (await choose(options)) === 'confirm',
    [choose]
  );
}

/**
 * 취소 버튼과 그냥 닫힘을 가려야 할 때 쓴다.
 * 'confirm' · 'cancel'은 버튼, null은 ESC·바깥 누르기·화면 이동·새 확인창.
 */
export function useChoice(): ChoiceFn {
  return useChoiceContext();
}
