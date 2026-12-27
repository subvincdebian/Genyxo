import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import { DocHistory } from "./doc-commands";
import type { DocHandle } from "./DocEditor";

export type EditorProps = Readonly<{
  ref?: Ref<DocHandle>;
  content: string;
  epoch: number;
  editable: boolean;
  live: boolean;
  label: string;
  onChange: (content: string) => void;
  onHistory: (undo: boolean, redo: boolean) => void;
}>;

export function useSource<T>(
  { ref, content, epoch, live, onChange, onHistory }: EditorProps,
  read: (text: string) => T,
  write: (model: T) => string,
) {
  const [model, setModel] = useState(() => read(content));
  const now = useRef(model);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const history = useRef(new DocHistory<Readonly<{ text: string }>>());
  const started = useRef(false);
  const latest = useRef({ content, onChange, onHistory, read, write });
  useLayoutEffect(() => {
    latest.current = { content, onChange, onHistory, read, write };
  });
  const put = useCallback((next: T) => {
    now.current = next;
    setModel(next);
  }, []);
  const tell = useCallback(
    () =>
      latest.current.onHistory(
        history.current.canUndo,
        history.current.canRedo,
      ),
    [],
  );
  const commit = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const text = latest.current.write(now.current);
    history.current.push({ text });
    if (text !== latest.current.content) latest.current.onChange(text);
    tell();
  }, [tell]);
  const pull = useCallback(() => {
    if (timer.current !== undefined) commit();
  }, [commit]);
  const change = useCallback(
    (next: T, soon = false) => {
      if (!soon) pull();
      put(next);
      if (!soon) return commit();
      clearTimeout(timer.current);
      timer.current = setTimeout(commit, 320);
    },
    [commit, pull, put],
  );
  const step = useCallback(
    (forward: boolean) => {
      pull();
      const next = forward ? history.current.redo() : history.current.undo();
      if (!next) return;
      put(latest.current.read(next.text));
      latest.current.onChange(next.text);
      tell();
    },
    [pull, put, tell],
  );

  useLayoutEffect(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const text = latest.current.content;
    put(latest.current.read(text));
    if (live) return;
    if (started.current) history.current.push({ text });
    else history.current.reset({ text });
    started.current = true;
    tell();
  }, [epoch, live, put, tell]);
  useEffect(() => pull, [pull]);
  useImperativeHandle(
    ref,
    () => ({ undo: () => step(false), redo: () => step(true), pull }),
    [pull, step],
  );
  return { model, now, change, step };
}
