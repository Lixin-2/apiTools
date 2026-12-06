import React from 'react';
import ace from 'ace-builds/src-noconflict/ace';
import 'ace-builds/src-noconflict/mode-json';
import 'ace-builds/src-noconflict/mode-text';
import 'ace-builds/src-noconflict/ext-searchbox';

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

// Ace 的类型声明经由内部路径解析，这里直接用 any 保持简单
type AceEditor = any;

let themeReady = false;

/** 注册空主题：配色全部交给 styles.css 里的 CSS 变量，明暗主题自动跟随 */
function ensureTheme() {
  if (themeReady) return;
  themeReady = true;
  const define = (ace as unknown as { define: (name: string, deps: string[], fn: Function) => void })
    .define;
  define('ace/theme/apitools', ['ace/lib/dom'], (require: any, exports: any) => {
    exports.isDark = document.documentElement.dataset.theme === 'dark';
    exports.cssClass = 'ace-apitools';
    exports.cssText = '';
    const dom = require('ace/lib/dom');
    dom.importCssString(exports.cssText, exports.cssClass, false);
  });
}

function modeFor(language: 'json' | 'text') {
  return language === 'json' ? 'ace/mode/json' : 'ace/mode/text';
}

/**
 * 基于 Ace 的编辑器。
 * 不用 CodeMirror 的原因：它按「估算行高」渲染，点击时会重新测量并做滚动锚点校正，
 * 长文档拖过滚动条再点击就会跳位置。Ace 用固定行高，没有这套校正。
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
  const editorRef = React.useRef<AceEditor | null>(null);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  /** 外部灌值（切换标签 / 新响应）时不要回写 onChange，否则会被误判成用户编辑 */
  const applyingRef = React.useRef(false);

  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    ensureTheme();

    const editor = ace.edit(host) as AceEditor;
    editorRef.current = editor;
    editor.setTheme('ace/theme/apitools');
    editor.session.setMode(modeFor(language));
    // 关掉 worker：本地不需要 JSON 校验，也免掉 WebView 里 worker 加载的麻烦
    editor.session.setUseWorker(false);
    editor.session.setUseWrapMode(false);
    editor.setOptions({
      fontSize: '12px',
      showPrintMargin: false,
      showGutter: true,
      highlightActiveLine: !readOnly,
      highlightSelectedWord: false,
      displayIndentGuides: false,
      tabSize: 2,
      useSoftTabs: true,
      animatedScroll: false,
      scrollPastEnd: 0,
      readOnly,
      behavioursEnabled: !readOnly,
      wrapBehavioursEnabled: false,
      showFoldWidgets: true,
    });
    editor.renderer.setPadding(0);
    editor.renderer.setScrollMargin(0, 8, 0, 0);
    editor.setValue(value, -1);

    const session = editor.session;
    const onSessionChange = () => {
      if (applyingRef.current) return;
      onChangeRef.current?.(editor.getValue());
    };
    session.on('change', onSessionChange);

    if (actionsRef) {
      actionsRef.current = {
        foldAll: () => {
          session.foldAll();
          editor.renderer.updateFull(true);
        },
        unfoldAll: () => {
          session.unfold();
          editor.renderer.updateFull(true);
        },
        openSearch: () => {
          editor.execCommand('find');
          editor.focus();
          // Ace 的查找框是英文的，这里把占位文案换成中文并聚焦输入框
          window.setTimeout(() => {
            const input = editor.container.querySelector(
              '.ace_search_field',
            ) as HTMLInputElement | null;
            if (input) {
              input.placeholder = '在当前内容中搜索';
              input.focus();
            }
          }, 0);
        },
        selectAll: () => {
          editor.selectAll();
          editor.focus();
        },
        copySelection: () => {
          const text = editor.getCopyText();
          if (text) void navigator.clipboard.writeText(text);
        },
        paste: async () => {
          const text = await navigator.clipboard.readText().catch(() => '');
          if (!text || readOnly) return;
          editor.insert(text);
          editor.focus();
        },
      };
    }

    editor.resize();
    const settle = () => editor.resize();
    const raf = requestAnimationFrame(settle);
    const timer = window.setTimeout(settle, 120);
    const observer = new ResizeObserver(() => editor.resize());
    observer.observe(host);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      observer.disconnect();
      if (actionsRef) actionsRef.current = null;
      session.off('change', onSessionChange);
      editor.destroy();
      editorRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 外部内容变化（切换标签、新的响应）时同步进编辑器；-1 表示不移动光标、不改变滚动
  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (editor.getValue() === value) return;
    applyingRef.current = true;
    editor.setValue(value, -1);
    applyingRef.current = false;
  }, [value]);

  React.useEffect(() => {
    editorRef.current?.session.setMode(modeFor(language));
  }, [language]);

  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.setReadOnly(readOnly);
    editor.setOption('highlightActiveLine', !readOnly);
  }, [readOnly]);

  return (
    <div className={`code-editor ${className}`} ref={hostRef}>
      {!value && placeholder && <div className="code-placeholder">{placeholder}</div>}
    </div>
  );
}
