// Ace 的 noconflict 构建是 UMD，包里自带的 ace.d.ts 需要额外引用才生效，
// 这里只声明用到的几个模块，编辑器实例按 any 处理。
declare module 'ace-builds/src-noconflict/ace' {
  const ace: any;
  export default ace;
}

declare module 'ace-builds/src-noconflict/mode-json';
declare module 'ace-builds/src-noconflict/mode-text';
declare module 'ace-builds/src-noconflict/ext-searchbox';
