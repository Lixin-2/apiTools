import React from 'react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import { Icon } from './ui';

export interface EditorActions {
  foldAll: () => void;
  unfoldAll: () => void;
  openSearch: () => void;
  selectAll: () => void;
  copySelection: () => void;
  paste: () => Promise<void>;
}

interface Props {
  value: string;
  onChange?: (value: string) => void;
  language?: 'json' | 'text';
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
  actionsRef?: React.MutableRefObject<EditorActions | null>;
}

// Monaco 的 JSON 校验/格式化跑在 worker 里
self.MonacoEnvironment = {
  getWorker() {
    return new EditorWorker();
  },
};

/** 折叠范围：不依赖 JSON worker，自己按括号配对算，保证 gutter 箭头和「折叠全部」都能用 */
function registerFoldingProvider() {
  const jsonProvider: monaco.languages.FoldingRangeProvider = {
    provideFoldingRanges(model) {
      const ranges: monaco.languages.FoldingRange[] = [];
      const lineCount = model.getLineCount();
      for (let line = 1; line <= lineCount; line += 1) {
        const text = model.getLineContent(line).trim();
        if (!/[{[]\s*$/.test(text)) continue;
        let depth = 0;
        for (let next = line; next <= lineCount; next += 1) {
          const content = model.getLineContent(next);
          for (const ch of content) {
            if (ch === '{' || ch === '[') depth += 1;
            else if (ch === '}' || ch === ']') depth -= 1;
          }
          if (next > line && depth <= 0) {
            const end = Math.max(line, next - 1);
            if (end > line) ranges.push({ start: line, end });
            break;
          }
        }
      }
      return ranges;
    },
  };

  const indentProvider: monaco.languages.FoldingRangeProvider = {
    provideFoldingRanges(model) {
      const ranges: monaco.languages.FoldingRange[] = [];
      const lineCount = model.getLineCount();
      const indentOf = (line: number) => (/^[ \t]*/.exec(model.getLineContent(line))?.[0].length ?? 0);
      let line = 1;
      while (line < lineCount) {
        const base = indentOf(line);
        if (!model.getLineContent(line).trim()) {
          line += 1;
          continue;
        }
        let end = line;
        for (let next = line + 1; next <= lineCount; next += 1) {
          if (!model.getLineContent(next).trim()) continue;
          if (indentOf(next) <= base) break;
          end = next;
        }
        if (end > line) ranges.push({ start: line, end });
        line = end > line ? end + 1 : line + 1;
      }
      return ranges;
    },
  };

  monaco.languages.registerFoldingRangeProvider('json', jsonProvider);
  monaco.languages.registerFoldingRangeProvider('plaintext', indentProvider);
}

const THEME_LIGHT = 'apitools-light';
const THEME_DARK = 'apitools-dark';

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Monaco 只认 #RRGGBB（不带 #），这里把主题变量转过去 */
function toMonacoColor(value: string, fallback: string) {
  const raw = (value || fallback).trim();
  const hex = raw.startsWith('#') ? raw.slice(1) : raw;
  return /^[0-9a-fA-F]{6}$/.test(hex) ? hex : fallback;
}

/** 按当前主题的 CSS 变量注册两套配色，切主题时直接换 */
function defineThemes() {
  const key = toMonacoColor(cssVar('--json-key'), '1D4ED8');
  const str = toMonacoColor(cssVar('--json-string'), '047857');
  const num = toMonacoColor(cssVar('--json-number'), 'B45309');
  const bool = toMonacoColor(cssVar('--json-bool'), '7C3AED');
  const nul = toMonacoColor(cssVar('--json-null'), 'BE123C');
  const bg = toMonacoColor(cssVar('--bg-input'), 'FFFFFF');
  const fg = toMonacoColor(cssVar('--text'), '1B1B24');
  const faint = toMonacoColor(cssVar('--text-faint'), '8A8A99');
  const accent = toMonacoColor(cssVar('--accent'), '6D4CF0');

  const build = (name: string, base: 'vs' | 'vs-dark') => {
    monaco.editor.defineTheme(name, {
      base,
      inherit: true,
      rules: [
        { token: 'string.key.json', foreground: key },
        { token: 'string.value.json', foreground: str },
        { token: 'string', foreground: str },
        { token: 'number', foreground: num },
        { token: 'keyword.json', foreground: bool },
        { token: 'keyword', foreground: bool },
        { token: 'delimiter', foreground: faint },
        { token: 'delimiter.bracket', foreground: faint },
        { token: 'operators', foreground: faint },
      ],
      colors: {
        'editor.background': `#${bg}`,
        'editor.foreground': `#${fg}`,
        'editorLineNumber.foreground': `#${faint}`,
        'editorLineNumber.activeForeground': `#${fg}`,
        'editorGutter.background': `#${bg}`,
        'editor.lineHighlightBackground': `#${accent}14`,
        'editor.lineHighlightBorder': '#00000000',
        'editor.selectionBackground': `#${accent}44`,
        'editor.inactiveSelectionBackground': `#${accent}26`,
        'editorCursor.foreground': `#${accent}`,
        'editorIndentGuide.background1': `#${faint}33`,
        'editorIndentGuide.activeBackground1': `#${faint}66`,
        'editorBracketMatch.background': `#${accent}22`,
        'editorBrackets.foreground1': `#${accent}`,
        'editor.findMatchBackground': `#${accent}55`,
        'editor.findMatchHighlightBackground': `#${accent}2e`,
        'editorWidget.background': `#${bg}`,
        'editorWidget.border': `#${faint}44`,
        'editorHoverWidget.background': `#${bg}`,
        'scrollbarSlider.background': `#${faint}33`,
        'scrollbarSlider.hoverBackground': `#${faint}55`,
        'scrollbarSlider.activeBackground': `#${faint}77`,
      },
    });
  };

  build(THEME_LIGHT, 'vs');
  build(THEME_DARK, 'vs-dark');
}

function currentTheme(): string {
  return document.documentElement.dataset.theme === 'dark' ? THEME_DARK : THEME_LIGHT;
}

/**
 * 基于 Monaco 的编辑器（VS Code 同款内核）。
 * 选择它是因为配色、折叠、查找都是成熟实现，且不会像 CodeMirror 那样
 * 在点击时做滚动锚点校正——长文档拖过滚动条再点击不会跳位置。
 */
export default function CodeEditor({
  value,
  onChange,
  language = 'json',
  readOnly = false,
  placeholder,
  className = '',
  actionsRef,
}: Props) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const editorRef = React.useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = React.useRef<typeof monaco | null>(null);
  const decorationsRef = React.useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const applyingRef = React.useRef(false);

  const [searchOpen, setSearchOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const searchOpenRef = React.useRef(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [matchCount, setMatchCount] = React.useState(0);
  const matchesRef = React.useRef<monaco.Range[]>([]);
  const searchInputRef = React.useRef<HTMLInputElement>(null);

  const modelLanguage = language === 'json' ? 'json' : 'plaintext';

  /** 高亮所有命中，并把当前命中共标记出来 */
  const paintMatches = React.useCallback((index: number) => {
    const editor = editorRef.current;
    const collection = decorationsRef.current;
    if (!editor || !collection) return;
    const matches = matchesRef.current;
    const decorations = matches.map((range, i) => ({
      range,
      options: {
        inlineClassName: i === index ? 'monaco-find-current' : 'monaco-find-match',
        stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
      },
    }));
    collection.set(decorations);
    if (matches[index]) {
      editor.setSelection(matches[index]);
      editor.revealRangeInCenterIfOutsideViewport(matches[index]);
    }
  }, []);

  const runSearch = React.useCallback(
    (text: string) => {
      const editor = editorRef.current;
      const model = editor?.getModel();
      if (!editor || !model) return;
      if (!text) {
        matchesRef.current = [];
        decorationsRef.current?.clear();
        setMatchCount(0);
        setActiveIndex(0);
        return;
      }
      const found = model.findMatches(text, false, false, true, null, false);
      matchesRef.current = found.map((item) => item.range);
      setMatchCount(found.length);
      const next = found.length ? 0 : 0;
      setActiveIndex(next);
      paintMatches(next);
    },
    [paintMatches],
  );

  const step = React.useCallback(
    (delta: number) => {
      const total = matchesRef.current.length;
      if (!total) return;
      setActiveIndex((prev) => {
        const next = (prev + delta + total) % total;
        paintMatches(next);
        return next;
      });
    },
    [paintMatches],
  );

  const closeSearch = React.useCallback(() => {
    searchOpenRef.current = false;
    setSearchOpen(false);
    setQuery('');
    matchesRef.current = [];
    decorationsRef.current?.clear();
    setMatchCount(0);
    editorRef.current?.focus();
  }, []);

  const openSearch = React.useCallback(() => {
    searchOpenRef.current = true;
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  }, []);

  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    defineThemes();
    registerFoldingProvider();

    const model = monaco.editor.createModel(value, modelLanguage);
    const editor = monaco.editor.create(host, {
      model,
      theme: currentTheme(),
      readOnly,
      automaticLayout: false,
      fontFamily: cssVar('--mono') || 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 12,
      lineHeight: 20,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      smoothScrolling: false,
      cursorSmoothCaretAnimation: 'off',
      renderLineHighlight: readOnly ? 'none' : 'line',
      lineNumbersMinChars: 4,
      glyphMargin: true,
      folding: true,
      showFoldingControls: 'always',
      wordWrap: 'off',
      contextmenu: false,
      quickSuggestions: false,
      suggestOnTriggerCharacters: false,
      parameterHints: { enabled: false },
      occurrencesHighlight: 'off',
      selectionHighlight: false,
      renderWhitespace: 'none',
      overviewRulerLanes: 0,
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
      scrollbar: {
        verticalScrollbarSize: 10,
        horizontalScrollbarSize: 10,
        useShadows: false,
        alwaysConsumeMouseWheel: false,
      },
      padding: { top: 8, bottom: 10 },
      stickyScroll: { enabled: false },
      fixedOverflowWidgets: true,
      scrollBeyondLastColumn: 0,
      bracketPairColorization: { enabled: false },
      guides: { indentation: false, bracketPairs: false },
    });

    editorRef.current = editor;
    monacoRef.current = monaco;
    decorationsRef.current = editor.createDecorationsCollection([]);

    const changeSub = model.onDidChangeContent(() => {
      if (applyingRef.current) return;
      onChangeRef.current?.(model.getValue());
    });

    // ⌘F / Esc 走我们自己的中文查找条，不用 Monaco 自带的英文控件
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyF, () => openSearch());
    editor.addCommand(monaco.KeyCode.Escape, () => {
      if (searchOpenRef.current) closeSearch();
    });

    if (actionsRef) {
      actionsRef.current = {
        foldAll: () => void editor.getAction('editor.foldAll')?.run(),
        unfoldAll: () => void editor.getAction('editor.unfoldAll')?.run(),
        openSearch,
        selectAll: () => editor.setSelection(model.getFullModelRange()),
        copySelection: () => {
          const selection = editor.getSelection();
          const text = selection ? model.getValueInRange(selection) : '';
          if (text) void navigator.clipboard.writeText(text);
        },
        paste: async () => {
          const text = await navigator.clipboard.readText().catch(() => '');
          if (!text || readOnly) return;
          const selection = editor.getSelection() ?? new monaco.Range(1, 1, 1, 1);
          editor.executeEdits('paste', [{ range: selection, text, forceMoveMarkers: true }]);
          editor.focus();
        },
      };
    }

    editor.layout();
    const settle = () => editor.layout();
    const raf = requestAnimationFrame(settle);
    const timer = window.setTimeout(settle, 120);
    const observer = new ResizeObserver(() => editor.layout());
    observer.observe(host);

    // 主题切换时换 Monaco 主题（CSS 变量变了，重新定义一遍）
    const themeObserver = new MutationObserver(() => {
      defineThemes();
      monaco.editor.setTheme(currentTheme());
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      observer.disconnect();
      themeObserver.disconnect();
      changeSub.dispose();
      if (actionsRef) actionsRef.current = null;
      editor.dispose();
      model.dispose();
      editorRef.current = null;
      decorationsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) return;
    if (model.getValue() === value) return;
    applyingRef.current = true;
    editor.pushUndoStop();
    editor.executeEdits('external', [
      { range: model.getFullModelRange(), text: value, forceMoveMarkers: true },
    ]);
    applyingRef.current = false;
    editor.setPosition({ lineNumber: 1, column: 1 });
    editor.setScrollTop(0);
  }, [value]);

  React.useEffect(() => {
    const model = editorRef.current?.getModel();
    if (model) monaco.editor.setModelLanguage(model, modelLanguage);
  }, [modelLanguage]);

  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.updateOptions({ readOnly, renderLineHighlight: readOnly ? 'none' : 'line' });
  }, [readOnly]);

  React.useEffect(() => {
    if (searchOpen) runSearch(query);
  }, [query, searchOpen, runSearch]);

  const empty = !value;

  return (
    <div className={`code-editor ${className}`} ref={hostRef}>
      {empty && placeholder && <div className="code-placeholder">{placeholder}</div>}
      {searchOpen && (
        <div className="editor-find">
          <Icon name="search" size={11} />
          <input
            ref={searchInputRef}
            value={query}
            placeholder="在当前内容中搜索"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                closeSearch();
              } else if (event.key === 'Enter') {
                event.preventDefault();
                step(event.shiftKey ? -1 : 1);
              }
            }}
          />
          <span className="editor-find-count">
            {matchCount ? `${activeIndex + 1}/${matchCount}` : '0/0'}
          </span>
          <button
            className="editor-find-btn"
            onClick={() => step(-1)}
            disabled={!matchCount}
            title="上一处（Shift + Enter）"
          >
            <Icon name="chevronUp" size={11} />
          </button>
          <button
            className="editor-find-btn"
            onClick={() => step(1)}
            disabled={!matchCount}
            title="下一处（Enter）"
          >
            <Icon name="chevronDown" size={11} />
          </button>
          <button className="editor-find-btn" onClick={closeSearch} title="关闭（Esc）">
            <Icon name="close" size={11} />
          </button>
        </div>
      )}
    </div>
  );
}
